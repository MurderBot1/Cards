import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { LISTING, createShop, fakeWorld } from './helpers/shopKit.mjs';
import { LIMITS, takeHit } from '../src/rateLimit.js';
import { MAX_ACTIVE_LISTINGS } from '../src/shopInput.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

test('an action is allowed up to its limit in the window, then told how long to wait; the window rolls', async () => {
  const shop = await createShop();
  const { max, window } = LIMITS['cart:set'];
  const t0 = 1_000_000;
  for (let i = 0; i < max; i++) assert.equal(await takeHit(shop.DB, 1, 'cart:set', t0 + i), 0);
  const wait = await takeHit(shop.DB, 1, 'cart:set', t0 + max);
  assert.equal(wait, t0 + window - (t0 + max), 'until the oldest hit leaves the window');
  assert.equal(await takeHit(shop.DB, 2, 'cart:set', t0 + max), 0, 'someone else is not held up');
  assert.equal(await takeHit(shop.DB, 1, 'listing:create', t0 + max), 0, 'nor another action');
  assert.equal(await takeHit(shop.DB, 1, 'cart:set', t0 + window + 1), 0, 'the oldest hit has expired');
  assert.equal(await takeHit(shop.DB, 1, 'something-else', t0), 0, 'actions without a limit are free');
});

test('creating listings is rate limited with a 429 and Retry-After, and the active cap is 1000', async () => {
  assert.equal(MAX_ACTIVE_LISTINGS, 1000);
  const shop = await createShop();
  fakeWorld();
  shop.makeSeller('bob');
  const now = Math.floor(Date.now() / 1000);
  for (let i = 0; i < LIMITS['listing:create'].max; i++) shop.DB.sql("INSERT INTO rate_hits (user_id, action, at) VALUES (2, 'listing:create', ?)", now - 10);
  const refused = await shop.call('POST', '/api/shop/listing', LISTING, 'bob');
  assert.equal(refused.status, 429);
  assert.ok(Number(refused.headers.get('Retry-After')) > 0);
  assert.match(refused.data.error, /Try again in/);
  assert.equal(shop.DB.sql('SELECT COUNT(*) AS n FROM listings')[0].n, 0, 'nothing was made');
  shop.DB.sql('DELETE FROM rate_hits');

  // 1000 active listings: the next is refused, whatever the rate
  for (let i = 0; i < MAX_ACTIVE_LISTINGS; i++) {
    shop.DB.sql("INSERT INTO listings (id, seller_id, game, card_id, name, name_lower, condition, price_cents, quantity, created_at, updated_at) VALUES (?, 2, 'mtg', 'c', 'Bolt', 'bolt', 'Near Mint', 100, 1, 1, 1)", `l${i}`);
  }
  const full = await shop.call('POST', '/api/shop/listing', LISTING, 'bob');
  assert.equal(full.status, 409);
});

test('changing the cart is rate limited too', async () => {
  const shop = await createShop();
  fakeWorld();
  const now = Math.floor(Date.now() / 1000);
  for (let i = 0; i < LIMITS['cart:set'].max; i++) shop.DB.sql("INSERT INTO rate_hits (user_id, action, at) VALUES (1, 'cart:set', ?)", now - 5);
  assert.equal((await shop.call('POST', '/api/shop/cart/set', { listingId: 'x', qty: 1 }, 'julie')).status, 429);
});
