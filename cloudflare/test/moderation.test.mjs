import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createShop, fakeWorld } from './helpers/shopKit.mjs';
import { verifyStripeSignature } from '../src/webhooks.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function order(shop, id, status, { buyer = 1, shipped = 1, payoutRef = '', payout = 0 } = {}) {
  shop.DB.sql("INSERT INTO orders (id, buyer_id, status, provider, payment_ref, items_cents, shipping_cents, total_cents, ship_name, ship_line1, ship_city, ship_region, ship_postal, ship_country, created_at, updated_at, expires_at) VALUES (?, ?, 'paid', 'stripe', ?, 1000, 400, 1400, 'Julie', '9 Lane', 'Austin', 'TX', '78701', 'US', 1, 1, 1)", `o_${id}`, buyer, `pi_${id}`);
  shop.DB.sql("INSERT INTO order_groups (id, order_id, seller_id, status, items_cents, shipping_cents, fee_cents, card_count, ship_mode, shipped_at, payout_ref, payout_cents, created_at, updated_at) VALUES (?, ?, 2, ?, 1000, 400, 100, 1, 'manual', ?, ?, ?, 1, 1)", id, `o_${id}`, status, shipped, payoutRef, payout);
}

test('a review survives a refund made after shipping, can be reported, and an admin can remove it', async () => {
  const shop = await createShop({ ADMIN_USERS: 'carol' });
  fakeWorld();
  shop.makeSeller('bob');
  order(shop, 'g1', 'refunded');
  order(shop, 'g2', 'delivered', { buyer: 2 });
  assert.equal((await shop.call('POST', '/api/shop/review', { groupId: 'g1', rating: 1, comment: 'rude words' })).status, 201);
  assert.equal((await shop.call('POST', '/api/shop/review', { groupId: 'g2', rating: 5 }, 'bob')).status, 409, 'no rating yourself');
  const reviews = async () => (await shop.call('GET', '/api/shop/seller/reviews?seller=bob', undefined, null)).data;
  const [review] = (await reviews()).reviews;
  assert.match(review.id, /^rvw_[0-9a-f]{20}$/);
  assert.equal((await reviews()).reviews[0].id, review.id, 'the id stays');

  assert.equal((await shop.call('POST', '/api/shop/report', { kind: 'review', target: review.id, reason: 'abuse' }, 'bob')).status, 201, 'the seller may report it');
  const list = (await shop.call('GET', '/api/admin/reports', undefined, 'carol')).data.reports;
  assert.equal(list[0].review.comment, 'rude words');
  const act = (action) => shop.call('POST', '/api/admin/reports/action', { id: list[0].id, action }, 'carol');
  assert.equal((await act('suspend-seller')).status, 400);
  assert.equal((await act('remove-review')).status, 200);
  assert.deepEqual([(await reviews()).count, (await reviews()).reviews.length], [0, 0]);
  assert.equal((await shop.call('POST', '/api/shop/review', { groupId: 'g1', rating: 1 })).status, 409, 'it cannot be posted again');
});

test('the admin queue groups reports, lists the longest waiting first and pages', async () => {
  const shop = await createShop({ ADMIN_USERS: 'carol' });
  const add = (id, reporter, target, at) => shop.DB.sql("INSERT INTO reports (id, reporter_id, kind, target, seller_id, reason, status, created_at) VALUES (?, ?, 'seller', ?, 2, 'scam', 'open', ?)", id, reporter, target, at);
  add('old', 1, 'first', 10);
  add('old2', 3, 'first', 20);
  for (let i = 0; i < 120; i++) add(`r${String(i).padStart(3, '0')}`, 1, `t${i}`, 100 + i);
  const page = async (offset) => (await shop.call('GET', `/api/admin/reports?offset=${offset}`, undefined, 'carol')).data;
  const first = await page(0);
  assert.deepEqual([first.reports.length, first.hasMore, first.reports[0].id, first.reports[0].count], [100, true, 'old', 2]);
  const second = await page(100);
  assert.deepEqual([second.reports.length, second.hasMore], [21, false]);
  await shop.call('POST', '/api/admin/reports/action', { id: 'old', action: 'dismiss' }, 'carol');
  assert.equal(shop.DB.sql("SELECT COUNT(*) AS n FROM reports WHERE target = 'first' AND status = 'open'")[0].n, 0);
});

test('a refund from the Stripe dashboard takes a paid-out transfer back, or puts the order in front of an admin', async () => {
  const shop = await createShop({ ADMIN_USERS: 'carol', STRIPE_WEBHOOK_SECRET: 'whsec_test' });
  const world = fakeWorld();
  shop.makeSeller('bob');
  order(shop, 'g1', 'paid_out', { payoutRef: 'tr_1', payout: 900 });
  order(shop, 'g2', 'paid_out', { payoutRef: 'BATCH_1', payout: 900 });
  const refunded = async (id) => {
    const body = JSON.stringify({ id: `evt_${id}`, type: 'charge.refunded', data: { object: { payment_intent: `pi_${id}`, refunded: true } } });
    const t = Math.floor(Date.now() / 1000);
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('whsec_test'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const v1 = Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${body}`))).toString('hex');
    assert.ok(await verifyStripeSignature(body, `t=${t},v1=${v1}`, 'whsec_test'));
    return shop.call('POST', '/api/stripe/webhook', body, null, { 'Stripe-Signature': `t=${t},v1=${v1}` });
  };
  assert.equal((await refunded('g1')).status, 200);
  const reversals = world.find((c) => c.path === '/v1/transfers/tr_1/reversals');
  assert.deepEqual([reversals.length, reversals[0].form.get('amount'), reversals[0].headers['Idempotency-Key']], [1, '900', 'binder-reverse-g1']);
  assert.equal((await refunded('g2')).status, 200);
  const flagged = shop.DB.sql("SELECT target, reason FROM reports WHERE kind = 'order'");
  assert.deepEqual(flagged.map((r) => [r.target, r.reason]), [['g2', 'reversal_failed']]);
  assert.equal(world.find((c) => c.path === '/v1/refunds').length, 0, 'the buyer is not refunded a second time');
});
