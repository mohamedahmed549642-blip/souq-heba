// Bundle offer math for the storefront cart/checkout.
// Mirrors the server-side computation in server/db.js createOrder —
// the server always recomputes the discount from these same rules,
// so the client copy is display-only and can never inflate a total.
//
// Rule: "N DIFFERENT products for a fixed price" on admin-selected
// participating products. Each bundle takes one unit each from N
// distinct products — multiple units of the same product never pair
// together. Bundles form greedily from the products with the largest
// remaining counts (ties → higher unit price first), which maximizes
// the bundle count and prefers the most expensive units per bundle.
// A bundle only applies when it is cheaper than the units' normal sum.
export function computeBundleOffer(cartItems, bundle) {
  const empty = { discount: 0, bundles: 0, qualifyingUnits: 0, shortfall: 0 };
  if (!bundle || bundle.enabled !== true || !Array.isArray(cartItems) || cartItems.length === 0) {
    return empty;
  }

  const qty = Math.max(2, Math.round(Number(bundle.quantity) || 3));
  const price = Number(bundle.price) || 0;
  const ids = Array.isArray(bundle.productIds) ? bundle.productIds : [];
  if (price <= 0 || ids.length === 0) return empty;

  // One pool entry per participating product (unit price = sale price when
  // set). Duplicate cart lines for the same product merge into one entry.
  const poolMap = new Map();
  let qualifyingUnits = 0;
  for (const item of cartItems) {
    if (!ids.includes(item.id) || item.quantity <= 0) continue;
    const unit = item.salePrice !== null ? item.salePrice : item.price;
    const entry = poolMap.get(item.id) || { count: 0, unitPrice: Number(unit) || 0 };
    entry.count += item.quantity;
    poolMap.set(item.id, entry);
    qualifyingUnits += item.quantity;
  }
  const pool = [...poolMap.values()];

  let bundles = 0;
  let discount = 0;
  for (;;) {
    const avail = pool.filter(p => p.count > 0)
      .sort((a, b) => b.count - a.count || b.unitPrice - a.unitPrice);
    if (avail.length < qty) break;
    const setSum = avail.slice(0, qty).reduce((s, p) => s + p.unitPrice, 0);
    for (let i = 0; i < qty; i++) avail[i].count--;
    bundles++;
    if (price < setSum) discount += setSum - price;
  }

  // How many more units — each from a DIFFERENT participating product —
  // complete the NEXT bundle (nudge hint)
  const remaining = pool.filter(p => p.count > 0).length;
  return {
    discount,
    bundles,
    qualifyingUnits,
    shortfall: remaining > 0 ? qty - remaining : 0
  };
}