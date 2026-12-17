// Bundle offer math for the storefront cart/checkout.
// Mirrors the server-side computation in server/db.js createOrder —
// the server always recomputes the discount from these same rules,
// so the client copy is display-only and can never inflate a total.
//
// Rule: "N items for a fixed price" on admin-selected participating
// products. Bundles form from the most expensive qualifying units;
// a bundle only applies when it is cheaper than the units' normal sum.
export function computeBundleOffer(cartItems, bundle) {
  const empty = { discount: 0, bundles: 0, qualifyingUnits: 0, shortfall: 0 };
  if (!bundle || bundle.enabled !== true || !Array.isArray(cartItems) || cartItems.length === 0) {
    return empty;
  }

  const qty = Math.max(2, Math.round(Number(bundle.quantity) || 3));
  const price = Number(bundle.price) || 0;
  const ids = Array.isArray(bundle.productIds) ? bundle.productIds : [];
  if (price <= 0 || ids.length === 0) return empty;

  // One entry per physical unit (unit price = sale price when set)
  const units = [];
  for (const item of cartItems) {
    if (!ids.includes(item.id)) continue;
    const unit = item.salePrice !== null ? item.salePrice : item.price;
    for (let i = 0; i < item.quantity; i++) units.push(Number(unit) || 0);
  }

  units.sort((a, b) => b - a);
  const bundles = Math.floor(units.length / qty);
  let discount = 0;
  for (let i = 0; i < bundles; i++) {
    const setSum = units.slice(i * qty, (i + 1) * qty).reduce((s, v) => s + v, 0);
    if (price < setSum) discount += setSum - price;
  }

  const leftover = units.length % qty;
  return {
    discount,
    bundles,
    qualifyingUnits: units.length,
    // How many more qualifying units complete the NEXT bundle (nudge hint)
    shortfall: units.length > 0 && leftover !== 0 ? qty - leftover : 0
  };
}