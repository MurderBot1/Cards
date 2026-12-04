/**
 * undoRemove.js
 * Taking the last copy of a card out of a list shows "Removed ... Undo". These pure helpers say what to put back: the card as a new row, and the deck
 * marks (sideboard or maybeboard, commander, copies owned) to set on it afterwards. Nothing else about the card is lost.
 */
const FIELDS = ['name', 'game', 'set', 'rarity', 'image', 'condition', 'number', 'foil', 'language', 'uid'];

/** The card as a row to add back with `quantity` copies. */
export function restorePayload(card, quantity) {
  const out = {};
  for (const key of FIELDS) if (card[key] !== undefined) out[key] = card[key];
  out.quantity = Math.max(1, Math.floor(Number(quantity) || Number(card.quantity) || 1));
  return out;
}

/** { board, commander, owned } the card had, only those that were set (an empty object for a plain card). */
export function restoreMarks(card) {
  const marks = {};
  if (card.board === 'side' || card.board === 'maybe') marks.board = card.board;
  if (card.commander === true) marks.commander = true;
  if (Number(card.owned) > 0) marks.owned = Math.floor(card.owned);
  return marks;
}

/** The card in `cards` (the list after it was put back) that is the same one, by how the store stacks rows. */
export function findRestored(cards, card) {
  const same = (c) => c.name === card.name && c.game === card.game && (c.set ?? '') === (card.set ?? '') && (c.condition ?? '') === (card.condition ?? '')
    && (c.foil === true) === (card.foil === true) && (c.language || '') === (card.language || '') && (c.number || '') === (card.number || '');
  return cards.find(same) || null;
}
