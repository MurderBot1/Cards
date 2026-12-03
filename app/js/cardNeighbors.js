/**
 * cardNeighbors.js
 * The card before and after one in a list as it is shown (after the search and filters), for the previous / next arrows on a card's sheet.
 * Pure: `cards` is the list in display order and `current` the open card (matched by id).
 */
export function neighbors(cards, current) {
  const at = current ? cards.findIndex((c) => c.id === current.id) : -1;
  if (at === -1) return { prev: null, next: null };
  return { prev: at > 0 ? cards[at - 1] : null, next: at < cards.length - 1 ? cards[at + 1] : null };
}
