// Seller ratings and reviews. A buyer can review a seller once per delivered order, after it arrives (an order that was refunded can't be reviewed).
//   POST /api/shop/review                  { groupId, rating: 1-5, comment? } -> { ok }   (the buyer of that order only; once)
//   GET  /api/shop/seller/reviews?seller=name&offset= public -> { seller, average, count, reviews: [{ rating, comment, createdAt }] }
// Reviews never show who wrote them. A seller's average and count also ride along on every listing (listings.js). Anyone signed
// in can report a review (by the random id in `review_meta`), and an admin can hide it: it then neither shows nor counts.
import { fail, json, readJson, sessionUser } from './lib.js';
import { nowSeconds } from './money.js';

export const COMMENT_MAX = 500;
const PAGE = 20;

const ARRIVED = ['delivered', 'paying', 'paid_out'];
/**
 * A sale can be reviewed once it arrived, and still after a refund if it had shipped (so a seller can't stop a bad review by
 * refunding first). Something refunded before it was ever sent can't be.
 */
export const canBeReviewed = (g) => ARRIVED.includes(g.status) || ((g.status === 'refunded' || g.status === 'refunding') && !!(g.shipped_at || g.delivered_at));

// SQL on `reviews rv`: not hidden by an admin, and not a seller rating themselves
const NOT_HIDDEN = 'NOT EXISTS (SELECT 1 FROM review_meta m WHERE m.group_id = rv.group_id AND m.hidden = 1)';
export const COUNTED_REVIEW = `rv.buyer_id != rv.seller_id AND ${NOT_HIDDEN}`;

/** Checks a review: { review: { rating, comment } } or { error }. */
export function cleanReview(body) {
  if (!body || typeof body !== 'object') return { error: 'Send the review as JSON' };
  const rating = body.rating;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: 'Give 1 to 5 stars' };
  const comment = typeof body.comment === 'string' ? body.comment.replace(/\s+/g, ' ').trim().slice(0, COMMENT_MAX) : '';
  return { review: { rating, comment } };
}

/** A seller's average rating and count, rounded to one decimal: null when nobody has reviewed them. */
export const ratingOut = (average, count) => (count > 0 ? { average: Math.round(average * 10) / 10, count } : null);

export async function onReview({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Sign in to leave a review', 401);
  const body = await readJson(request);
  const checked = cleanReview(body);
  if (checked.error) return fail(checked.error, 400);
  const groupId = typeof body.groupId === 'string' ? body.groupId : '';
  const group = await env.DB.prepare('SELECT g.id, g.seller_id, g.status, g.shipped_at, g.delivered_at, o.buyer_id FROM order_groups g JOIN orders o ON o.id = g.order_id WHERE g.id = ?').bind(groupId).first();
  if (!group || group.buyer_id !== user.id) return fail('That order was not found', 404);
  if (group.seller_id === user.id) return fail("You can't review yourself", 409);
  if (!canBeReviewed(group)) return fail('You can review a seller once the order has arrived', 409);
  const res = await env.DB
    .prepare('INSERT OR IGNORE INTO reviews (group_id, seller_id, buyer_id, rating, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(group.id, group.seller_id, user.id, checked.review.rating, checked.review.comment, nowSeconds())
    .run();
  if (res.meta.changes !== 1) return fail('You already reviewed this order', 409);
  return json({ ok: true }, 201);
}

export async function onSellerReviews({ request, env }) {
  const q = new URL(request.url).searchParams;
  const name = (q.get('seller') || '').trim().toLowerCase().slice(0, 40);
  const seller = name ? await env.DB.prepare('SELECT u.id, u.username FROM users u JOIN sellers s ON s.user_id = u.id WHERE u.username_lower = ?').bind(name).first() : null;
  if (!seller) return fail('That seller was not found', 404);
  const offset = Math.max(0, Number.parseInt(q.get('offset') || '0', 10) || 0);
  // every review gets an id that says nothing about its order (the seller knows their order ids, and reviews are anonymous)
  await env.DB.prepare("INSERT OR IGNORE INTO review_meta (group_id, public_id) SELECT group_id, 'rvw_' || lower(hex(randomblob(10))) FROM reviews WHERE seller_id = ?").bind(seller.id).run();
  const stats = await env.DB.prepare(`SELECT AVG(rating) AS average, COUNT(*) AS n FROM reviews rv WHERE rv.seller_id = ? AND ${COUNTED_REVIEW}`).bind(seller.id).first();
  const rows = await env.DB.prepare(`SELECT m.public_id, rv.rating, rv.comment, rv.created_at FROM reviews rv JOIN review_meta m ON m.group_id = rv.group_id WHERE rv.seller_id = ? AND ${COUNTED_REVIEW} ORDER BY rv.created_at DESC LIMIT ? OFFSET ?`).bind(seller.id, PAGE + 1, offset).all();
  return json({
    seller: seller.username,
    ...(ratingOut(stats.average, stats.n) || { average: 0, count: 0 }),
    reviews: rows.results.slice(0, PAGE).map((r) => ({ id: r.public_id, rating: r.rating, comment: r.comment, createdAt: r.created_at })),
    hasMore: rows.results.length > PAGE,
  });
}
