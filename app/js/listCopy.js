/**
 * listCopy.js
 * "Duplicate": a copy of a collection or deck under a new name. Pure helpers (the calls to the store are in collections.js).
 */
const MAX_NAME = 80;   // the longest list name the store accepts

/** "Burn (copy)", or "Burn (copy 2)" ... when that name is taken; cut to fit the name limit. */
export function copyName(name, taken) {
  const used = new Set((taken || []).map((n) => String(n).toLowerCase()));
  const base = String(name || 'List').trim() || 'List';
  for (let n = 1; ; n += 1) {
    const tail = n === 1 ? ' (copy)' : ` (copy ${n})`;
    const candidate = `${base.slice(0, Math.max(1, MAX_NAME - tail.length))}${tail}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** The cards as new cards to add (no ids or deck marks; those are set after). */
export function cardsToCopy(cards) {
  return (cards || []).filter((c) => Math.floor(Number(c.quantity) || 0) >= 1).map((c) => {
    const out = { name: c.name, game: c.game, set: c.set, rarity: c.rarity, image: c.image, condition: c.condition, quantity: Math.floor(c.quantity) };
    for (const key of ['number', 'foil', 'language']) if (c[key] !== undefined) out[key] = c[key];
    return out;
  });
}

/** What makes two rows the same card (how the store stacks them). */
export const sameCardKey = (c) => [c.name, c.set === undefined ? '' : c.set, c.game, c.condition || '', c.foil === true ? 'f' : '', c.language || '', c.number || ''].join('|');

/** For a deck copy: [{ id, board, commander, owned }] for the new cards that need a deck mark carried over from the old ones. */
export function deckMarks(oldCards, newCards) {
  const byKey = new Map(newCards.map((c) => [sameCardKey(c), c]));
  const out = [];
  for (const old of oldCards || []) {
    const fresh = byKey.get(sameCardKey(old));
    if (!fresh) continue;
    const mark = { id: fresh.id };
    if (old.board === 'side' || old.board === 'maybe') mark.board = old.board;
    if (old.commander === true) mark.commander = true;
    if (Number(old.owned) > 0) mark.owned = Math.floor(old.owned);
    if (Object.keys(mark).length > 1) out.push(mark);
  }
  return out;
}
