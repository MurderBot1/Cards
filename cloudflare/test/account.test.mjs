import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { cleanListing } from '../src/shopInput.js';
import { ADDRESS, LISTING, PASSWORD, createShop, fakeWorld } from './helpers/shopKit.mjs';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const SELLER = { legalName: 'Bob Seller', phone: '5557770000', address: { line1: '1 bob Road', city: 'Portland', region: 'OR', postal: '97201', country: 'US' } };

test('signing up never says whether it was the name, the email or a reserved name that was taken', async () => {
  const shop = await createShop({ ADMIN_USERS: 'Test-Account', SELF_PURCHASE_USERS: 'Test-Buyer' });
  const signUp = (username, email) => shop.call('POST', '/api/auth/register', { username, email, password: PASSWORD }, null);
  const answers = [await signUp('julie', 'new@example.com'), await signUp('newname', 'julie@example.com'), await signUp('test-account', 'a@example.com'), await signUp('TEST-BUYER', 'b@example.com')];
  for (const a of answers) assert.deepEqual([a.status, a.data], [409, answers[0].data]);
  assert.equal((await signUp('newname', 'new@example.com')).status, 201);
});

test('admin and self-purchase rights: by the existing username or by user id', async () => {
  const shop = await createShop({ ADMIN_USERS: 'Carol', SELF_PURCHASE_USER_IDS: '2' });
  fakeWorld();
  assert.equal((await shop.call('GET', '/api/auth/me', undefined, 'carol')).data.admin, true, 'an account that already exists keeps its right');
  assert.equal((await shop.call('GET', '/api/auth/me', undefined, 'julie')).data.admin, undefined);
  shop.makeSeller('bob');
  const listing = (await shop.call('POST', '/api/shop/listing', LISTING, 'bob')).data.listing;
  assert.equal((await shop.call('POST', '/api/shop/cart/set', { listingId: listing.id, qty: 1 }, 'bob')).status, 200);
});

test('changing the password needs the old one and ends every other session; sign out everywhere ends them all', async () => {
  const shop = await createShop();
  const change = (password, newPassword) => shop.call('POST', '/api/auth/password', { password, newPassword });
  assert.equal((await change('wrong-password', 'another-password')).status, 403);
  assert.equal((await change(PASSWORD, 'short')).status, 400);
  const done = await change(PASSWORD, 'another-password');
  assert.equal(done.status, 200);
  assert.equal((await shop.call('GET', '/api/auth/me')).status, 401, 'the old token is dead');
  const bearer = { Authorization: `Bearer ${done.data.token}` };
  assert.equal((await shop.call('GET', '/api/auth/me', undefined, null, bearer)).status, 200);
  assert.equal((await shop.call('POST', '/api/auth/logout-all', {}, null, bearer)).status, 200);
  assert.equal((await shop.call('GET', '/api/auth/me', undefined, null, bearer)).status, 401);
  assert.equal((await shop.call('POST', '/api/auth/login', { username: 'julie', password: 'another-password' }, null)).status, 200);
});

test('password guesses on a confirmation run into the sign-in limit', async () => {
  const shop = await createShop();
  const guess = () => shop.call('POST', '/api/auth/delete', { password: 'guess-guess' });
  for (let i = 0; i < 8; i++) assert.equal((await guess()).status, 403);
  assert.equal((await guess()).status, 429);
});

test('a stolen token cannot move payouts, open Stripe\'s pages or remove the seller profile without the password', async () => {
  const shop = await createShop();
  fakeWorld();
  shop.makeSeller('bob');
  const save = (extra) => shop.call('POST', '/api/seller', { ...SELLER, ...extra }, 'bob');
  assert.equal((await save({ payout: { kind: 'stripe' } })).status, 200, 'details alone need no password');
  const moved = await save({ payout: { kind: 'paypal', ref: 'thief@example.com' } });
  assert.deepEqual([moved.status, moved.data.needsPassword], [403, true]);
  assert.equal((await shop.call('POST', '/api/seller/stripe', {}, 'bob')).status, 403);
  assert.equal((await shop.call('POST', '/api/seller/delete', {}, 'bob')).status, 403);
  assert.equal(shop.DB.sql('SELECT payout_kind FROM sellers WHERE user_id = 2')[0].payout_kind, 'stripe');
  assert.equal((await save({ payout: { kind: 'paypal', ref: 'bob@example.com' }, password: PASSWORD })).status, 200);
});

test('deleting the account removes what is personal and keeps the other side\'s history', async () => {
  const shop = await createShop();
  const world = fakeWorld();
  shop.makeSeller('bob');
  const listing = (await shop.call('POST', '/api/shop/listing', LISTING, 'bob')).data.listing;
  await shop.call('POST', '/api/shop/cart/set', { listingId: listing.id, qty: 1 });
  const res = (await shop.call('POST', '/api/shop/checkout', { address: ADDRESS })).data;
  world.pay(res.url.split('/').pop());
  await shop.call('POST', '/api/shop/orders/sync', { orderId: res.orderId });
  const del = (who) => shop.call('POST', '/api/auth/delete', { password: PASSWORD }, who);
  assert.equal((await del('bob')).status, 409, 'a sale to ship');
  assert.equal((await del('julie')).status, 409, 'an order on its way');
  shop.DB.sql("UPDATE order_groups SET status = 'paid_out'");
  assert.equal((await del('bob')).status, 200);
  assert.equal((await shop.call('GET', '/api/auth/me', undefined, 'bob')).status, 401);
  const gone = shop.DB.sql('SELECT * FROM users WHERE id = 2')[0];
  assert.deepEqual([gone.username, gone.email, gone.password_hash], ['deleted:2', 'deleted:2', 'deleted']);
  assert.equal(shop.DB.sql('SELECT COUNT(*) AS n FROM sellers')[0].n, 0);
  assert.equal(shop.DB.sql('SELECT status FROM listings')[0].status, 'removed');
  assert.equal((await shop.call('GET', '/api/shop/orders')).data.orders[0].groups.length, 1, 'the buyer still sees what they bought');
  assert.equal((await shop.call('POST', '/api/auth/register', { username: 'bob', email: 'bob@example.com', password: PASSWORD }, null)).status, 201, 'the name is free again');
});

test('only pictures from the catalog\'s own hosts are kept', async () => {
  const image = (url) => cleanListing({ ...LISTING, image: url }).listing.image;
  assert.equal(image('https://images.ygoprodeck.com/images/cards/1.jpg'), 'https://images.ygoprodeck.com/images/cards/1.jpg');
  for (const bad of ['https://tracker.example/x.png', 'http://cards.scryfall.io/a.jpg', 'https://cards.scryfall.io.evil.example/a.jpg', 'https://cards.scryfall.io@evil.example/a.jpg']) assert.equal(image(bad), '', bad);
  const shop = await createShop();
  fakeWorld();
  shop.makeSeller('bob');
  await shop.call('POST', '/api/shop/listing', LISTING, 'bob');
  shop.DB.sql("UPDATE listings SET image = 'https://tracker.example/old.png'");   // saved before the rule
  assert.equal((await shop.call('GET', '/api/shop/listings', undefined, null)).data.listings[0].image, '');
  assert.equal((await shop.call('GET', '/api/shop/listings?sort=constructor', undefined, null)).status, 200);
  assert.equal((await shop.call('GET', '/api/shop/listings?sort=__proto__', undefined, null)).status, 200);
});
