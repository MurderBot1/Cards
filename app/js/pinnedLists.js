/**
 * pinnedLists.js — lists the person pinned: they come first in their section of the Collection tab. Kept on this device.
 */
export const PINNED_KEY = 'binder_pinned_lists';

/** Reads the stored text into a list of list ids (strings, no repeats). */
export function parsePinned(text) {
  let data;
  try { data = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(data)) return [];
  return [...new Set(data.filter((id) => typeof id === 'string' && id))];
}

/** The ids with `id` added, or removed when it is there already (a new array). */
export function togglePinned(ids, id) {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

/** The lists with the pinned ones first; each group keeps its order. A new array. */
export function pinnedFirst(lists, ids) {
  const rank = (l) => (ids.includes(l.id) ? 0 : 1);
  return (lists || []).map((l, i) => ({ l, i })).sort((a, b) => rank(a.l) - rank(b.l) || a.i - b.i).map((x) => x.l);
}

export function loadPinned() {
  try { return parsePinned(localStorage.getItem(PINNED_KEY)); } catch { return []; }
}

export function savePinned(ids) {
  try { localStorage.setItem(PINNED_KEY, JSON.stringify(ids)); } catch { /* not remembered */ }
}
