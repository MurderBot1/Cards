/**
 * tradeExtras.js
 * "Trade extras": cards you hold more of than you need. A card's copies are counted across all your collections (by name and game); what is kept
 * is a playset (4) or the most any one deck needs, whichever is more; the rest is what you could trade away. Basic lands are left out.
 * Pure functions on lists.
 */
import { kindOf } from './listKinds.js';

export const PLAYSET = 4;
const BASIC_LANDS = new Set(['plains', 'island', 'swamp', 'mountain', 'forest', 'wastes', 'snow-covered plains', 'snow-covered island', 'snow-covered swamp', 'snow-covered mountain', 'snow-covered forest']);
const keyOf = (c) => `${c.game || 'mtg'}|${String(c.name || '').trim().toLowerCase()}`;
const copies = (c) => Math.max(0, Math.floor(Number(c.quantity) || 0));

/**
 * [{ card, owned, keep, extra }] for each card with extras, most extras first. `lists` are all the person's lists;
 * only collections count as owned, and decks set how many to keep.
 */
export function tradeExtras(lists, playset = PLAYSET) {
  const owned = new Map();
  const needed = new Map();
  for (const list of lists || []) {
    const kind = kindOf(list);
    for (const card of list.cards || []) {
      const key = keyOf(card);
      if (kind === 'collection') {
        const row = owned.get(key) || { card, owned: 0 };
        row.owned += copies(card);
        owned.set(key, row);
      } else if (kind === 'deck' && card.board !== 'maybe') {
        needed.set(key, Math.max(needed.get(key) || 0, copies(card)));
      }
    }
  }
  const out = [];
  for (const [key, row] of owned) {
    if (BASIC_LANDS.has(String(row.card.name || '').trim().toLowerCase())) continue;
    const keep = Math.max(playset, needed.get(key) || 0);
    if (row.owned > keep) out.push({ card: row.card, owned: row.owned, keep, extra: row.owned - keep });
  }
  out.sort((a, b) => b.extra - a.extra || String(a.card.name).localeCompare(String(b.card.name)));
  return out;
}

/** The extras as cards for a tradelist (the extra copies, nothing of the deck marks). */
export function tradelistCards(extras) {
  return extras.map(({ card, extra }) => {
    const out = { name: card.name, game: card.game, set: card.set, rarity: card.rarity, image: card.image, condition: card.condition, quantity: extra };
    for (const key of ['number', 'foil', 'language']) if (card[key] !== undefined) out[key] = card[key];
    return out;
  });
}
