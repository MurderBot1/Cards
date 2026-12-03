/**
 * setGroups.js
 * Lays a list's cards out by set: one group per set, sets A to Z (cards without a set last, as "No set"), each group's cards in the order they
 * came in (so the list's own sort still applies inside a set). Pure.
 */
const copies = (cards) => cards.reduce((n, c) => n + (Number(c.quantity) || 0), 0);

/** [{ key, title, count, cards }] for `cards`. `count` is the number of copies in the group. */
export function groupBySet(cards) {
  const groups = new Map();
  for (const card of cards) {
    const set = String(card.set || '').trim();
    if (!groups.has(set)) groups.set(set, []);
    groups.get(set).push(card);
  }
  const named = [...groups.keys()].filter((s) => s !== '').sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const keys = groups.has('') ? [...named, ''] : named;
  return keys.map((key) => ({ key, title: key || 'No set', count: copies(groups.get(key)), cards: groups.get(key) }));
}
