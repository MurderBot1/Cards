/**
 * avgPrice.js
 * The average price of a copy in a list, weighted by quantity, counting only cards with a known price. `priceOf(card)` is the price of one
 * copy in dollars or null. Pure. Returns null when nothing is priced.
 */
export function averagePrice(cards, priceOf) {
  let total = 0;
  let copies = 0;
  for (const card of cards) {
    const price = priceOf(card);
    const qty = Number(card.quantity) || 0;
    if (price === null || price === undefined || qty <= 0) continue;
    total += price * qty;
    copies += qty;
  }
  return copies ? total / copies : null;
}
