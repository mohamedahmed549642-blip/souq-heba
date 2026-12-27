// ============================================================
// One-time migration: Firebase Firestore → Supabase Postgres
// (run from the project root: node scripts/migrate-to-supabase.mjs)
//
// Prerequisites:
//   1. Create a Supabase project in eu-central-1 (Frankfurt).
//   2. Run supabase/schema.sql in the Supabase SQL Editor
//      (creates tables, RLS, and the storage buckets).
//   3. Set the environment variables (or export them first):
//        SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   (target)
//        VITE_FIREBASE_API_KEY, VITE_FIREBASE_PROJECT_ID  (source, defaults to souq-heba-eu)
//        ADMIN_EMAIL, ADMIN_PASSWORD               (Supabase Auth admin account to create)
//
// What it does:
//   - Reads products / orders / settings / categories from Firestore (REST).
//   - Extracts base64 data-URL images from products and the offer popup,
//     uploads them to Supabase Storage, and stores the public URLs instead.
//   - Upserts everything into Postgres (idempotent — safe to re-run).
//   - Creates the admin user in Supabase Auth (email confirmed).
//   - Verifies row counts match the source.
//
// The script NEVER deletes anything from Firestore — the old data stays
// untouched as a backup until you decommission the Firebase project.
// ============================================================

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const FIREBASE_PROJECT_ID = process.env.VITE_FIREBASE_PROJECT_ID || 'souq-heba-eu';
const FIREBASE_API_KEY = process.env.VITE_FIREBASE_API_KEY;
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || process.env.VITE_ADMIN_EMAIL || 'admin@souqheba.com').toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !FIREBASE_API_KEY) {
  console.error('❌ SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and VITE_FIREBASE_API_KEY must be set.');
  process.exit(1);
}
if (!ADMIN_PASSWORD) {
  console.error('❌ ADMIN_PASSWORD must be set (the password for the Supabase Auth admin account).');
  process.exit(1);
}

const { createClient } = await import('@supabase/supabase-js');
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

// ---------- Minimal Firestore REST reader (source) ----------

const FS_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

function fromValue(value) {
  if (!value || typeof value !== 'object') return null;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('stringValue' in value) return value.stringValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(fromValue);
  if ('mapValue' in value) return fromFields(value.mapValue.fields);
  return null;
}

function fromFields(fields) {
  const out = {};
  for (const [key, value] of Object.entries(fields || {})) out[key] = fromValue(value);
  return out;
}

async function fsRequest(path) {
  const url = `${FS_BASE}/${path}${path.includes('?') ? '&' : '?'}key=${FIREBASE_API_KEY}`;
  // Firestore REST is rate-limited (429) — the live Vercel app still polls it
  // every 3s. Retry with backoff instead of failing the migration.
  const maxAttempts = 6;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (res.status === 429 || res.status >= 500) {
        const waitSec = Math.min(60, 10 * attempt);
        console.log(`   ⏳ Firestore rate-limited (${res.status}) — waiting ${waitSec}s (attempt ${attempt}/${maxAttempts})...`);
        await new Promise(r => setTimeout(r, waitSec * 1000));
        continue;
      }
      if (!res.ok) throw new Error(`Firestore REST ${res.status}: ${res.statusText}`);
      return res.status === 204 ? null : res.json();
    } catch (err) {
      if (attempt === maxAttempts) throw err;
      const waitSec = 10 * attempt;
      console.log(`   ⏳ Firestore request failed (${err.message}) — retrying in ${waitSec}s...`);
      await new Promise(r => setTimeout(r, waitSec * 1000));
    }
  }
  throw new Error('Firestore REST: retries exhausted');
}

async function fsGetDoc(collection, id) {
  try {
    const doc = await fsRequest(`${collection}/${id}`);
    return { id, ...fromFields(doc.fields) };
  } catch (err) {
    if (String(err.message).includes('404')) return null;
    throw err;
  }
}

