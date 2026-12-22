// Money that was taken must end up as an order or go back: slow payments, provider outages and refunds that fail.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { runMaintenance } from '../src/orders.js';
import { ADDRESS, LISTING, createShop, fakeWorld } from './helpers/shopKit.mjs';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const SECRET = 'whsec_test';

async function checkout(worldOptions) {
  const shop = await createShop({ STRIPE_WEBHOOK_SECRET: SECRET });
  shop.world = fakeWorld(worldOptions);
  shop.makeSeller('bob');
  const { listing } = (await shop.call('POST', '/api/shop/listing', LISTING, 'bob')).data;
  await shop.call('POST', '/api/shop/cart/set', { listingId: listing.id, qty: 2 });
  const res = (await shop.call('POST', '/api/shop/checkout', { address: ADDRESS })).data;
  shop.orderId = res.orderId;
  shop.sessionId = res.url.split('/').pop();
  shop.session = () => shop.world.state.sessions.get(shop.sessionId);
  shop.order = () => shop.DB.sql('SELECT * FROM orders')[0];
  shop.expire = () => shop.DB.sql('UPDATE orders SET expires_at = 1');
  shop.webhook = async (id, type = 'checkout.session.completed') => {
    const body = JSON.stringify({ id, type, data: { object: { metadata: { order_id: shop.orderId } } } });
    const t = Math.floor(Date.now() / 1000);
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const v1 = Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${body}`))).toString('hex');
    return shop.call('POST', '/api/stripe/webhook', body, null, { 'Stripe-Signature': `t=${t},v1=${v1}` });
  };
  return shop;
}

/** Stripe answers nothing until the returned function is called. */
function stripeDown() {
  const inner = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('connection refused'); };
  return () => { globalThis.fetch = inner; };
}

test('checkout offers no delayed payment methods', async () => {
  const shop = await checkout();
  assert.equal(shop.session().form.get('payment_method_types[0]'), 'card');
});

test('a payment still being processed is not cancelled, and is taken when it arrives', async () => {
  const shop = await checkout();
  shop.world.pay(shop.sessionId);
  shop.session().delayed = 'processing';
  shop.expire();
  await runMaintenance(shop.env);
  await shop.call('POST', '/api/shop/orders/abandon', { orderId: shop.orderId });
  assert.equal(shop.order().status, 'pending');
  delete shop.session().delayed;
  assert.equal((await shop.webhook('evt_1', 'checkout.session.async_payment_succeeded')).status, 200);
  assert.equal(shop.order().status, 'paid');
});

test('a processing payment that fails cancels the order', async () => {
  const shop = await checkout();
  shop.world.pay(shop.sessionId);
  shop.session().delayed = 'requires_payment_method';
  await shop.webhook('evt_1', 'checkout.session.async_payment_failed');
  assert.deepEqual([shop.order().status, shop.order().flag], ['cancelled', 'payment_failed']);
});

test('nothing is cancelled while Stripe cannot be asked, and the webhook asks to be sent again', async () => {
  const shop = await checkout();
  shop.world.pay(shop.sessionId);
  shop.expire();
  const back = stripeDown();
  await runMaintenance(shop.env);
  assert.equal(shop.order().status, 'pending');
  assert.equal((await shop.webhook('evt_1')).status, 503);
  back();
  assert.equal((await shop.webhook('evt_1')).status, 200);
  assert.equal(shop.order().status, 'paid');
});

test('money arriving for a cancelled order goes back', async () => {
  const shop = await checkout();
  shop.DB.sql("UPDATE orders SET status = 'cancelled'");
  shop.world.pay(shop.sessionId);
  await shop.webhook('evt_1');
  assert.equal(shop.world.state.refunds.length, 1);
  assert.equal(shop.order().flag, 'late_payment_refunded');
  await shop.webhook('evt_2');
  assert.equal(shop.world.state.refunds.length, 1);
});

test('a refund that fails is remembered and repeated by the sweep', async () => {
  const shop = await checkout({ failRefund: true });
  shop.DB.sql('UPDATE listings SET quantity = 1');   // sold to someone else meanwhile
  shop.world.pay(shop.sessionId);
  await shop.webhook('evt_1');
  assert.equal(shop.order().flag, 'refund_due_sold_out');
  const working = fakeWorld();
  await runMaintenance(shop.env);
  assert.equal(working.state.refunds.length, 1);
  assert.equal(shop.order().flag, 'sold_out_refunded');
  await runMaintenance(shop.env);
  assert.equal(working.state.refunds.length, 1);
});

test('a PayPal capture whose answer was lost is found by the sweep', async () => {
  const shop = await createShop({ PAYPAL_CLIENT_ID: 'id', PAYPAL_CLIENT_SECRET: 'secret' });
  const world = fakeWorld();
  shop.makeSeller('carol');
  const listing = (await shop.call('POST', '/api/shop/listing', LISTING, 'carol')).data.listing;
  await shop.call('POST', '/api/shop/cart/set', { listingId: listing.id, qty: 1 });
  const res = (await shop.call('POST', '/api/shop/checkout', { address: ADDRESS, provider: 'paypal' })).data;
  const [ref, paypalOrder] = [...world.state.paypalOrders][0];
  assert.ok(res.url.includes(ref));
  Object.assign(paypalOrder, { approved: true, capture: 'COMPLETED' });
  shop.DB.sql('UPDATE orders SET expires_at = 1');
  await runMaintenance(shop.env);
  assert.equal(shop.DB.sql('SELECT status FROM orders')[0].status, 'paid');
});
