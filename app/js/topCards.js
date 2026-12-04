/**
 * topCards.js
 * The cards in a list that are worth the most: price of a copy times copies, highest first (cards with no known price are counted
 * separately). `priceOf(card)` is the price of one copy or null. Pure.
 */
export function topCards(cards, priceOf, limit = 10) {
  const priced = [];
  let unpriced = 0;
  for (const card of cards) {
    const price = priceOf(card);
    const copies = Number(card.quantity) || 0;
    if (price === null || price === undefined) { unpriced += 1; continue; }
    if (copies <= 0) continue;
    priced.push({ card, price, copies, total: price * copies });
  }
  priced.sort((a, b) => b.total - a.total || String(a.card.name).localeCompare(String(b.card.name)));
  return { top: priced.slice(0, limit), unpriced };
}
