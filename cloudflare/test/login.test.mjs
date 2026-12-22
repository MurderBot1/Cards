// The sign-in rate limit: parallel guesses, and not letting a stranger lock someone out.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/worker.js';
import { hashPassword } from '../src/lib.js';
import { createShop } from './helpers/shopKit.mjs';

async function setup() {
  const shop = await createShop();
  shop.DB.sql('UPDATE users SET password_hash = ? WHERE id = 1', await hashPassword('correct horse'));
  shop.login = async (password, ip, username = 'julie') => (await shop.call('POST', '/api/auth/login', { username, password }, null, { 'CF-Connecting-IP': ip })).status;
  return shop;
}
const count = (statuses, status) => statuses.filter((s) => s === status).length;

test('guesses sent at the same time cannot get past the limit', async () => {
  const shop = await setup();
  const statuses = await Promise.all(Array.from({ length: 100 }, () => shop.login('wrong password', '203.0.113.5')));
  assert.equal(count(statuses, 401), 8);
  assert.equal(count(statuses, 429), 92);
  assert.equal(await shop.login('correct horse', '203.0.113.5'), 429);
});

test('someone else guessing does not lock the owner out', async () => {
  const shop = await setup();
  for (let i = 0; i < 12; i++) await shop.login('wrong password', '203.0.113.5');
  assert.equal(await shop.login('correct horse', '198.51.100.7'), 200);
});

test('guesses spread over many addresses still stop, except for an address the owner signs in from', async () => {
  const shop = await setup();
  assert.equal(await shop.login('correct horse', '198.51.100.7'), 200);
  const statuses = [];
  for (let i = 0; i < 120; i++) statuses.push(await shop.login('wrong password', `203.0.113.${i}`));
  assert.equal(count(statuses, 401), 100);
  assert.equal(await shop.login('correct horse', '192.0.2.99'), 429, 'a new address waits');
  assert.equal(await shop.login('correct horse', '198.51.100.7'), 200, 'the usual one does not');
});

test('one IPv6 network counts as one address', async () => {
  const shop = await setup();
  const statuses = [];
  for (let i = 1; i <= 12; i++) statuses.push(await shop.login('wrong password', `2001:db8:1:2::${i.toString(16)}`));
  assert.equal(count(statuses, 401), 8);
});

test('signing in clears that address, and registering remembers it', async () => {
  const shop = await setup();
  for (let i = 0; i < 7; i++) await shop.login('wrong password', '203.0.113.5');
  assert.equal(await shop.login('correct horse', '203.0.113.5'), 200);
  for (let i = 0; i < 7; i++) assert.equal(await shop.login('wrong password', '203.0.113.5'), 401);
  await worker.fetch(new Request('https://binder.example/api/auth/register', { method: 'POST', headers: { 'CF-Connecting-IP': '198.51.100.20' }, body: JSON.stringify({ username: 'newbie', email: 'n@example.com', password: 'long enough' }) }), shop.env);
  assert.equal(shop.DB.sql("SELECT ip FROM login_known WHERE username_lower = 'newbie'")[0].ip, '198.51.100.20');
});

const DAY = 24 * 60 * 60;
const signIn = async (shop) => (await (await worker.fetch(new Request('https://binder.example/api/auth/login', { method: 'POST', headers: { 'CF-Connecting-IP': '198.51.100.7' }, body: JSON.stringify({ username: 'julie', password: 'correct horse' }) }), shop.env)).json()).token;
const asked = async (shop, method, path, token) => (await worker.fetch(new Request(`https://binder.example${path}`, { method, headers: { Authorization: `Bearer ${token}` } }), shop.env)).status;
const age = (shop, days) => shop.DB.sql('UPDATE sessions SET created_at = created_at - ?, expires_at = expires_at - ?', days * DAY, days * DAY);
const session = (shop) => shop.DB.sql('SELECT created_at, expires_at FROM sessions')[0];

test('a session lasts while it is used, up to 30 days, and ends after 14 without use', async () => {
  const shop = await setup();
  shop.DB.sql('DELETE FROM sessions');   // (the shop's own test users)
  const token = await signIn(shop);
  assert.equal(session(shop).expires_at - session(shop).created_at, 14 * DAY);
  age(shop, 10);
  assert.equal(await asked(shop, 'GET', '/api/auth/me', token), 200);
  assert.equal(session(shop).expires_at - session(shop).created_at, 24 * DAY, 'pushed back to 14 days from now');
  age(shop, 10);
  assert.equal(await asked(shop, 'GET', '/api/auth/me', token), 200);
  assert.equal(session(shop).expires_at - session(shop).created_at, 30 * DAY, 'but never past 30');
  age(shop, 11);
  assert.equal(await asked(shop, 'GET', '/api/auth/me', token), 401);

  shop.DB.sql('DELETE FROM sessions');
  const unused = await signIn(shop);
  shop.DB.sql('UPDATE sessions SET created_at = created_at - ?, expires_at = expires_at - ?', 15 * DAY, 15 * DAY);
  assert.equal(await asked(shop, 'GET', '/api/auth/me', unused), 401);
});

test('signing out everywhere ends every session of the account, and needs a live one', async () => {
  const shop = await setup();
  const [phone, laptop] = [await signIn(shop), await signIn(shop)];
  assert.equal(await asked(shop, 'POST', '/api/auth/logout-all', 'x'.repeat(43)), 401);
  assert.equal(await asked(shop, 'GET', '/api/auth/me', phone), 200);
  assert.equal(await asked(shop, 'POST', '/api/auth/logout-all', laptop), 200);
  assert.equal(await asked(shop, 'GET', '/api/auth/me', phone), 401);
  assert.equal(await asked(shop, 'GET', '/api/auth/me', laptop), 401);
});
