// What stops a seller being paid: a tracking number that does not check out, a buyer who says nothing arrived, a suspension,
// and the wait for new sellers.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ADDRESS, LISTING, createShop, fakeWorld } from './helpers/shopKit.mjs';
import { runMaintenance } from '../src/orders.js';
import { checkTrack } from '../src/shipping.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const NUMBER = '9400111899224567';
const SHIPPO = { SHIPPO_API_KEY: 'k', SHIPPO_WEBHOOK_TOKEN: 't', ADMIN_USERS: 'carol' };

/** julie has paid bob for one card. */
async function paid(env = {}) {
  const shop = await createShop(env);
  shop.world = fakeWorld();
  shop.makeSeller('bob');
  const listing = (await shop.call('POST', '/api/shop/listing', LISTING, 'bob')).data.listing;
  await shop.call('POST', '/api/shop/cart/set', { listingId: listing.id, qty: 1 });
  const res = (await shop.call('POST', '/api/shop/checkout', { address: ADDRESS })).data;
  shop.world.pay(res.url.split('/').pop());
  shop.group = (await shop.call('POST', '/api/shop/orders/sync', { orderId: res.orderId })).data.order.groups[0];
  shop.paidAt = shop.DB.sql('SELECT paid_at FROM orders')[0].paid_at;
  shop.row = () => shop.DB.sql('SELECT * FROM order_groups')[0];
  shop.ship = (carrier = 'USPS') => shop.call('POST', '/api/shop/sales/ship', { groupId: shop.group.id, carrier, trackingNumber: NUMBER }, 'bob');
  shop.act = (path, who = 'julie') => shop.call('POST', path, { groupId: shop.group.id }, who);
  shop.hook = (status) => shop.call('POST', '/api/shippo/webhook?token=t', { event: 'track_updated', data: { tracking_number: NUMBER, tracking_status: { status } } }, null);
  shop.sweep = () => runMaintenance(shop.env);
  shop.reports = async () => (await shop.call('GET', '/api/admin/reports', undefined, 'carol')).data.reports;
  shop.admin = async (action) => shop.call('POST', '/api/admin/reports/action', { id: (await shop.reports())[0].id, action }, 'carol');
  return shop;
}

/** What Shippo knows: delivered to `zip`, first scanned `scannedAt` (Unix seconds). */
const record = (zip, scannedAt, status = 'DELIVERED') => ({
  address_to: { zip },
  tracking_status: { status, status_date: new Date((scannedAt + 3600) * 1000).toISOString() },
  tracking_history: [{ status: 'PRE_TRANSIT', status_date: new Date(1000).toISOString() }, { status: 'TRANSIT', status_date: new Date(scannedAt * 1000).toISOString() }],
});

test('a tracking record must go to the buyer and be scanned after the payment', () => {
  const order = { postal: '78701-1234', country: 'US', paidAt: 1_000_000 };
  assert.equal(checkTrack(record('78701', 1_000_100), order), 'ok');
  assert.equal(checkTrack(record('10001', 1_000_100), order), 'wrong_destination');
  assert.equal(checkTrack(record('78701', 999_000), order), 'too_old');
  assert.equal(checkTrack({ tracking_status: { status: 'DELIVERED', status_date: '2030-01-01T00:00:00Z' } }, order), 'unverified', 'no destination');
  assert.equal(checkTrack({ address_to: { zip: '78701' }, tracking_status: { status: 'PRE_TRANSIT' } }, order), 'unverified', 'never scanned');
  assert.equal(checkTrack(null, order), 'unverified');
});

for (const [what, zip, offset, reason] of [['for another address', '10001', 100, 'tracking_wrong_destination'], ['from before the order', '78701', -86400, 'tracking_too_old']]) {
  test(`a delivered parcel ${what} does not pay the seller`, async () => {
    const shop = await paid(SHIPPO);
    await shop.ship();
    shop.world.state.tracks.set(NUMBER, record(zip, shop.paidAt + offset));
    await shop.hook('DELIVERED');
    assert.equal(shop.row().status, 'shipped');
    await shop.sweep();
    shop.DB.sql('UPDATE order_groups SET release_at = 1');
    await shop.sweep();
    assert.equal(shop.world.state.transfers.length, 0);
    assert.equal((await shop.reports())[0].reason, reason);
  });
}

test('a tracking number that checks out pays, after the new-seller wait', async () => {
  const shop = await paid(SHIPPO);
  await shop.ship();
  shop.world.state.tracks.set(NUMBER, record('78701', shop.paidAt + 100));
  await shop.hook('DELIVERED');
  assert.equal(shop.row().status, 'delivered');
  await shop.sweep();
  assert.equal(shop.world.state.transfers.length, 0);
  shop.DB.sql('UPDATE order_groups SET delivered_at = 1');
  await shop.sweep();
  assert.equal(shop.row().status, 'paid_out');
});

