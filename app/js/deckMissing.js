/**
 * deckMissing.js
 * "What am I missing?": the cards of a deck the person doesn't have yet (deckOwnership.js knows how many copies of each they have), as rows to
 * show, with what the missing copies would cost when prices are known. Pure.
 */
import { missingOf } from './deckOwnership.js';

/**
 * { rows: [{ card, missing, costEach }], copies, cost, unpriced }, the cards that still need copies in name order.
 *   costEach: price of one copy from `priceOf(card)` (a number or null); cost: total for the priced rows; unpriced: rows with no price known.
 */
export function missingCards(cards, priceOf = () => null) {
  const rows = [];
  let copies = 0;
  let cost = 0;
  let unpriced = 0;
  for (const card of cards || []) {
    const missing = missingOf(card);
    if (missing === 0) continue;
    const costEach = priceOf(card);
    rows.push({ card, missing, costEach: Number.isFinite(costEach) ? costEach : null });
    copies += missing;
    if (Number.isFinite(costEach)) cost += costEach * missing;
    else unpriced += 1;
  }
  rows.sort((a, b) => String(a.card.name).localeCompare(String(b.card.name)));
  return { rows, copies, cost, unpriced };
}

/** The missing copies as cards for a wishlist: the same cards, one row each, `quantity` the copies still needed (no deck marks). */
export function wishlistCards(missing) {
  return (missing.rows || []).map(({ card, missing: need }) => {
    const out = { name: card.name, game: card.game, set: card.set, rarity: card.rarity, image: card.image, condition: card.condition, quantity: need };
    for (const key of ['number', 'foil', 'language']) if (card[key] !== undefined) out[key] = card[key];
    return out;
  });
}
