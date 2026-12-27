// Full test suite for Souq Heba (Supabase backend).
// Run: node scripts/full-test-suite.mjs
// Set TEST_BASE_URL to test a local server instead of the Vercel deployment.
// Optional: SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (env) enable auth tests
// and test-order cleanup directly in Postgres.

const BASE = process.env.TEST_BASE_URL || 'https://souq-heba-six.vercel.app';
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || '';

let pass = 0, fail = 0;
const results = [];
function report(name, ok, detail = '') {
  results.push(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + detail : ''}`);
  if (ok) pass++; else fail++;
}

async function j(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch { }
  return { status: res.status, data };
}

// --- 1. Storefront HTML ---
const htmlRes = await fetch(BASE + '/');
const html = await htmlRes.text();
report('Storefront HTML loads', htmlRes.status === 200 && html.includes('id="root"'));

// --- 2. Bundle checks ---
const assetMatch = html.match(/assets\/index-[^"]+\.js/);
let bundle = '';
if (assetMatch) {
  const bundleRes = await fetch(BASE + '/' + assetMatch[0]);
  bundle = await bundleRes.text();
}
report('Bundle: rating strings removed', bundle.length > 0 && !bundle.includes('تقييم حقيقي'));
report('Bundle: Firebase fully removed', bundle.length > 0 && !bundle.includes('firestore') && !bundle.includes('firebase'));
report('Bundle: admin email present', bundle.includes('admin@souqheba.com'));

// --- 3-9. GET endpoints ---
const products = await j('GET', '/api/products');
const productList = Array.isArray(products.data) ? products.data : products.data.products || [];
report('GET /api/products', products.status === 200 && productList.length > 0, `count=${productList.length}`);

const cats = await j('GET', '/api/categories');
const catList = Array.isArray(cats.data) ? cats.data : cats.data.categories || cats.data.items || [];
report('GET /api/categories', cats.status === 200 && catList.length > 0, `count=${catList.length}`);

const orders = await j('GET', '/api/orders');
const orderList = Array.isArray(orders.data) ? orders.data : orders.data.orders || [];
report('GET /api/orders', orders.status === 200, `count=${orderList.length}`);

const stats = await j('GET', '/api/stats');
report('GET /api/stats', stats.status === 200 && stats.data && stats.data.success !== false);

const settings = await j('GET', '/api/admin/settings');
report('GET /api/admin/settings', settings.status === 200 && settings.data && !!settings.data.settings);

const publicSettings = await j('GET', '/api/settings');
report('GET /api/settings (public)', publicSettings.status === 200 && publicSettings.data && publicSettings.data.success !== false);

const logs = await j('GET', '/api/inventory/logs');
const logList = Array.isArray(logs.data) ? logs.data : logs.data.logs || [];
report('GET /api/inventory/logs', logs.status === 200, `count=${logList.length}`);

const testProduct = productList[0];
const one = await j('GET', `/api/products/${testProduct.id}`);
report('GET /api/products/:id', one.status === 200 && one.data && (one.data.id === testProduct.id || (one.data.product && one.data.product.id === testProduct.id)));

// --- 10. PUT edit + revert ---
const marker = ` [fulltest-${Date.now()}]`;
const origDesc = testProduct.description || '';
const put = await j('PUT', `/api/products/${testProduct.id}`, { ...testProduct, description: origDesc + marker });
report('PUT /api/products/:id (edit)', put.status === 200 && put.data && put.data.success);
const checkList = await j('GET', '/api/products');
const checkProducts = Array.isArray(checkList.data) ? checkList.data : checkList.data.products || [];
const afterEdit = checkProducts.find(p => p.id === testProduct.id);
report('Edit persisted in Postgres', Boolean(afterEdit && (afterEdit.description || '').includes(marker)));
const revert = await j('PUT', `/api/products/${testProduct.id}`, { ...testProduct, description: origDesc });
report('Edit reverted', revert.status === 200 && revert.data && revert.data.success);

// --- 11. POST add + DELETE ---
const firstCat = typeof catList[0] === 'string' ? catList[0] : (catList[0] && catList[0].name) || 'عطور وعود';
const add = await j('POST', '/api/products', {
  name: 'منتج اختبار مؤقت - سيتم حذفه',
  nameEn: 'temp test product',
  category: firstCat,
  sku: 'SKU-FULLTEST',
  price: '1',
  salePrice: '',
  costPrice: '1',
  stock: '3',
  lowStockThreshold: '2',
  description: 'منتج اختبار مؤقت',
  image: 'https://example.com/test.jpg',
  images: ['https://example.com/test.jpg'],
  status: 'active'
});
const addedId = add.data && add.data.product && add.data.product.id;
report('POST /api/products (add, string prices)', add.status === 201 && !!addedId);
const del = await j('DELETE', `/api/products/${addedId}`);
report('DELETE /api/products/:id', del.status === 200 && del.data && del.data.success);
const afterDel = await j('GET', '/api/products');
const afterDelList = Array.isArray(afterDel.data) ? afterDel.data : afterDel.data.products || [];
report('Added product is gone', !afterDelList.find(p => p.id === addedId));

// --- 12. PATCH stock + revert ---
const stockRes = await j('PATCH', `/api/products/${testProduct.id}/stock`, { change: 1, reason: 'fulltest' });
report('PATCH /api/products/:id/stock', stockRes.status === 200 && stockRes.data && stockRes.data.success);
await j('PATCH', `/api/products/${testProduct.id}/stock`, { change: -1, reason: 'fulltest revert' });

// --- 13. Order flow (checkout) ---
const stockBefore = testProduct.stock;
const orderPayload = {
  items: [{ id: testProduct.id, quantity: 1 }],
  customer: { name: 'اختبار شامل - سيتم حذف الطلب', phone: '01000000000', address: 'عنوان اختبار', city: 'القاهرة' },
  discount: 0,
  shipping: 0,
  paymentMethod: 'الدفع عند الاستلام',
  notes: 'طلب اختبار آلي - سيتم حذفه'
};
const order = await j('POST', '/api/orders', orderPayload);
const orderId = order.data && order.data.order && order.data.order.id;
report('POST /api/orders (checkout)', order.status === 201 && !!orderId);
const afterOrder = await j('GET', '/api/products');
const afterOrderList = Array.isArray(afterOrder.data) ? afterOrder.data : afterOrder.data.products || [];
const stockAfter = (afterOrderList.find(p => p.id === testProduct.id) || {}).stock;
report('Checkout decremented stock', stockAfter === stockBefore - 1, `${stockBefore} -> ${stockAfter}`);
const orderCheck = await j('GET', `/api/orders/${orderId}`);
report('GET /api/orders/:id (new order visible)', orderCheck.status === 200);

// --- 14. Upload endpoint (now persists to Supabase Storage) ---
const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAABJm2gAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const upload = await j('POST', '/api/upload', { image: tinyPng, filename: 'fulltest' });
const uploadedUrl = upload.data && upload.data.url || '';
const uploadOk = upload.status === 200 && upload.data && upload.data.success && /^https?:\/\//.test(uploadedUrl);
report('POST /api/upload (Supabase Storage)', uploadOk, uploadedUrl.slice(0, 80));
if (uploadOk) {
  const imgRes = await fetch(uploadedUrl);
  report('Uploaded image is publicly accessible', imgRes.status === 200, `status=${imgRes.status}`);
}

// --- 15. Auth: Supabase (signup + login + delete) ---
if (SUPABASE_URL && ANON_KEY && SERVICE_KEY) {
  const email = `fulltest-${Date.now()}@souqheba.com`;
  const passw = 'Fulltest-123456';
  const authHeaders = { 'Content-Type': 'application/json', apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` };
  const su = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ email, password: passw })
  });
  const suj = await su.json();
  report('Auth: signup', Boolean(suj.user || suj.access_token), suj.msg || suj.error?.message || '');
  const si = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ email, password: passw })
  });
  const sij = await si.json();
  report('Auth: login', Boolean(sij.access_token));
  if (suj.user?.id) {
    const delAcc = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${suj.user.id}`, {
      method: 'DELETE',
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` }
    });
    report('Auth: account deleted', delAcc.ok, `status=${delAcc.status}`);
  }
} else {
  report('Auth: signup+login+delete (skipped — set SUPABASE_URL, VITE_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY)', true, 'SKIPPED');
}

