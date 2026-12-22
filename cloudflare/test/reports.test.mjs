import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { LISTING, createShop, fakeWorld } from './helpers/shopKit.mjs';
import { cleanReport, isAdmin } from '../src/reports.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

async function shop() {
  const s = await createShop({ ADMIN_USERS: 'carol' });
  fakeWorld();
  s.makeSeller('bob');
  s.listing = (await s.call('POST', '/api/shop/listing', LISTING, 'bob')).data.listing;
  return s;
}

test('a report is checked: what, why, and a short note', () => {
  assert.ok(cleanReport({ kind: 'listing', target: 'lst_1', reason: 'scam' }).report);
  assert.match(cleanReport({ kind: 'cart', target: 'x', reason: 'scam' }).error, /listing, a seller or a review/);
  assert.match(cleanReport({ kind: 'listing', target: '', reason: 'scam' }).error, /what you are reporting/);
  assert.match(cleanReport({ kind: 'listing', target: 'x', reason: 'because' }).error, /reason/);
  assert.equal(cleanReport({ kind: 'seller', target: 'bob', reason: 'other', note: 'x'.repeat(900) }).report.note.length, 500);
});

test('admins are the whole usernames in ADMIN_USERS', () => {
  assert.equal(isAdmin({ ADMIN_USERS: 'Carol, dave' }, { username: 'carol' }), true);
  assert.equal(isAdmin({ ADMIN_USERS: 'carol' }, { username: 'car' }), false);
  assert.equal(isAdmin({}, { username: 'carol' }), false);
});

test('reporting a listing or a seller: signed in, not yourself, once while open, and a daily limit', async () => {
  const s = await shop();
  const body = { kind: 'listing', target: s.listing.id, reason: 'counterfeit', note: 'looks fake' };
  assert.equal((await s.call('POST', '/api/shop/report', body, null)).status, 401);
  assert.equal((await s.call('POST', '/api/shop/report', body, 'bob')).status, 400, 'not your own');
  assert.equal((await s.call('POST', '/api/shop/report', { ...body, target: 'lst_nope' }, 'julie')).status, 404);
  const first = await s.call('POST', '/api/shop/report', body, 'julie');
  assert.equal(first.status, 201);
  const again = await s.call('POST', '/api/shop/report', body, 'julie');
  assert.deepEqual([again.status, again.data.already], [200, true]);
  assert.equal(s.DB.sql('SELECT COUNT(*) AS n FROM reports')[0].n, 1);
  assert.equal((await s.call('POST', '/api/shop/report', { kind: 'seller', target: 'Bob', reason: 'abuse' }, 'julie')).status, 201);
  assert.equal((await s.call('POST', '/api/shop/report', { kind: 'seller', target: 'julie', reason: 'abuse' }, 'carol')).status, 404, 'julie is no seller');

  for (let i = 0; i < 10; i++) s.DB.sql("INSERT INTO reports (id, reporter_id, kind, target, seller_id, reason, status, created_at) VALUES (?, 3, 'listing', ?, 2, 'other', 'dismissed', ?)", `r${i}`, `t${i}`, Math.floor(Date.now() / 1000));
  const limited = await s.call('POST', '/api/shop/report', body, 'carol');
  assert.equal(limited.status, 429);
});

test('only an admin sees the reports, and can dismiss one, take a listing down, or suspend a seller', async () => {
  const s = await shop();
  await s.call('POST', '/api/shop/report', { kind: 'listing', target: s.listing.id, reason: 'scam' }, 'julie');
  assert.equal((await s.call('GET', '/api/admin/reports', undefined, 'julie')).status, 403);
  assert.equal((await s.call('GET', '/api/admin/reports', undefined, null)).status, 401);
  assert.equal((await s.call('GET', '/api/auth/me', undefined, 'carol')).data.admin, true);
  assert.equal((await s.call('GET', '/api/auth/me', undefined, 'julie')).data.admin, undefined);

  const list = (await s.call('GET', '/api/admin/reports', undefined, 'carol')).data.reports;
  assert.equal(list.length, 1);
  assert.deepEqual([list[0].reporter, list[0].seller, list[0].listing.name], ['julie', 'bob', 'Lightning Bolt']);
  const act = (id, action, who = 'carol') => s.call('POST', '/api/admin/reports/action', { id, action }, who);
  assert.equal((await act(list[0].id, 'dismiss', 'julie')).status, 403);
  assert.equal((await act(list[0].id, 'explode')).status, 400);

  assert.equal((await act(list[0].id, 'remove-listing')).status, 200);
  assert.equal(s.DB.sql('SELECT status FROM listings WHERE id = ?', s.listing.id)[0].status, 'removed');
  assert.equal((await s.call('GET', '/api/admin/reports', undefined, 'carol')).data.reports.length, 0, 'handled');
  assert.equal((await s.call('GET', '/api/admin/reports?status=all', undefined, 'carol')).data.reports[0].action, 'remove-listing');

  const again = (await s.call('POST', '/api/shop/listing', LISTING, 'bob')).data.listing;
  await s.call('POST', '/api/shop/report', { kind: 'seller', target: 'bob', reason: 'scam' }, 'julie');
  const open = (await s.call('GET', '/api/admin/reports', undefined, 'carol')).data.reports;
  assert.equal((await act(open[0].id, 'suspend-seller')).status, 200);
  assert.equal(s.DB.sql('SELECT status FROM listings WHERE id = ?', again.id)[0].status, 'removed');
  const blocked = await s.call('POST', '/api/shop/listing', LISTING, 'bob');
  assert.equal(blocked.status, 403);
  assert.match(blocked.data.error, /suspended/);
});
