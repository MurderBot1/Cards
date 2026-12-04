/**
 * backup.js
 * A backup file: every list (collections, decks, tradelist, wishlist) with its cards and deck marks, as JSON, and reading one back safely.
 * Restoring never overwrites: each list in the file becomes a new list (named "... (restored)" when the name is taken), except the tradelist
 * and the wishlist, which are one each and take the cards. Pure.
 */
import { KINDS, kindOf } from './listKinds.js';

export const BACKUP_FORMAT = 'binder-backup';
export const BACKUP_VERSION = 1;
const CARD_FIELDS = ['name', 'game', 'set', 'rarity', 'image', 'condition', 'number', 'foil', 'language', 'quantity', 'owned', 'board', 'commander'];
const GAMES = ['mtg', 'pokemon', 'yugioh'];
const MAX_NAME = 80;

const cleanCard = (c) => {
  const out = {};
  for (const key of CARD_FIELDS) if (c[key] !== undefined) out[key] = c[key];
  return out;
};

/** The backup of `lists` as an object (JSON.stringify it to save). */
export function makeBackup(lists, now = new Date()) {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exported: now.toISOString(),
    lists: (lists || []).map((l) => {
      const out = { name: l.name, kind: kindOf(l), cards: (l.cards || []).map(cleanCard) };
      if (l.game) out.game = l.game;
      if (l.format) out.format = l.format;
      return out;
    }),
  };
}

/** { lists } from a backup file's text, or { error }. Rows that cannot be a card are dropped; counts are whole numbers from 1. */
export function readBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { error: 'That is not a Binder backup file.' };
  }
  if (!data || data.format !== BACKUP_FORMAT || !Array.isArray(data.lists)) return { error: 'That is not a Binder backup file.' };
  if (!Number.isInteger(data.version) || data.version > BACKUP_VERSION) return { error: 'That backup is from a newer version of Binder.' };
  const lists = [];
  for (const l of data.lists) {
    if (!l || typeof l !== 'object' || typeof l.name !== 'string' || !KINDS.includes(l.kind) || !Array.isArray(l.cards)) continue;
    const cards = [];
    for (const c of l.cards) {
      if (!c || typeof c !== 'object' || typeof c.name !== 'string' || !c.name.trim() || !GAMES.includes(c.game)) continue;
      const qty = Math.floor(Number(c.quantity));
      if (!Number.isFinite(qty) || qty < 1) continue;
      const card = cleanCard(c);
      card.quantity = qty;
      cards.push(card);
    }
    const list = { name: l.name.trim().slice(0, MAX_NAME) || 'Restored list', kind: l.kind, cards };
    if (typeof l.game === 'string') list.game = l.game;
    if (typeof l.format === 'string') list.format = l.format;
    lists.push(list);
  }
  return { lists };
}

/** A free name for a restored list. */
export function restoredName(name, taken) {
  const used = new Set((taken || []).map((n) => String(n).toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let n = 1; ; n += 1) {
    const tail = n === 1 ? ' (restored)' : ` (restored ${n})`;
    const candidate = `${name.slice(0, MAX_NAME - tail.length)}${tail}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** What a file of lists holds, in words: "3 lists, 120 cards". */
export function describeBackup(lists) {
  const cards = lists.reduce((n, l) => n + l.cards.reduce((m, c) => m + c.quantity, 0), 0);
  return `${lists.length} list${lists.length === 1 ? '' : 's'}, ${cards.toLocaleString('en-US')} card${cards === 1 ? '' : 's'}`;
}