// --- 16. Old admin password login must be gone ---
const oldLogin = await j('POST', '/api/admin/login', { password: 'admin123' });
report('Old ADMIN_PASSWORD login removed', oldLogin.status === 404, `status=${oldLogin.status}`);

// --- 17. Self-cleanup: remove the test order and restore stock ---
if (orderId) {
  if (SUPABASE_URL && SERVICE_KEY) {
    const { createClient } = await import('@supabase/supabase-js');
    const supabase = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
    const { error } = await supabase.from('orders').delete().eq('id', orderId);
    report('Cleanup: test order deleted from Postgres', !error, error ? error.message : orderId);
  } else {
    report('Cleanup: test order deleted (skipped — no service key; delete manually)', true, `orderId=${orderId}`);
  }
  for (const item of orderPayload.items) {
    const restock = await j('PATCH', `/api/products/${item.id}/stock`, { change: item.quantity, reason: 'fulltest cleanup' });
    report(`Cleanup: stock +${item.quantity} restored for ${item.id}`, restock.status === 200 && restock.data && restock.data.success);
  }
}

console.log(results.join('\n'));
console.log(`\n=== ${pass} passed, ${fail} failed ===`);
console.log('TEST_ORDER_ID=' + (orderId || ''));
process.exit(fail > 0 ? 1 : 0);
