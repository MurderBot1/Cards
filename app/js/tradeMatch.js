/**
 * tradeMatch.js
 * What two people could trade: the cards one has on their tradelist that the other has on their wishlist. Cards match
 * by game and name (any printing). Pure.
 */
const keyOf = (card) => `${card.game}|${String(card.name || '').trim().toLowerCase()}`;

function totals(cards) {
  const out = new Map();
  for (const card of cards || []) {
    const copies = Math.floor(Number(card.quantity) || 0);
    if (!card.name || copies < 1) continue;
    const key = keyOf(card);
    const have = out.get(key);
    if (have) have.copies += copies;
    else out.set(key, { name: card.name, game: card.game, set: card.set || '', copies });
  }
  return out;
}

/** The cards of `offered` that are in `wanted`, A to Z, with as many copies as can change hands. */
function overlap(offered, wanted) {
  const want = totals(wanted);
  return [...totals(offered)]
    .filter(([key]) => want.has(key))
    .map(([key, card]) => ({ ...card, copies: Math.min(card.copies, want.get(key).copies) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** `mine` and `theirs` are { tradelist: [cards], wishlist: [cards] }; either list may be missing. */
export function matchTrades(mine, theirs) {
  return { theyHave: overlap(theirs.tradelist, mine.wishlist), youHave: overlap(mine.tradelist, theirs.wishlist) };
}
