// Labels are paid for by Binder: capped, bought from the quoted address, and voided when the sale is refunded.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ADDRESS, LISTING, createShop, fakeWorld } from './helpers/shopKit.mjs';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const rate = (amount) => ({ amount, provider: 'USPS', servicelevel: { name: 'Ground Advantage' }, object_id: 'rate_1' });

async function paid() {
  const shop = await createShop({ SHIPPO_API_KEY: 'shippo_test_x' });
  shop.world = fakeWorld();
  shop.makeSeller('bob');
  const { listing } = (await shop.call('POST', '/api/shop/listing', LISTING, 'bob')).data;
  await shop.call('POST', '/api/shop/cart/set', { listingId: listing.id, qty: 1 });
  const res = (await shop.call('POST', '/api/shop/checkout', { address: ADDRESS })).data;
  shop.world.pay(res.url.split('/').pop());
  const order = (await shop.call('POST', '/api/shop/orders/sync', { orderId: res.orderId })).data.order;
  shop.groupId = order.groups[0].id;
  shop.label = () => shop.call('POST', '/api/shop/sales/label', { groupId: shop.groupId }, 'bob');
  return shop;
}

test('the label is bought from the address the shipping was quoted from', async () => {
  const shop = await paid();
  shop.DB.sql("UPDATE sellers SET addr_line1 = '1 Faraway Road', postal = '99501', region = 'AK'");
  assert.equal((await shop.label()).status, 200);
  const shipment = shop.world.find((c) => c.path === '/shipments/').at(-1);
  assert.equal(shipment.json.address_from.zip, '97201');
});

test('a label much dearer than the shipping paid is refused, and the sale can still be posted by hand', async () => {
  const shop = await paid();   // the buyer paid 4.00 + 20% = 4.80
  shop.world = fakeWorld({ shippoRates: [rate('31.00')] });
  const res = await shop.label();
  assert.equal(res.status, 502);
  assert.match(res.data.error, /post it yourself/);
  assert.equal(shop.world.find((c) => c.path === '/transactions').length, 0);
  assert.equal(shop.DB.sql('SELECT tracking_mode FROM order_groups')[0].tracking_mode, '');
});

test('refunding a sale with a label voids the label once', async () => {
  const shop = await paid();
  await shop.label();
  assert.equal((await shop.call('POST', '/api/shop/sales/refund', { groupId: shop.groupId }, 'bob')).status, 200);
  const voids = shop.world.find((c) => c.path === '/refunds/');
  assert.equal(voids.length, 1);
  assert.match(voids[0].json.transaction, /^txn_/);
  assert.equal(shop.DB.sql('SELECT status FROM shipping_labels')[0].status, 'void_requested');
});
