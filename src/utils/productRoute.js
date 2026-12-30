export function productPath(id) {
  return '/product/' + encodeURIComponent(id);
}

export function productId(path) {
  const match = /^\/product\/([a-zA-Z0-9_-]{1,128})\/?$/.exec(path);
  return match?.[1];
}
