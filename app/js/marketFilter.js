/**
 * marketFilter.js
 * The filters on the Shop search: which game, only cards somebody is selling, and the order. Pure, so it can be tested; market.js draws the chips.
 */

export const SORTS = [
  { id: 'best', label: 'Best match' },
  { id: 'low', label: 'Price: low to high' },
  { id: 'high', label: 'Price: high to low' },
  { id: 'name', label: 'Name A to Z' },
];

export const defaultFilters = () => ({ game: '', forSale: false, sort: 'best' });

/** How many filters are changed from the default (for the badge and the "Clear" link). */
export function activeCount(filters) {
  return (filters.game ? 1 : 0) + (filters.forSale ? 1 : 0) + (filters.sort !== 'best' ? 1 : 0);
}

/** The cards that pass the filters, in the chosen order. `prices` maps a card id to { fromCents }; a card with no entry has no sellers. */
export function applyFilters(cards, prices, filters) {
  let out = cards.filter((c) => (!filters.game || c.game === filters.game) && (!filters.forSale || !!prices[c.id]));
  if (filters.sort === 'name') out = out.slice().sort((a, b) => a.name.localeCompare(b.name));
  if (filters.sort === 'low' || filters.sort === 'high') {
    const dir = filters.sort === 'low' ? 1 : -1;
    // cards nobody sells always go last, whichever way the prices run
    out = out.slice().sort((a, b) => {
      const pa = prices[a.id] ? prices[a.id].fromCents : null;
      const pb = prices[b.id] ? prices[b.id].fromCents : null;
      if (pa === null && pb === null) return 0;
      if (pa === null) return 1;
      if (pb === null) return -1;
      return (pa - pb) * dir;
    });
  }
  return out;
}
