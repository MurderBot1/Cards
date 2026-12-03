/**
 * deckStats.js
 * The numbers of a deck beyond its curve: how many cards, lands and spells it has, how its colors are balanced, and what it is worth.
 * Pure: what is known of each card is passed in (cardInfo.js), and the price total (prices.js collectionValue) comes from the caller.
 */

export const STAT_COLORS = ['W', 'U', 'B', 'R', 'G'];
export const STAT_COLOR_NAMES = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green', C: 'colorless' };

const copiesOf = (card) => Math.max(0, Math.floor(Number(card && card.quantity) || 0));

/**
 * { total, lands, spells, unknown, other, avgMv, balance, value }
 *   total: all copies; lands / spells: Magic copies that are / are not lands; unknown: Magic copies not looked up yet; other: copies of other games;
 *   avgMv: mean mana value of the spells (null when none); value: { total, priced, unpriced } or null when prices are off.
 *   balance: [{ key, name, copies, share }] for each color that appears (a card of two colors counts for both) then colorless, `share` a 0..1 fraction
 *   of all those counts, so a two-color deck reads as about half and half.
 */
export function deckStats(cards, infoOf, value = null) {
  const out = { total: 0, lands: 0, spells: 0, unknown: 0, other: 0, avgMv: null, balance: [], value };
  const counts = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  let manaSum = 0;
  for (const card of cards || []) {
    const copies = copiesOf(card);
    if (copies === 0) continue;
    out.total += copies;
    if (card.game !== 'mtg') { out.other += copies; continue; }
    const info = infoOf(card);
    if (!info) { out.unknown += copies; continue; }
    if (info.land) { out.lands += copies; continue; }
    out.spells += copies;
    manaSum += (Number.isFinite(info.mv) ? info.mv : 0) * copies;
    const colors = typeof info.colors === 'string' ? [...info.colors].filter((c) => STAT_COLORS.includes(c)) : [];
    if (colors.length === 0) counts.C += copies;
    for (const c of colors) counts[c] += copies;
  }
  out.avgMv = out.spells > 0 ? manaSum / out.spells : null;
  const sum = Object.values(counts).reduce((a, b) => a + b, 0);
  out.balance = [...STAT_COLORS, 'C']
    .filter((key) => counts[key] > 0)
    .map((key) => ({ key, name: STAT_COLOR_NAMES[key], copies: counts[key], share: sum > 0 ? counts[key] / sum : 0 }));
  return out;
}
