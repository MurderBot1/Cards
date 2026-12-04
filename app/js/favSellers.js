/**
 * favSellers.js — sellers the person starred; their offers come first and carry a filled star. Kept on this device.
 */
export const FAV_SELLERS_KEY = 'binder_fav_sellers';
export const MAX_FAV_SELLERS = 50;

/** Reads the stored text into a list of seller names (strings, no repeats ignoring case, at most MAX_FAV_SELLERS). */
export function parseFavSellers(text) {
  let data;
  try { data = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(data)) return [];
  const seen = new Set();
  const out = [];
  for (const name of data) {
    if (typeof name !== 'string' || !name.trim() || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
    if (out.length === MAX_FAV_SELLERS) break;
  }
  return out;
}

export const isFavSeller = (list, name) => list.some((n) => n.toLowerCase() === String(name || '').toLowerCase());

/** The list with `name` added, or removed when it is there already (a new array). */
export function toggleFavSeller(list, name) {
  if (isFavSeller(list, name)) return list.filter((n) => n.toLowerCase() !== String(name).toLowerCase());
  return [...list, String(name)].slice(-MAX_FAV_SELLERS);
}

/** The offers with starred sellers first; each group keeps its order. A new array. */
export function favFirst(offers, list) {
  const fav = (o) => (isFavSeller(list, o.seller) ? 0 : 1);
  return offers.map((o, i) => ({ o, i })).sort((a, b) => fav(a.o) - fav(b.o) || a.i - b.i).map((x) => x.o);
}

export function loadFavSellers() {
  try { return parseFavSellers(localStorage.getItem(FAV_SELLERS_KEY)); } catch { return []; }
}

export function saveFavSellers(list) {
  try { localStorage.setItem(FAV_SELLERS_KEY, JSON.stringify(list)); } catch { /* not remembered */ }
}
