const BASE = 'https://souq-heba-six.vercel.app';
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
report('Bundle: EU project config present', bundle.includes('souq-heba-eu'));
report('Bundle: legacy storage app present', bundle.includes('legacy-storage'));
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
report('Edit persisted in Firestore', Boolean(afterEdit && (afterEdit.description || '').includes(marker)));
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

// --- 14. Upload endpoint ---
// NOTE: /api/upload cannot work on Vercel (read-only filesystem, EROFS).
// Photos are stored as compressed base64 data URLs in the product doc instead.
const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAABJm2gAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const upload = await j('POST', '/api/upload', { image: tinyPng, filename: 'fulltest' });
report('POST /api/upload (read-only FS on Vercel — expected to fail)', upload.status !== 200 || !(upload.data && upload.data.success));

// --- 15. Auth: signup + login + delete ---
const KEY = 'AIzaSyD4jCZT5zemkMWCNMPpvbMwCv8_T8-Adeo';
const email = `fulltest-${Date.now()}@souqheba.com`;
const passw = 'Fulltest-123456';
const su = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${KEY}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: passw, returnSecureToken: true }) });
const suj = await su.json();
report('Auth: signup', Boolean(suj.idToken));
const si = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${KEY}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: passw, returnSecureToken: true }) });
const sij = await si.json();
report('Auth: login', Boolean(sij.idToken));
const delAcc = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${KEY}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: suj.idToken }) });
const delj = await delAcc.json();
report('Auth: account deleted', Boolean(delj.kind));

// --- 16. Firebase Storage (client photo-upload path) ---
// NOTE: Storage was never provisioned on the legacy souq-heba project — new
// buckets require the Blaze billing plan (project is on free Spark). Uploads
// fail fast and the client falls back to compressed base64 data URLs.
const stRes = await fetch('https://firebasestorage.googleapis.com/v0/b/souq-heba.firebasestorage.app/o?uploadType=media&name=fulltest-probe.png', {
  method: 'POST',
  headers: { 'Content-Type': 'image/png' },
  body: Buffer.from('iVBORw0KGgoAAAABJm2gAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
});
report('Storage: bucket not provisioned (expected 404, base64 fallback in use)', stRes.status === 404);

// --- 17. Self-cleanup: remove the test order and restore stock ---
if (orderId) {
  const FS = 'https://firestore.googleapis.com/v1/projects/souq-heba-eu/databases/(default)/documents';
  const delOrder = await fetch(`${FS}/orders/${orderId}?key=${KEY}`, { method: 'DELETE' });
  report('Cleanup: test order deleted from Firestore', delOrder.ok);
  for (const item of orderPayload.items) {
    const restock = await j('PATCH', `/api/products/${item.id}/stock`, { change: item.quantity, reason: 'fulltest cleanup' });
    report(`Cleanup: stock +${item.quantity} restored for ${item.id}`, restock.status === 200 && restock.data && restock.data.success);
  }
}

console.log(results.join('\n'));
console.log(`\n=== ${pass} passed, ${fail} failed ===`);
console.log('TEST_ORDER_ID=' + (orderId || ''));
process.exit(fail > 0 ? 1 : 0);