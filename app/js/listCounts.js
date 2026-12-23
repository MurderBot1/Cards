/**
 * listCounts.js
 * The "12 cards" line on a list's tile. Cards are counted by name, so a list holding 3 Forests and 1 Bolt says "2 cards · 4 copies".
 * Pure.
 */
export function copiesOf(cards) {
  return cards.reduce((n, c) => n + (Number(c.quantity) || 0), 0);
}

/**
 * A deck counts copies first: "12 cards · 6 different" (just "6 cards" when every card is a single). Given the deck's limit of
 * different cards, it is mentioned only once the deck is close to it (nine tenths full).
 */
export function deckCount(cards, max = 0) {
  const copies = copiesOf(cards);
  const base = `${copies} card${copies === 1 ? '' : 's'}`;
  if (max && cards.length >= max * 0.9) return `${base} · ${cards.length} of ${max} different`;
  return copies > cards.length ? `${base} · ${cards.length} different` : base;
}

/** "5 cards", or "5 cards · 12 copies" when some cards are held more than once. */
export function tileCount(cards) {
  const copies = copiesOf(cards);
  const base = `${cards.length} card${cards.length === 1 ? '' : 's'}`;
  return copies > cards.length ? `${base} · ${copies} copies` : base;
}
