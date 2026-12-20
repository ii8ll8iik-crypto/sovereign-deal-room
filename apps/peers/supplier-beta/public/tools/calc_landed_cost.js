// Pure deterministic landed-cost calculator (no network, no globals)
var unitPrice = Number(input.unitPrice || 0);
var qty = Number(input.qty || 1);
var shippingFlat = Number(input.shippingFlat || 0);
return {
  subtotal: Number((unitPrice * qty).toFixed(2)),
  shippingFlat: Number(shippingFlat.toFixed(2)),
  landedTotal: Number((unitPrice * qty + shippingFlat).toFixed(2))
};
