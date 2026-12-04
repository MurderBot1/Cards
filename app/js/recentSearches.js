/**
 * recentSearches.js
 * The last few things searched for in the shop, newest first, kept between visits (the shop shows them as chips under the empty search box). Pure
 * list handling plus a small saved-in-the-browser store.
 */
export const MAX_RECENT = 8;
const KEY = 'binder_recent_searches';

/** `list` with `query` put first: trimmed, ignoring case duplicates, ignoring anything under two characters, at most `max` kept. */
export function addRecent(list, query, max = MAX_RECENT) {
  const text = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (text.length < 2) return list.slice(0, max);
  return [text, ...list.filter((q) => q.toLowerCase() !== text.toLowerCase())].slice(0, max);
}

/** Reads a saved list defensively: only strings, at most `max`. */
export function parseRecent(raw, max = MAX_RECENT) {
  try {
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data.filter((q) => typeof q === 'string' && q.trim()).slice(0, max) : [];
  } catch (e) {
    return [];
  }
}

export function loadRecent(storage = typeof localStorage === 'undefined' ? null : localStorage) {
  try { return storage ? parseRecent(storage.getItem(KEY)) : []; } catch (e) { return []; }
}

export function saveRecent(list, storage = typeof localStorage === 'undefined' ? null : localStorage) {
  try { if (storage) storage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* not remembered */ }
}
