/**
 * totalCopies.js — how many cards a list holds counting every copy ("12 cards · 31 copies").
 */

/** The copies in a list: each card's quantity (a whole number, at least 0) added up. */
export function totalCopies(cards) {
  let n = 0;
  for (const card of cards || []) n += Math.max(0, Math.floor(Number(card && card.quantity) || 0));
  return n;
}

/** " · 31 copies", or '' when every card is a single copy (the number would only repeat the card count). */
export function copiesSuffix(cards) {
  const copies = totalCopies(cards);
  return copies > (cards || []).length ? ` · ${copies} copies` : '';
}
