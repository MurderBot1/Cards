/**
 * alsoIn.js
 * Where else a card is held: the other lists that have a card of the same name and game, with how many copies. Pure.
 */
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/** [{ id, name, kind, copies }] for every list except `exceptId` holding `card` (matched by name and game), biggest first. */
export function alsoIn(card, lists, exceptId) {
  const found = [];
  for (const list of lists) {
    if (list.id === exceptId) continue;
    const copies = (list.cards || []).filter((c) => same(c.name, card.name) && c.game === card.game).reduce((n, c) => n + (Number(c.quantity) || 0), 0);
    if (copies > 0) found.push({ id: list.id, name: list.name, kind: list.kind || 'collection', copies });
  }
  return found.sort((a, b) => b.copies - a.copies || a.name.localeCompare(b.name));
}

/** "Also in: Burn × 4, Wishlist × 1", or '' when nowhere else. */
export function alsoInText(found) {
  return found.length ? `Also in: ${found.map((f) => `${f.name} × ${f.copies}`).join(', ')}` : '';
}
