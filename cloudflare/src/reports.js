// Reports: a signed-in person can report a listing or a seller, and an admin works through the open ones.
//   POST /api/shop/report           { kind: 'listing' | 'seller', target, reason, note? } -> { ok, already? }   (target: a listing id, or a seller's username)
//   GET  /api/admin/reports?status= admin only -> { reports }   (open by default; 'all' for everything, newest first)
//   POST /api/admin/reports/action  admin only { id, action: 'dismiss' | 'remove-listing' | 'suspend-seller' | 'release-payment' | 'refund-buyer' } -> { ok }
// Orders also land here as kind 'order' (a buyer says it did not arrive, a tracking number does not check out, a suspended
// seller's open orders): 'release-payment' pays the seller, 'refund-buyer' refunds, 'dismiss' rejects a "not received".
// Admins are the usernames in ADMIN_USERS (comma separated, whole usernames, default none). Suspending a seller takes down their
// active listings and stops them selling or listing again (`seller_blocks`); their unpaid orders are held.
import { ADMIN_RELEASED, HOLD_MASK, HOLD_NOT_RECEIVED, HOLD_SUSPENDED, fileOrderReport } from './holds.js';
import { fail, json, readJson, sessionUser } from './lib.js';
import { newId, nowSeconds } from './money.js';
import { markDelivered, refundGroup, releasePayout } from './orders.js';

export const REPORT_REASONS = ['counterfeit', 'misleading', 'abuse', 'scam', 'other'];
export const MAX_REPORTS_PER_DAY = 10;
const NOTE_MAX = 500;

/** True when the signed-in user is named in ADMIN_USERS. */
export function isAdmin(env, user) {
  const names = new Set(String((env && env.ADMIN_USERS) || '').split(',').map((n) => n.trim().toLowerCase()).filter(Boolean));
  return !!user && names.has(String(user.username || '').toLowerCase());
}

/** Is this seller suspended? */
export async function sellerBlocked(db, userId) {
  return !!(await db.prepare('SELECT 1 AS x FROM seller_blocks WHERE user_id = ?').bind(userId).first());
}

/** Checks a report body: { report: { kind, target, reason, note } } or { error }. */
export function cleanReport(body) {
  if (!body || typeof body !== 'object') return { error: 'Send the report as JSON' };
  const kind = body.kind;
  if (kind !== 'listing' && kind !== 'seller') return { error: 'Report a listing or a seller' };
  const target = typeof body.target === 'string' ? body.target.trim().slice(0, 80) : '';
  if (!target) return { error: 'Say what you are reporting' };
  if (!REPORT_REASONS.includes(body.reason)) return { error: `The reason must be one of ${REPORT_REASONS.join(', ')}` };
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, NOTE_MAX) : '';
  return { report: { kind, target, reason: body.reason, note } };
}

export async function onReport({ request, env }) {
  const user = await sessionUser(env.DB, request);
  if (!user) return fail('Sign in to report', 401);
  const checked = cleanReport(await readJson(request));
  if (checked.error) return fail(checked.error, 400);
  const r = checked.report;

  let sellerId;
  let listingId = '';
  if (r.kind === 'listing') {
    const row = await env.DB.prepare("SELECT id, seller_id FROM listings WHERE id = ? AND status != 'removed'").bind(r.target).first();
    if (!row) return fail('That listing was not found', 404);
    sellerId = row.seller_id;
    listingId = row.id;
  } else {
    const row = await env.DB.prepare('SELECT u.id FROM users u JOIN sellers s ON s.user_id = u.id WHERE u.username_lower = ?').bind(r.target.toLowerCase()).first();
    if (!row) return fail('That seller was not found', 404);
    sellerId = row.id;
  }
  if (sellerId === user.id) return fail("You can't report yourself", 400);

  const target = r.kind === 'listing' ? listingId : String(sellerId);
  const dup = await env.DB.prepare("SELECT 1 AS x FROM reports WHERE reporter_id = ? AND kind = ? AND target = ? AND status = 'open'").bind(user.id, r.kind, target).first();
  if (dup) return json({ ok: true, already: true });
  const day = await env.DB.prepare('SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ? AND created_at > ?').bind(user.id, nowSeconds() - 86400).first();
  if (day.n >= MAX_REPORTS_PER_DAY) return fail('You have sent a lot of reports today; please try again tomorrow', 429);

  await env.DB
    .prepare('INSERT INTO reports (id, reporter_id, kind, target, seller_id, listing_id, reason, note, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, \'open\', ?)')
    .bind(newId('rpt_'), user.id, r.kind, target, sellerId, listingId, r.reason, r.note, nowSeconds())
    .run();
  return json({ ok: true }, 201);
}

const reportOut = (r) => ({
  id: r.id, kind: r.kind, reason: r.reason, note: r.note, status: r.status, action: r.action || '', createdAt: r.created_at,
  reporter: r.reporter, seller: r.seller, sellerSuspended: !!r.blocked,
  order: r.kind === 'order' && r.group_status ? { groupId: r.target, status: r.group_status, totalCents: r.group_cents } : null,
  listing: r.listing_id ? { id: r.listing_id, name: r.listing_name, status: r.listing_status, priceCents: r.price_cents } : null,
});

