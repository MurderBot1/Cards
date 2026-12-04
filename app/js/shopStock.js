/**
 * shopStock.js — which cards of a wishlist the shop has for sale right now, and from how much.
 */

/** The catalog ids worth asking the shop about: distinct, in order, only cards that have one. */
export function stockIds(cards, asked = new Set()) {
  const out = [];
  for (const card of cards || []) {
    const id = card && typeof card.uid === 'string' ? card.uid : '';
    if (id && !asked.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

/** The shop's answer ({ id: { fromCents, count } }) cut down to what can be shown: ids with a seller and a price. */
export function inStock(prices) {
  const out = {};
  for (const [id, p] of Object.entries(prices || {})) {
    if (p && Number(p.count) > 0 && Number.isFinite(Number(p.fromCents))) out[id] = { fromCents: Number(p.fromCents), count: Number(p.count) };
  }
  return out;
}

/** "In shop from $1.50" — `money` formats dollars. */
export function stockText(entry, money) {
  return entry ? `In shop from ${money(entry.fromCents / 100)}` : '';
}
