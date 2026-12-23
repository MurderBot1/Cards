/**
 * priceAlerts.js
 * Which wishlist cards have news: a price well below what it was, or a seller who has just listed one. Kept on this device.
 *
 * For each card the state remembers `ref`, the price a drop is measured from (the first one seen, raised when the price
 * rises), and `stocked`, whether it was for sale when last looked at. Opening the card (`acknowledge`) makes today's the
 * new starting point. Pure apart from load/save.
 */
export const ALERTS_KEY = 'binder_price_alerts_v1';
export const DROP_SHARE = 0.1;    // 10% down...
export const DROP_USD = 0.5;      // ...and at least this much, so pennies don't count

/** A foil copy has its own price, so it is followed on its own. */
export const alertKey = (card, priceKey) => `${priceKey(card)}${card.foil === true ? '|foil' : ''}`;

/**
 * `cards` is the wishlist; `priceOf(card)` gives dollars or null, `stockedOf(card)` true/false, or undefined when unknown.
 * Returns { state, alerts }: the state to keep (cards no longer listed are dropped) and key -> { drop?: { from, to,
 * percent }, listed?: true }.
 */
export function updateAlerts(state, cards, { keyOf, priceOf, stockedOf }) {
  const next = {};
  const alerts = new Map();
  for (const card of cards) {
    const key = keyOf(card);
    const entry = { ...(next[key] || state[key]) };
    const alert = {};
    const price = priceOf(card);
    if (price !== null) {
      if (typeof entry.ref !== 'number' || price > entry.ref) entry.ref = price;
      const fall = entry.ref - price;
      if (fall >= DROP_USD - 1e-9 && fall >= entry.ref * DROP_SHARE - 1e-9) alert.drop = { from: entry.ref, to: price, percent: Math.round((fall / entry.ref) * 100) };
    }
    const stocked = stockedOf(card);
    if (stocked !== undefined) {
      // only a card that was seen without a seller can be "newly listed"; once sold out again it can be, later
      if (entry.stocked === undefined || !stocked) entry.stocked = stocked;
      if (stocked && entry.stocked === false) alert.listed = true;
    }
    next[key] = entry;
    if (alert.drop || alert.listed) alerts.set(key, alert);
  }
  return { state: next, alerts };
}

/** The person has seen this card's news. */
export function acknowledge(state, key, price, stocked) {
  const entry = { ...state[key] };
  if (price !== null) entry.ref = price;
  if (stocked !== undefined) entry.stocked = stocked;
  return { ...state, [key]: entry };
}

export function loadAlertState() {
  try {
    const data = JSON.parse(localStorage.getItem(ALERTS_KEY) || '{}');
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch (e) { return {}; }
}

export function saveAlertState(state) {
  try { localStorage.setItem(ALERTS_KEY, JSON.stringify(state)); } catch (e) { /* not remembered */ }
}