async function adminOnly(env, request) {
  const user = await sessionUser(env.DB, request);
  if (!user) return { response: fail('Not signed in', 401) };
  if (!isAdmin(env, user)) return { response: fail('Not allowed', 403) };
  return { user };
}

export async function onAdminReports({ request, env }) {
  const gate = await adminOnly(env, request);
  if (gate.response) return gate.response;
  const status = new URL(request.url).searchParams.get('status') || 'open';
  const where = status === 'all' ? '' : 'WHERE r.status = ?';
  const rows = await env.DB
    .prepare(`SELECT r.*, ru.username AS reporter, su.username AS seller, l.name AS listing_name, l.status AS listing_status, l.price_cents AS price_cents,
      g.status AS group_status, g.items_cents + g.shipping_cents AS group_cents,
      (SELECT 1 FROM seller_blocks b WHERE b.user_id = r.seller_id) AS blocked
      FROM reports r JOIN users ru ON ru.id = r.reporter_id JOIN users su ON su.id = r.seller_id LEFT JOIN listings l ON l.id = r.listing_id
      LEFT JOIN order_groups g ON r.kind = 'order' AND g.id = r.target
      ${where} ORDER BY r.created_at DESC LIMIT 100`)
    .bind(...(where ? [status] : []))
    .all();
  return json({ reports: rows.results.map(reportOut) });
}

export async function onAdminAction({ request, env }) {
  const gate = await adminOnly(env, request);
  if (gate.response) return gate.response;
  const body = await readJson(request);
  const id = body && typeof body.id === 'string' ? body.id : '';
  const action = body && body.action;
  if (!['dismiss', 'remove-listing', 'suspend-seller', 'release-payment', 'refund-buyer'].includes(action)) return fail('Unknown action', 400);
  const report = await env.DB.prepare('SELECT * FROM reports WHERE id = ?').bind(id).first();
  if (!report) return fail('That report was not found', 404);
  const at = nowSeconds();
  const close = (where, args, status, label) =>
    env.DB.prepare(`UPDATE reports SET status = ?, action = ?, handled_by = ?, handled_at = ? WHERE status = 'open' AND ${where}`).bind(status, label, gate.user.id, at, ...args).run();

  const group = report.kind === 'order' ? await env.DB.prepare('SELECT * FROM order_groups WHERE id = ?').bind(report.target).first() : null;
  if (action === 'release-payment' || action === 'refund-buyer') {
    if (!group) return fail('That report is not about an order', 400);
    if (action === 'refund-buyer') {
      const done = await refundGroup(env, group, { reason: 'admin_refunded' });
      if (done.error) return fail(done.error, 409);
    } else {
      if (!['shipped', 'delivered'].includes(group.status)) return fail('Only a shipped order can be paid to the seller', 409);
      await env.DB.prepare('UPDATE order_groups SET hold = (hold & ~?) | ?, updated_at = ? WHERE id = ?').bind(HOLD_MASK, ADMIN_RELEASED, at, group.id).run();
      if (group.status === 'shipped') await markDelivered(env, group, 'admin');
      else await releasePayout(env, group.id);
    }
    await close("kind = 'order' AND target = ?", [report.target], 'actioned', action);
  } else if (action === 'dismiss') {
    if (group && ['awaiting_shipment', 'shipped', 'delivered'].includes(group.status)) {
      if (group.hold & HOLD_MASK & ~HOLD_NOT_RECEIVED) return fail('This order is held for another reason: pay the seller or refund the buyer', 409);
      await env.DB.prepare('UPDATE order_groups SET hold = hold & ~?, updated_at = ? WHERE id = ?').bind(HOLD_NOT_RECEIVED, at, group.id).run();
    }
    await close('id = ?', [id], 'dismissed', 'dismiss');
  } else if (action === 'remove-listing') {
    if (!report.listing_id) return fail('That report is not about a listing', 400);
    await env.DB.prepare("UPDATE listings SET status = 'removed', updated_at = ? WHERE id = ?").bind(at, report.listing_id).run();
    await close('listing_id = ?', [report.listing_id], 'actioned', 'remove-listing');
  } else {
    await env.DB.prepare('INSERT OR IGNORE INTO seller_blocks (user_id, reason, created_at) VALUES (?, ?, ?)').bind(report.seller_id, report.reason, at).run();
    await env.DB.prepare("UPDATE listings SET status = 'removed', updated_at = ? WHERE seller_id = ? AND status != 'removed'").bind(at, report.seller_id).run();
    await close('seller_id = ?', [report.seller_id], 'actioned', 'suspend-seller');
    // money not yet paid to them is held (a suspension also takes back an earlier "pay"), and each order is listed for a decision
    const open = (await env.DB.prepare("SELECT id FROM order_groups WHERE seller_id = ? AND status IN ('awaiting_shipment', 'shipped', 'delivered')").bind(report.seller_id).all()).results;
    for (const g of open) {
      await env.DB.prepare('UPDATE order_groups SET hold = (hold | ?) & ~?, updated_at = ? WHERE id = ?').bind(HOLD_SUSPENDED, ADMIN_RELEASED, at, g.id).run();
      await fileOrderReport(env.DB, g.id, 'seller_suspended', 'The seller was suspended before being paid for this order.');
    }
  }
  return json({ ok: true });
}
