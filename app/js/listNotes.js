/**
 * listNotes.js — a short private note per list ("for the Friday trade", "needs 2 more lands"), kept on this device.
 */
export const NOTES_KEY = 'binder_list_notes';
export const MAX_NOTE = 500;

/** Reads the stored text into { listId: note }, dropping anything that is not a non-empty string (cut to MAX_NOTE). */
export function parseNotes(text) {
  let data;
  try { data = JSON.parse(text); } catch { return {}; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const out = {};
  for (const [id, note] of Object.entries(data)) {
    if (typeof note === 'string' && note.trim()) out[id] = note.trim().slice(0, MAX_NOTE);
  }
  return out;
}

/** The map with one list's note set; an empty note forgets it. A new object. */
export function withNote(map, id, note) {
  const next = { ...map };
  const text = String(note == null ? '' : note).trim().slice(0, MAX_NOTE);
  if (text) next[id] = text; else delete next[id];
  return next;
}

export function loadNotes() {
  try { return parseNotes(localStorage.getItem(NOTES_KEY)); } catch { return {}; }
}

export function saveNotes(map) {
  try { localStorage.setItem(NOTES_KEY, JSON.stringify(map)); } catch { /* not remembered */ }
}
