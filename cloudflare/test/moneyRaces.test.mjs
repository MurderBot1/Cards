// Refunds and payouts for one order group must exclude each other: whoever claims the group first moves the money.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { releasePayout, runMaintenance } from '../src/orders.js';
import { ADDRESS, LISTING, createShop, fakeWorld } from './helpers/shopKit.mjs';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

/** julie has paid for 2 of bob's 4 cards; with `ship` the parcel is on its way. */
async function paid({ ship = false, env = {} } = {}) {
  const shop = await createShop(env);
  shop.world = fakeWorld();
  shop.makeSeller('bob');
  const { listing } = (await shop.call('POST', '/api/shop/listing', LISTING, 'bob')).data;
  await shop.call('POST', '/api/shop/cart/set', { listingId: listing.id, qty: 2 });
  const res = (await shop.call('POST', '/api/shop/checkout', { address: ADDRESS })).data;
  shop.world.pay(res.url.split('/').pop());
  const order = (await shop.call('POST', '/api/shop/orders/sync', { orderId: res.orderId })).data.order;
  shop.groupId = order.groups[0].id;
  if (ship) await shop.call('POST', '/api/shop/sales/ship', { groupId: shop.groupId, carrier: 'USPS', trackingNumber: '9400111899224567' }, 'bob');
  shop.group = () => shop.DB.sql('SELECT * FROM order_groups')[0];
  shop.stock = () => shop.DB.sql('SELECT quantity FROM listings')[0].quantity;
  shop.received = () => shop.call('POST', '/api/shop/orders/received', { groupId: shop.groupId });
  shop.refund = () => shop.call('POST', '/api/shop/sales/refund', { groupId: shop.groupId }, 'bob');
  shop.cancel = () => shop.call('POST', '/api/shop/orders/cancel', { groupId: shop.groupId });
  return shop;
}

const reversals = (world) => world.find((c) => c.path.endsWith('/reversals'));

/** Makes the first matching Stripe call happen but lose its answer. */
function loseAnswer(path) {
  const inner = globalThis.fetch;
  let lost = false;
  globalThis.fetch = async (url, init) => {
    const res = await inner(url, init);
    if (!lost && new URL(url).pathname.endsWith(path)) { lost = true; throw new Error('connection reset'); }
    return res;
  };
}

/** The buyer can't keep the money and the seller too: a transfer that stays must not come with a refund. */
function assertOneWay(world) {
  const kept = world.state.transfers.length - reversals(world).length;
  assert.ok(!(kept > 0 && world.state.refunds.length > 0), `${world.state.transfers.length} transfer, ${world.state.refunds.length} refund, ${reversals(world).length} reversal`);
}

/** Runs `second` while `first` is waiting on its Stripe call to `path`: the window a concurrent request can land in. */
async function during(path, first, second) {
  const inner = globalThis.fetch;
  let reached;
  let release;
  const atStripe = new Promise((r) => { reached = r; });
  const gate = new Promise((r) => { release = r; });
  let held = false;
  globalThis.fetch = async (url, init) => {
    if (!held && new URL(url).pathname.endsWith(path)) { held = true; reached(); await gate; }
    return inner(url, init);
  };
  const one = first();
  await atStripe;
  const two = await second();
  release();
  return [await one, two];
}

test("a seller refund while 'received' is paying out is turned away", async () => {
  const shop = await paid({ ship: true });
  const [received, refund] = await during('/v1/transfers', shop.received, shop.refund);
  assertOneWay(shop.world);
  assert.deepEqual([received.status, refund.status], [200, 409]);
  assert.equal(shop.group().status, 'paid_out');
  assert.equal((await shop.refund()).status, 200, 'afterwards it is an ordinary refund of a paid-out sale');
  assert.equal(reversals(shop.world).length, 1);
  assertOneWay(shop.world);
});

test("'received' while a seller refund is in flight pays nobody", async () => {
  const shop = await paid({ ship: true });
  const [refund, received] = await during('/v1/refunds', shop.refund, shop.received);
  assertOneWay(shop.world);
  assert.deepEqual([refund.status, received.status], [200, 409]);
  assert.equal(shop.world.state.transfers.length, 0);
  assert.equal(shop.group().status, 'refunded');
});

test("'received' and a refund fired together never both refund the buyer and pay the seller", async () => {
  for (const received of [true, false]) {
    const shop = await paid({ ship: true });
    await Promise.all(received ? [shop.received(), shop.refund()] : [shop.refund(), shop.received()]);
    assertOneWay(shop.world);
  }
});

