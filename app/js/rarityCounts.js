/**
 * rarityCounts.js
 * How many copies of each rarity a list holds, rarest last in the usual order (common to mythic), anything else after, as one line of text. Pure.
 */
const ORDER = ['common', 'uncommon', 'rare', 'super rare', 'rare holo', 'ultra rare', 'secret rare', 'mythic', 'mythic rare', 'special'];

/** [{ rarity, copies }] in the usual order (unknown names alphabetical after those); cards with no rarity are left out. */
export function rarityCounts(cards) {
  const counts = new Map();
  for (const card of cards) {
    const r = String(card.rarity || '').trim();
    if (!r) continue;
    const key = r.toLowerCase();
    const entry = counts.get(key) || { rarity: r, copies: 0 };
    entry.copies += Number(card.quantity) || 0;
    counts.set(key, entry);
  }
  const rank = (k) => { const i = ORDER.indexOf(k); return i === -1 ? ORDER.length : i; };
  return [...counts.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0])).map(([, v]) => v).filter((v) => v.copies > 0);
}

/** "Common 12 · Rare 3", or '' when nothing has a rarity. */
export function rarityLine(cards) {
  return rarityCounts(cards).map((r) => `${r.rarity} ${r.copies}`).join(' · ');
}
