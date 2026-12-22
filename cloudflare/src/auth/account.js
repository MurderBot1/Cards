// What a signed-in person can do to their own account. A stolen session token alone is not enough for the last two.
//   POST /api/auth/logout-all                          -> { ok }      every device, this one included
//   POST /api/auth/password { password, newPassword }  -> { username, token, expires_at }   every other session ends
//   POST /api/auth/delete   { password }               -> { ok }
// There is no "forgot my password": the service sends no email.
import { checkPassword, confirmPassword, createSession, fail, hashPassword, json, readJson, sessionUser } from '../lib.js';
import { nowSeconds } from '../money.js';
import { stripeCall } from '../stripe.js';

const endSessions = (db, userId) => db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();

export async function onSignOutEverywhere({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  await endSessions(env.DB, user.id);
  return json({ ok: true });
}

export async function onChangePassword({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  const body = (await readJson(request)) || {};
  const problem = checkPassword(body.newPassword);
  if (problem) return fail(problem, 400);
  const refused = await confirmPassword(env.DB, request, user, body.password);
  if (refused) return refused;
  await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(body.newPassword), user.id).run();
  await endSessions(env.DB, user.id);
  return json({ username: user.username, ...(await createSession(env.DB, user.id)) });
}

// The users row stays, stripped of anything personal: orders, sales and reviews point at it, and the other side of a sale keeps
// its history. The name and email become free again.
export async function onDeleteAccount({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Not signed in', 401);
  const db = env.DB;
  const refused = await confirmPassword(db, request, user, ((await readJson(request)) || {}).password);
  if (refused) return refused;

  const open = "('awaiting_shipment', 'shipped', 'delivered', 'paying', 'refunding')";
  const busy = await db
    .prepare(`SELECT (SELECT COUNT(*) FROM order_groups g JOIN orders o ON o.id = g.order_id WHERE (g.seller_id = ?1 OR o.buyer_id = ?1) AND g.status IN ${open})
      + (SELECT COUNT(*) FROM orders o WHERE o.status = 'pending' AND o.expires_at > ?2 AND (o.buyer_id = ?1 OR EXISTS (SELECT 1 FROM order_groups g WHERE g.order_id = o.id AND g.seller_id = ?1))) AS n`)
    .bind(user.id, nowSeconds())
    .first();
  if (busy.n > 0) return fail('You still have orders in progress: they have to arrive, be paid or be refunded first', 409);

  // what Stripe holds about them, best effort
  const seller = await db.prepare('SELECT stripe_account FROM sellers WHERE user_id = ?').bind(user.id).first();
  if (seller && seller.stripe_account) {
    try { await stripeCall(env, 'POST', `/v2/core/accounts/${encodeURIComponent(seller.stripe_account)}/close`, { applied_configurations: ['merchant'] }); } catch { /* it stays in Stripe */ }
  }
  const buyer = await db.prepare('SELECT stripe_customer FROM buyers WHERE user_id = ?').bind(user.id).first();
  if (buyer && buyer.stripe_customer) {
    try { await stripeCall(env, 'DELETE', `/v1/customers/${encodeURIComponent(buyer.stripe_customer)}`); } catch { /* it stays in Stripe */ }
  }

  const gone = `deleted:${user.id}`;   // a colon can't be typed into a username, so nobody can take this one first
  const lower = user.username.toLowerCase();
  const own = (table) => db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(user.id);
  await db.batch([
    db.prepare("UPDATE users SET username = ?, username_lower = ?, email = ?, password_hash = 'deleted' WHERE id = ?").bind(gone, gone, gone, user.id),
    db.prepare("UPDATE listings SET status = 'removed', note = '', updated_at = ? WHERE seller_id = ?").bind(nowSeconds(), user.id),
    ...['sessions', 'sync_docs', 'shares', 'public_lists', 'sellers', 'buyers', 'cart_items', 'rate_hits'].map(own),
    db.prepare('DELETE FROM login_known WHERE username_lower = ?').bind(lower),
    db.prepare('DELETE FROM login_failures WHERE username_lower = ?').bind(lower),
  ]);
  return json({ ok: true });
}
