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
  'checkout:quote': { max: 120, window: 3600, what: 'shipping quotes' },
  'checkout:create': { max: 20, window: 3600, what: 'checkouts' },
  'order:sync': { max: 300, window: 3600, what: 'order checks' },
  'seller:save': { max: 30, window: 3600, what: 'seller profile changes' },
  'seller:stripe': { max: 10, window: 3600, what: 'payout set-up attempts' },
  'seller:delete': { max: 5, window: 86400, what: 'seller profile removals' },
  'cloud:sync': { max: 1200, window: 3600, what: 'syncs' },
  // by address, for what needs no account
  register: { max: 10, window: 3600, what: 'new accounts from here' },
};
const KEEP_SECONDS = 86400;

// The hit is written by the same statement that checks the count, so requests sent together cannot all slip through.
async function take(db, table, column, who, action, at) {
  const limit = LIMITS[action];
  if (!limit) return 0;
  const since = at - limit.window;
  const res = await db
    .prepare(`INSERT INTO ${table} (${column}, action, at) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM ${table} WHERE ${column} = ?1 AND action = ?2 AND at > ?4) < ?5`)
    .bind(who, action, at, since, limit.max)
    .run();
  if (res.meta.changes === 1) return 0;
  const row = await db.prepare(`SELECT MIN(at) AS oldest FROM ${table} WHERE ${column} = ? AND action = ? AND at > ?`).bind(who, action, since).first();
  return Math.max(1, row.oldest + limit.window - at);
}

/**
 * Counts one `action` by `userId`. Returns 0 when it is allowed (and recorded), or how many seconds to wait when the limit is reached
 * (nothing is recorded then).
 */
export async function takeHit(db, userId, action, at = nowSeconds()) {
  await db.prepare('DELETE FROM rate_hits WHERE user_id = ? AND at < ?').bind(userId, at - KEEP_SECONDS).run();
  return take(db, 'rate_hits', 'user_id', userId, action, at);
}

const refusal = (action, wait) => {
  if (!wait) return null;
  const minutes = Math.ceil(wait / 60);
  return fail(`Too many ${LIMITS[action].what} just now. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, 429, { 'Retry-After': String(wait) });
};

/** The 429 answer for a refused action, or null when it is allowed. Use as: `const slow = await limited(...); if (slow) return slow;` */
export async function limited(db, userId, action) {
  return refusal(action, await takeHit(db, userId, action));
}

/** `limited` for a caller without an account, counted by address (lib.js clientIp). */
export async function limitedByIp(db, ip, action) {
  const at = nowSeconds();
  await db.prepare('DELETE FROM ip_hits WHERE at < ?').bind(at - KEEP_SECONDS).run();
  return refusal(action, await take(db, 'ip_hits', 'ip', ip, action, at));
}
