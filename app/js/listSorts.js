/**
 * listSorts.js — the card order chosen for each list, kept on this device so a list opens the way it was left.
 */
export const LIST_SORTS_KEY = 'binder_list_sorts';

/** Reads the stored text into { listId: sort }, keeping only entries whose sort is one of `allowed`. */
export function parseListSorts(text, allowed) {
  let data;
  try { data = JSON.parse(text); } catch { return {}; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const out = {};
  for (const [id, sort] of Object.entries(data)) {
    if (typeof sort === 'string' && sort !== '' && allowed.includes(sort)) out[id] = sort;
  }
  return out;
}

/** The map with one list's sort set; '' (the default order) forgets it. */
export function withListSort(map, id, sort) {
  const next = { ...map };
  if (sort) next[id] = sort; else delete next[id];
  return next;
}

export function loadListSorts(allowed) {
  try { return parseListSorts(localStorage.getItem(LIST_SORTS_KEY), allowed); } catch { return {}; }
}

export function saveListSorts(map) {
  try { localStorage.setItem(LIST_SORTS_KEY, JSON.stringify(map)); } catch { /* not remembered */ }
}
