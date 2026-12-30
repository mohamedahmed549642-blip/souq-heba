import { productId, productPath } from '../src/utils/productRoute.js';

function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export async function productPage(url, assets, lookup) {
  const id = productId(url.pathname);
  const shell = await assets.fetch(new URL('/', url).href);
  if (!shell.ok) return shell;
  let product;
  let status = 200;
  try {
    product = id && await lookup(id);
    if (!product) status = 404;
  } catch {
    status = 503;
  }

  const title = product ? product.name + ' | Souq Heba' : 'Souq Heba';
  const description = String(product?.description || product?.category || title)
    .replace(/\s+/g, ' ').slice(0, 200);
  const tags = [
    '<title>' + escapeHtml(title) + '</title>',
    '<meta name="description" content="' + escapeHtml(description) + '">'
  ];
  if (product) {
    const canonical = new URL(productPath(id), url).href;
    let image = new URL('/logo.png', url);
    try {
      const candidate = new URL(product.image || '/logo.png', url.origin);
      if (candidate.protocol === 'https:' && !candidate.username && !candidate.password) image = candidate;
    } catch { /* Use the logo for invalid image URLs. */ }
    tags.push('<link rel="canonical" href="' + escapeHtml(canonical) + '">');
    for (const [key, value] of Object.entries({
      type: 'product', title, description, url: canonical, image: image.href, site_name: 'Souq Heba'
    })) {
      tags.push('<meta property="og:' + key + '" content="' + escapeHtml(value) + '">');
    }
  } else {
    tags.push('<meta name="robots" content="noindex">');
  }

  const html = (await shell.text())
    .replace(/<title>.*?<\/title>/is, '')
    .replace(/<meta name="description"[^>]*>/i, '')
    .replace('</head>', () => tags.join('\n') + '</head>');
  return new Response(html, { status, headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store'
  } });
}
