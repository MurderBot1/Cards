/**
 * binderStats.js
 * Statistics across all collections: how many cards, how many different ones, the split by game and rarity, what it is worth,
 * and the most valuable cards. Only collections count (decks reuse cards, wishlists and tradelists are not owned). Pure.
 */
import { kindOf } from './listKinds.js';

const copiesOf = (c) => Math.max(0, Math.floor(Number(c.quantity) || 0));

/**
 * { lists, copies, different, byGame: [{ game, copies }], byRarity: [{ rarity, copies }], value, top }.
 * `priceOf(card)` is the price of one copy or null; value is { total, priced, unpriced } (rows) or null when no prices are asked for;
 * top is the `topN` rows worth the most, each { card, copies, each, total }.
 */
export function binderStats(lists, priceOf = null, topN = 5) {
  const owned = (lists || []).filter((l) => kindOf(l) === 'collection');
  const out = { lists: owned.length, copies: 0, different: 0, byGame: [], byRarity: [], value: priceOf ? { total: 0, priced: 0, unpriced: 0 } : null, top: [] };
  const games = new Map();
  const rarities = new Map();
  const seen = new Set();
  const priced = [];
  for (const list of owned) {
    for (const card of list.cards || []) {
      const copies = copiesOf(card);
      if (copies === 0) continue;
      out.copies += copies;
      seen.add(`${card.game}|${String(card.name).toLowerCase()}`);
      games.set(card.game, (games.get(card.game) || 0) + copies);
      const rarity = card.rarity || 'Unknown';
      rarities.set(rarity, (rarities.get(rarity) || 0) + copies);
      if (priceOf) {
        const each = priceOf(card);
        if (Number.isFinite(each)) {
          out.value.total += each * copies;
          out.value.priced += 1;
          priced.push({ card, copies, each, total: each * copies });
        } else {
          out.value.unpriced += 1;
        }
      }
    }
  }
  out.different = seen.size;
  const sorted = (map, key) => [...map].map(([k, copies]) => ({ [key]: k, copies })).sort((a, b) => b.copies - a.copies || String(a[key]).localeCompare(String(b[key])));
  out.byGame = sorted(games, 'game');
  out.byRarity = sorted(rarities, 'rarity');
  out.top = priced.sort((a, b) => b.total - a.total || String(a.card.name).localeCompare(String(b.card.name))).slice(0, topN);
  return out;
}
