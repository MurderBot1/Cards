/**
 * listSort.js
 * The order of the lists on the Collection tab: as made, last changed, name, number of cards, or worth. Pure.
 */
export const LIST_SORTS = [
  { value: '', label: 'As made' },
  { value: 'recent', label: 'Last changed' },
  { value: 'name', label: 'Name A–Z' },
  { value: 'cards', label: 'Most cards' },
  { value: 'value', label: 'Most valuable' },
];
const VALUES = new Set(LIST_SORTS.map((s) => s.value));

const copies = (list) => (list.cards || []).reduce((n, c) => n + Math.max(0, Math.floor(Number(c.quantity) || 0)), 0);

/** A sorted copy of `lists`. `valueOf(list)` is what a list is worth (a number, or null when unknown: those go last). An unknown mode keeps the order. */
export function sortLists(lists, mode, valueOf = () => null) {
  const out = lists.slice();
  if (!VALUES.has(mode) || mode === '') return out;
  const byName = (a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: 'base', numeric: true });
  const key = {
    recent: (a, b) => (Number(b.updated) || 0) - (Number(a.updated) || 0),
    name: byName,
    cards: (a, b) => copies(b) - copies(a),
    value: (a, b) => {
      const x = valueOf(a);
      const y = valueOf(b);
      if (x === null && y === null) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return y - x;
    },
  }[mode];
  return out.sort((a, b) => key(a, b) || byName(a, b));   // (stable ties by name)
}
