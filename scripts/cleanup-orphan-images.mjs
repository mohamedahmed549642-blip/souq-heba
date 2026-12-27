// ============================================================
// Throwaway cleanup: remove orphan migration images from
// Supabase Storage. Failed migration runs re-uploaded the
// same images under new mig_* filenames; only the files the
// products/settings rows actually reference must be kept.
//
// Run: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//      node scripts/cleanup-orphan-images.mjs
// ============================================================

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('❌ SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.');
  process.exit(1);
}

const { createClient } = await import('@supabase/supabase-js');
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

// 1. Collect every image URL referenced by products + settings
const { data: products, error: pErr } = await supabase.from('products').select('image, images');
if (pErr) { console.error('❌ products read failed:', pErr.message); process.exit(1); }
const { data: settings, error: sErr } = await supabase.from('settings').select('offerPopupImage');
if (sErr) { console.error('❌ settings read failed:', sErr.message); process.exit(1); }

const referenced = new Set();
for (const p of products || []) {
  if (p.image) referenced.add(p.image);
  for (const img of p.images || []) if (img) referenced.add(img);
}
for (const s of settings || []) if (s.offerPopupImage) referenced.add(s.offerPopupImage);
console.log(`Referenced images: ${referenced.size}`);

// 2. Delete unreferenced mig_* objects in both buckets
let deleted = 0;
for (const [bucket, folder] of [['product-images', 'products'], ['popup-images', 'popup']]) {
  const { data: files, error: lErr } = await supabase.storage.from(bucket).list(folder, { limit: 1000 });
  if (lErr) { console.log(`⚠️ list ${bucket}/${folder}: ${lErr.message}`); continue; }
  const orphans = (files || []).filter(f => f.id && f.name.startsWith('mig_'));
  for (const f of orphans) {
    const publicUrl = `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${folder}/${f.name}`;
    if (referenced.has(publicUrl)) continue;
    const { error: delError } = await supabase.storage.from(bucket).remove([`${folder}/${f.name}`]);
    if (delError) console.log(`  ❌ ${bucket}/${f.name}: ${delError.message}`);
    else { deleted++; console.log(`  🗑  ${bucket}/${f.name}`); }
  }
}
console.log(`\nDone. Deleted ${deleted} orphan image(s).`);