async function fsListDocs(collection) {
  const docs = [];
  let pageToken = '';
  for (;;) {
    let path = collection;
    const params = [];
    if (pageToken) params.push(`pageToken=${encodeURIComponent(pageToken)}`);
    if (params.length) path += `?${params.join('&')}`;
    const page = await fsRequest(path);
    for (const doc of page.documents || []) {
      docs.push({ id: doc.name.split('/').pop(), ...fromFields(doc.fields) });
    }
    pageToken = page.nextPageToken || '';
    if (!pageToken) break;
  }
  return docs;
}

// ---------- Helpers ----------

const DATA_URL_RE = /^data:(image\/[A-Za-z-+\/]+);base64,(.+)$/;

async function uploadDataUrl(dataUrl, bucket, prefix) {
  const matches = dataUrl.match(DATA_URL_RE);
  if (!matches) return null;
  const contentType = matches[1];
  const buffer = Buffer.from(matches[2], 'base64');
  let ext = (contentType.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
  const fileName = `${prefix}/mig_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}.${ext}`;
  const { error } = await supabase.storage.from(bucket).upload(fileName, buffer, { contentType });
  if (error) throw new Error(`Storage upload failed (${bucket}/${fileName}): ${error.message}`);
  const { data } = supabase.storage.from(bucket).getPublicUrl(fileName);
  return data.publicUrl;
}

function log(step, msg) {
  console.log(`[${step}] ${msg}`);
}

// Firestore docs can contain explicit null fields. Postgres rejects NULL for
// NOT NULL columns even when a default exists (the key is present in the
// payload), so strip nulls and let the column defaults apply
// (e.g. shippingType → 'paid').
function stripNulls(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) if (v !== null) out[k] = v;
  return out;
}

// ---------- Migration ----------

console.log('🚀 Migrating Firestore → Supabase');
console.log(`   source : ${FIREBASE_PROJECT_ID} (Firestore)`);
console.log(`   target : ${SUPABASE_URL} (Postgres)\n`);

// 1. Read everything from Firestore
log('1/6', 'reading Firestore collections...');
const products = await fsListDocs('products');
const orders = await fsListDocs('orders');
const settingsDoc = await fsGetDoc('settings', 'admin');
const categoriesDoc = await fsGetDoc('categories', 'list');
log('1/6', `products=${products.length} orders=${orders.length} settings=${settingsDoc ? 'yes' : 'no'} categories=${categoriesDoc ? 'yes' : 'no'}`);

// 2. Extract base64 images → Supabase Storage
log('2/6', 'extracting base64 images to Supabase Storage...');
let uploadedImages = 0;

for (const product of products) {
  const urls = [];
  for (const img of product.images || []) {
    if (typeof img === 'string' && DATA_URL_RE.test(img)) {
      const publicUrl = await uploadDataUrl(img, 'product-images', 'products');
      urls.push(publicUrl);
      uploadedImages++;
    } else if (typeof img === 'string' && img) {
      urls.push(img);
    }
  }
  if (urls.length) product.images = urls;
  if (typeof product.image === 'string' && DATA_URL_RE.test(product.image)) {
    product.image = urls[0] || await uploadDataUrl(product.image, 'product-images', 'products');
  }
}

let settingsPayload = null;
if (settingsDoc) {
  settingsPayload = stripNulls({ ...settingsDoc });
  delete settingsPayload.id;
  if (typeof settingsPayload.offerPopupImage === 'string' && DATA_URL_RE.test(settingsPayload.offerPopupImage)) {
    settingsPayload.offerPopupImage = await uploadDataUrl(
      settingsPayload.offerPopupImage, 'popup-images', 'popup'
    );
    uploadedImages++;
  }
}
log('2/6', `${uploadedImages} image(s) uploaded to Supabase Storage`);