test('a payout sweep while a refund is in flight pays nobody', async () => {
  const shop = await paid({ ship: true });
  shop.DB.sql("UPDATE order_groups SET status = 'delivered', delivered_at = 1");
  await during('/v1/refunds', shop.refund, () => releasePayout(shop.env, shop.groupId));
  assertOneWay(shop.world);
  assert.equal(shop.world.state.transfers.length, 0);
});

test('cancel and refund together restock the cards once and refund once', async () => {
  const shop = await paid();
  assert.equal(shop.stock(), 2);
  const [first, second] = await during('/v1/refunds', shop.cancel, shop.refund);
  assert.deepEqual([first.status, second.status], [200, 409]);
  assert.equal(shop.stock(), 4);
  assert.equal(shop.world.state.refunds.length, 1);
});

test('a refund Stripe turns down gives the claim back, so it can be tried again', async () => {
  const shop = await paid();
  shop.world = fakeWorld({ failRefund: true });
  assert.equal((await shop.cancel()).status, 502);
  assert.equal(shop.group().status, 'awaiting_shipment');
  shop.world = fakeWorld();
  assert.equal((await shop.cancel()).status, 200);
});

test('a payout whose answer is lost blocks refunds until the sweep has settled it', async () => {
  const shop = await paid({ ship: true });
  loseAnswer('/v1/transfers');
  await shop.received();
  assert.equal(shop.group().status, 'paying');
  assert.equal((await shop.refund()).status, 409);
  assert.equal(shop.world.state.refunds.length, 0);
  assert.equal((await shop.call('GET', '/api/shop/sales', undefined, 'bob')).data.sales[0].status, 'delivered');
  assert.equal((await shop.call('POST', '/api/seller/delete', { password: 'password123' }, 'bob')).status, 409);
  await runMaintenance(shop.env);
  assert.equal(shop.group().status, 'paying', 'too fresh: the first request may still be running');
  shop.DB.sql('UPDATE order_groups SET updated_at = updated_at - 3600');
  await runMaintenance(shop.env);
  assert.equal(shop.group().status, 'paid_out');
  const keys = shop.world.find((c) => c.path === '/v1/transfers').map((c) => c.headers['Idempotency-Key']);
  assert.deepEqual(keys, [`binder-payout-${shop.groupId}`, `binder-payout-${shop.groupId}`], 'the same key, so Stripe pays once');
});

test('a refund whose answer is lost is finished by the sweep, restocking once, and is never paid out', async () => {
  const shop = await paid();
  loseAnswer('/v1/refunds');
  assert.equal((await shop.cancel()).status, 502);
  assert.equal(shop.group().status, 'refunding');
  assert.equal(shop.stock(), 2);
  assert.equal((await shop.call('POST', '/api/shop/sales/ship', { groupId: shop.groupId, carrier: 'USPS', trackingNumber: '9400111899224567' }, 'bob')).status, 409);
  shop.DB.sql('UPDATE order_groups SET updated_at = updated_at - 3600');
  await runMaintenance(shop.env);
  await runMaintenance(shop.env);
  assert.equal(shop.group().status, 'refunded');
  assert.equal(shop.stock(), 4);
  assert.equal(shop.world.state.transfers.length, 0);
});

test("Stripe's charge.refunded arriving while our refund is in flight is sent again, and nothing is restocked twice", async () => {
  const shop = await paid({ env: { STRIPE_WEBHOOK_SECRET: 'whsec_test' } });
  const pi = shop.DB.sql('SELECT payment_ref FROM orders')[0].payment_ref;
  const body = JSON.stringify({ id: 'evt_r', type: 'charge.refunded', data: { object: { payment_intent: pi, refunded: true } } });
  const at = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('whsec_test'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${at}.${body}`))).toString('hex');
  const send = () => shop.call('POST', '/api/stripe/webhook', body, null, { 'Stripe-Signature': `t=${at},v1=${sig}` });
  shop.DB.sql("UPDATE order_groups SET status = 'refunding'");
  assert.equal((await send()).status, 409);
  assert.equal(shop.stock(), 2);
  shop.DB.sql("UPDATE order_groups SET status = 'awaiting_shipment'");
  assert.equal((await send()).status, 200);
  assert.equal(shop.stock(), 4);
});
