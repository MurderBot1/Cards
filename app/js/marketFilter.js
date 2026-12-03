/**
 * marketFilter.js
 * The filters on the Shop search: which game, only cards somebody is selling, the order, and what the offers must be like (condition, foil, language,
 * price range: those are applied by the Worker, which only counts the listings that match, so a card with none has no price). Pure, so it can be tested; market.js draws the chips.
 */

export const SORTS = [
  { id: 'best', label: 'Best match' },
  { id: 'low', label: 'Price: low to high' },
  { id: 'high', label: 'Price: high to low' },
  { id: 'name', label: 'Name A to Z' },
];

export const defaultFilters = () => ({ game: '', forSale: false, sort: 'best', condition: '', foil: '', language: '', min: '', max: '' });

/** "12.5" or "$12" -> cents, or null when it isn't a price. */
export function priceToCents(text) {
  const t = String(text === undefined || text === null ? '' : text).replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const cents = Math.round(Number(t) * 100);
  return cents <= 100000000 ? cents : null;
}

/** The offer filters as the query the Worker takes (condition, foil=1|0, language, minCents, maxCents); only what is set. */
export function offerParams(filters) {
  const out = {};
  if (filters.condition) out.condition = filters.condition;
  if (filters.foil === 'foil') out.foil = 1;
  if (filters.foil === 'plain') out.foil = 0;
  if (filters.language) out.language = filters.language;
  const min = priceToCents(filters.min);
  const max = priceToCents(filters.max);
  if (min !== null) out.minCents = min;
  if (max !== null) out.maxCents = max;
  return out;
}

/** True when any offer filter is set (such cards are only shown if a matching offer exists). */
export const hasOfferFilters = (filters) => Object.keys(offerParams(filters)).length > 0;

/** How many filters are changed from the default (for the badge and the "Clear" link). */
export function activeCount(filters) {
  return (filters.game ? 1 : 0) + (filters.forSale ? 1 : 0) + (filters.sort !== 'best' ? 1 : 0) + Object.keys(offerParams(filters)).length;
}

/** The cards that pass the filters, in the chosen order. `prices` maps a card id to { fromCents }; a card with no entry has no sellers. */
export function applyFilters(cards, prices, filters) {
  let out = cards.filter((c) => (!filters.game || c.game === filters.game) && ((!filters.forSale && !hasOfferFilters(filters)) || !!prices[c.id]));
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

const KEY = 'binder_shop_filters';

/** Reads saved filters defensively: only known fields of the right kind, anything else as in defaultFilters. */
export function parseFilters(raw) {
  const out = defaultFilters();
  let data = null;
  try { data = JSON.parse(raw); } catch (e) { return out; }
  if (!data || typeof data !== 'object') return out;
  for (const key of Object.keys(out)) {
    if (typeof data[key] !== typeof out[key]) continue;
    if (key === 'sort' && !SORTS.some((s) => s.id === data[key])) continue;
    if (typeof out[key] === 'string') out[key] = data[key].slice(0, 40);
    else out[key] = data[key];
  }
  return out;
}

export function loadFilters(storage = typeof localStorage === 'undefined' ? null : localStorage) {
  try { return storage ? parseFilters(storage.getItem(KEY)) : defaultFilters(); } catch (e) { return defaultFilters(); }
}

export function saveFilters(filters, storage = typeof localStorage === 'undefined' ? null : localStorage) {
  try { if (storage) storage.setItem(KEY, JSON.stringify(filters)); } catch (e) { /* not remembered */ }
}