test('a seller who has been paid by three different buyers does not wait', async () => {
  const shop = await paid();
  for (let i = 0; i < 3; i++) {
    shop.DB.sql("INSERT INTO orders (id, buyer_id, status, provider, items_cents, shipping_cents, total_cents, ship_name, ship_line1, ship_city, ship_region, ship_postal, ship_country, created_at, updated_at, expires_at) VALUES (?, ?, 'paid', 'stripe', 1, 0, 1, 'x', 'x', 'x', 'TX', '78701', 'US', 1, 1, 1)", `old${i}`, 100 + i);
    shop.DB.sql("INSERT INTO order_groups (id, order_id, seller_id, status, items_cents, shipping_cents, fee_cents, card_count, ship_mode, created_at, updated_at) VALUES (?, ?, 2, 'paid_out', 1, 0, 0, 1, 'flat', 1, 1)", `oldg${i}`, `old${i}`);
  }
  await shop.ship();
  shop.DB.sql("UPDATE order_groups SET release_at = 1 WHERE status = 'shipped'");
  await shop.sweep();
  assert.equal(shop.world.state.transfers.length, 1);
});

test('an invented number (or a carrier that cannot be checked) is held for review instead of paying after 14 days', async () => {
  for (const carrier of ['USPS', 'Pigeon Post']) {
    const shop = await paid(SHIPPO);
    await shop.ship(carrier);
    shop.DB.sql('UPDATE order_groups SET release_at = 1');
    assert.equal((await shop.sweep()).autoReleased, 0);
    assert.equal(shop.row().status, 'shipped');
    assert.equal((await shop.reports())[0].reason, 'tracking_unverified');
    // the buyer's word still pays
    assert.equal((await shop.act('/api/shop/orders/received')).status, 200);
    assert.equal(shop.row().status, 'paid_out');
    assert.equal((await shop.reports()).length, 0);
  }
});

test('when the carrier cannot be asked, nothing is decided yet', async () => {
  const shop = await paid(SHIPPO);
  await shop.ship();
  shop.world = fakeWorld({ shippoDown: true });
  shop.DB.sql('UPDATE order_groups SET release_at = 1');
  await shop.sweep();
  assert.equal(shop.row().hold, 0);
  assert.equal(shop.row().status, 'shipped');
  assert.ok(shop.row().release_at > 1, 'looked at again later');
});

test('"I did not get it" holds the payout until the buyer or an admin says otherwise', async () => {
  const shop = await paid({ ADMIN_USERS: 'carol' });
  assert.equal((await shop.act('/api/shop/orders/dispute')).status, 409, 'not shipped yet');
  await shop.ship();
  assert.equal((await shop.act('/api/shop/orders/dispute', 'carol')).status, 404);
  assert.equal((await shop.act('/api/shop/orders/dispute')).status, 200);
  const seen = (await shop.call('GET', '/api/shop/orders')).data.orders[0].groups[0];
  assert.deepEqual([seen.hold, seen.disputed, seen.canDispute, seen.canConfirm], [true, true, false, true]);
  shop.DB.sql('UPDATE order_groups SET release_at = 1');
  await shop.sweep();
  assert.equal(shop.world.state.transfers.length, 0);
  const [report] = await shop.reports();
  assert.deepEqual([report.kind, report.reason, report.order.groupId], ['order', 'not_received', shop.group.id]);
  assert.equal((await shop.admin('release-payment')).status, 200);
  assert.equal(shop.row().status, 'paid_out');
  assert.equal((await shop.reports()).length, 0);
});

test('an admin can refund a "not received", or dismiss it and let the order carry on', async () => {
  const refunded = await paid({ ADMIN_USERS: 'carol' });
  await refunded.ship();
  await refunded.act('/api/shop/orders/dispute');
  assert.equal((await refunded.admin('refund-buyer')).status, 200);
  assert.equal(refunded.row().status, 'refunded');

  const dismissed = await paid({ ADMIN_USERS: 'carol' });
  await dismissed.ship();
  await dismissed.act('/api/shop/orders/dispute');
  assert.equal((await dismissed.admin('dismiss')).status, 200);
  assert.deepEqual([dismissed.row().status, dismissed.row().hold], ['shipped', 0]);
});

test('suspending a seller holds what they have not been paid', async () => {
  const shop = await paid({ ADMIN_USERS: 'carol' });
  await shop.ship();
  await shop.call('POST', '/api/shop/report', { kind: 'seller', target: 'bob', reason: 'scam' });
  assert.equal((await shop.admin('suspend-seller')).status, 200);
  await shop.act('/api/shop/orders/received');
  shop.DB.sql('UPDATE order_groups SET delivered_at = 1, release_at = 1');
  await shop.sweep();
  assert.equal(shop.world.state.transfers.length, 0);
  assert.equal((await shop.reports())[0].reason, 'seller_suspended');
  assert.equal((await shop.admin('release-payment')).status, 200);
  assert.equal(shop.row().status, 'paid_out');
});

test('a suspension is checked again at payment time', async () => {
  const shop = await paid();
  await shop.ship();
  shop.DB.sql("INSERT INTO seller_blocks (user_id, reason, created_at) VALUES (2, 'scam', 1)");
  await shop.act('/api/shop/orders/received');
  assert.equal(shop.row().status, 'delivered');
  assert.equal(shop.world.state.transfers.length, 0);
});