// 3. Insert products
log('3/6', 'inserting products into Postgres...');
if (products.length) {
  // PostgREST pads missing keys in bulk inserts with NULL, which violates
  // NOT NULL columns (column defaults don't apply). Give every row explicit
  // values for all NOT NULL columns; real fields override the defaults.
  const PRODUCT_DEFAULTS = {
    sku: '', nameEn: '', category: 'عام', price: 0, stock: 0,
    lowStockThreshold: 5, rating: 5.0, reviewsCount: 1, description: '',
    image: '', images: [], status: 'active', shippingType: 'paid'
  };
  const rows = products.map(p => {
    const { id, ...fields } = p;
    return { id, ...PRODUCT_DEFAULTS, ...stripNulls(fields) };
  });
  const { error } = await supabase.from('products').upsert(rows, { onConflict: 'id' });
  if (error) { console.error('❌ products upsert failed:', error.message); process.exit(1); }
}
log('3/6', `${products.length} product(s) upserted`);

// 4. Insert orders
log('4/6', 'inserting orders into Postgres...');
if (orders.length) {
  // Same as products: explicit values for all NOT NULL columns on every row.
  const ORDER_DEFAULTS = {
    trackingNumber: '', customer: {}, governorate: '', items: [],
    subtotal: 0, discount: 0, bundleDiscount: 0, shipping: 0, total: 0,
    paymentMethod: 'الدفع عند الاستلام', status: 'قيد الانتظار', notes: ''
  };
  const rows = orders.map(o => {
    const { id, ...fields } = o;
    return { id, ...ORDER_DEFAULTS, ...stripNulls(fields) };
  });
  const { error } = await supabase.from('orders').upsert(rows, { onConflict: 'id' });
  if (error) { console.error('❌ orders upsert failed:', error.message); process.exit(1); }
}
log('4/6', `${orders.length} order(s) upserted`);

// 5. Settings + categories singletons
log('5/6', 'upserting settings & categories...');
if (settingsPayload) {
  const { error } = await supabase.from('settings').upsert({ id: 1, ...settingsPayload });
  if (error) { console.error('❌ settings upsert failed:', error.message); process.exit(1); }
  log('5/6', 'settings row upserted');
} else {
  log('5/6', 'no settings doc in Firestore — keeping schema defaults');
}
if (categoriesDoc && Array.isArray(categoriesDoc.items)) {
  const { error } = await supabase.from('categories').upsert({ id: 1, items: categoriesDoc.items });
  if (error) { console.error('❌ categories upsert failed:', error.message); process.exit(1); }
  log('5/6', `categories row upserted (${categoriesDoc.items.length} items)`);
} else {
  log('5/6', 'no categories doc in Firestore — defaults will be used');
}

// 6. Create the admin user in Supabase Auth
log('6/6', `creating admin user ${ADMIN_EMAIL} in Supabase Auth...`);
const { data: createdUser, error: createError } = await supabase.auth.admin.createUser({
  email: ADMIN_EMAIL,
  password: ADMIN_PASSWORD,
  email_confirm: true
});
if (createError) {
  if (String(createError.message).toLowerCase().includes('already')) {
    log('6/6', `user ${ADMIN_EMAIL} already exists — skipped`);
  } else {
    console.error('❌ admin user creation failed:', createError.message);
    process.exit(1);
  }
} else {
  log('6/6', `admin user created (${createdUser.user?.email})`);
}

// ---------- Verification ----------
console.log('\n📋 Verification:');
const verify = async (table, expected) => {
  const { count, error } = await supabase.from(table).select('*', { count: 'exact', head: true });
  const ok = !error && count === expected;
  console.log(`   ${ok ? '✅' : '❌'} ${table}: ${count ?? 'error'} rows (expected ${expected})${error ? ' — ' + error.message : ''}`);
  return ok;
};

const ok =
  (await verify('products', products.length)) &
  (await verify('orders', orders.length));

console.log('\n✅ Migration complete. Firestore data is untouched (backup).');
console.log('   Next: deploy the app with the new Supabase env vars, then run the full test suite.');
process.exit(ok ? 0 : 1);
