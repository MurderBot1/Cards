// Rate limits on what a signed-in person can do over and over: making and changing listings, filling the cart, address look-ups.
// Each action may happen `max` times in a rolling `window` (seconds); past that the request is refused with 429 and a Retry-After.
// The hits are rows in `rate_hits` (kept for a day). The limits are generous for a person and a wall for a script.
import { fail } from './lib.js';
import { nowSeconds } from './money.js';

export const LIMITS = {
  'listing:create': { max: 60, window: 3600, what: 'listings' },
  'listing:change': { max: 300, window: 3600, what: 'listing changes' },
  'cart:set': { max: 600, window: 3600, what: 'cart changes' },
  'address:suggest': { max: 300, window: 3600, what: 'address look-ups' },
};
const KEEP_SECONDS = 86400;

/**
 * Counts one `action` by `userId`. Returns 0 when it is allowed (and recorded), or how many seconds to wait when the limit is reached
 * (nothing is recorded then).
 */
export async function takeHit(db, userId, action, at = nowSeconds()) {
  const limit = LIMITS[action];
  if (!limit) return 0;
  const since = at - limit.window;
  const row = await db.prepare('SELECT COUNT(*) AS n, MIN(at) AS oldest FROM rate_hits WHERE user_id = ? AND action = ? AND at > ?').bind(userId, action, since).first();
  if (row.n >= limit.max) return Math.max(1, row.oldest + limit.window - at);
  await db.prepare('INSERT INTO rate_hits (user_id, action, at) VALUES (?, ?, ?)').bind(userId, action, at).run();
  if (row.n === 0) await db.prepare('DELETE FROM rate_hits WHERE user_id = ? AND at < ?').bind(userId, at - KEEP_SECONDS).run();
  return 0;
}

/** The 429 answer for a refused action, or null when it is allowed. Use as: `const slow = await limited(...); if (slow) return slow;` */
export async function limited(db, userId, action) {
  const wait = await takeHit(db, userId, action);
  if (!wait) return null;
  const minutes = Math.ceil(wait / 60);
  return fail(`Too many ${LIMITS[action].what} just now. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, 429, { 'Retry-After': String(wait) });
}
