// What a script can repeat is limited: making accounts by address, and the calls that reach Stripe and Shippo by account.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { LIMITS, takeHit } from '../src/rateLimit.js';
import { createShop, fakeWorld } from './helpers/shopKit.mjs';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

test('one address can only make so many accounts an hour', async () => {
  const shop = await createShop();
  const register = (n, ip) => shop.call('POST', '/api/auth/register', { username: `user${n}`, email: `user${n}@example.com`, password: 'long enough' }, null, { 'CF-Connecting-IP': ip });
  for (let i = 0; i < LIMITS.register.max; i++) assert.equal((await register(i, '203.0.113.5')).status, 201);
  assert.equal((await register(98, '203.0.113.5')).status, 429);
  assert.equal((await register(99, '203.0.113.6')).status, 201);
});

test('quotes, checkouts and seller routes are limited per account', async () => {
  const shop = await createShop();
  fakeWorld();
  for (const [action, path, who] of [
    ['checkout:quote', '/api/shop/checkout/quote', 'julie'],
    ['checkout:create', '/api/shop/checkout', 'julie'],
    ['order:sync', '/api/shop/orders/sync', 'julie'],
    ['seller:save', '/api/seller', 'bob'],
    ['seller:stripe', '/api/seller/stripe', 'bob'],
    ['seller:delete', '/api/seller/delete', 'bob'],
  ]) {
    for (let i = 0; i < LIMITS[action].max; i++) await takeHit(shop.DB, who === 'julie' ? 1 : 2, action);
    assert.equal((await shop.call('POST', path, {}, who)).status, 429, action);
  }
});

test('requests sent together cannot pass the limit', async () => {
  const shop = await createShop();
  const waits = await Promise.all(Array.from({ length: LIMITS['seller:delete'].max + 5 }, () => takeHit(shop.DB, 1, 'seller:delete')));
  assert.equal(waits.filter((w) => w === 0).length, LIMITS['seller:delete'].max);
});
