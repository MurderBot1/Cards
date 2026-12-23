// Signed out, the things that need an account open the sign-in sheet where you are; Enter sends it; a bad market reply reads plainly.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const listing = { id: 'l1', cardId: 'c1', name: 'Lightning Bolt', set: 'M11', number: '1', game: 'mtg', image: '', condition: 'Near Mint', foil: false, language: 'English', quantity: 3, priceCents: 100, seller: 'bob', note: '' };
const market = { '**/api/shop/listings**': { listings: [listing], hasMore: false }, '**/api/shop/prices**': { prices: { c1: { fromCents: 100, count: 1, quantity: 3 } } } };
const SHEET = '#modal-signin:not(.hidden)';

test('the cart button and Share open the sign-in sheet where you are', async () => {
  const page = await openPage(app, { signedIn: false, routes: market });
  const where = page.url();
  await page.click('#header-cart');
  await page.waitForSelector(SHEET);
  assert.equal(page.url(), where);
  await page.click('#signin-cancel');
  await page.waitForSelector('#modal-signin', { state: 'hidden' });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    await api.createCollection('Box', 'collection');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Box")');
  if (!(await page.isVisible('#share-collection-btn'))) await page.click('#more-btn');
  await page.click('#share-collection-btn');
  await page.waitForSelector(SHEET);
  assert.equal(await page.isVisible('#modal-share'), false);
  assert.deepEqual(page.errors, []);
});

test('selling signed out offers Sign in', async () => {
  const page = await openPage(app, { signedIn: false, path: '/settings/selling?web=1' });
  await page.click('#seller-open');
  await page.waitForSelector(SHEET);
  assert.deepEqual(page.errors, []);
});

test('from a card\'s offers the sheet comes out on top, and Escape closes only it', async () => {
  const page = await openPage(app, { signedIn: false, routes: market });
  await page.click('.market-item');
  await page.click('.offer [data-act="inc"]');
  await page.waitForSelector(SHEET);
  await page.click('#signin-email');   // fails if the offers sheet were in front
  await page.keyboard.press('Escape');
  await page.waitForSelector('#modal-signin', { state: 'hidden' });
  assert.equal(await page.isVisible('.offer'), true);
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.offer', { state: 'detached' });
  assert.deepEqual(page.errors, []);
});

test('Enter signs in and registers, with the right autocomplete hints', async () => {
  const sent = [];
  const answer = (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ status: 401, json: { error: 'Invalid username or password' } }); };
  const page = await openPage(app, { signedIn: false, path: '/settings/account?web=1', routes: { '**/api/auth/login': answer, '**/api/auth/register': answer } });
  await page.click('#account-signin-btn');
  assert.equal(await page.getAttribute('#signin-email', 'autocomplete'), 'username');
  assert.equal(await page.getAttribute('#signin-password', 'autocomplete'), 'current-password');
  await page.fill('#signin-email', 'sam');
  await page.fill('#signin-password', 'secret-password');
  await page.press('#signin-password', 'Enter');
  await page.waitForSelector('text=Invalid username or password');
  await page.click('#signin-mode-toggle');
  assert.equal(await page.getAttribute('#signin-password', 'autocomplete'), 'new-password');
  await page.fill('#signin-email-address', 'sam@example.com');
  const registered = page.waitForResponse('**/api/auth/register');
  await page.press('#signin-email-address', 'Enter');
  await registered;
  assert.deepEqual(sent, [{ username: 'sam', password: 'secret-password' }, { username: 'sam', email: 'sam@example.com', password: 'secret-password' }]);
  assert.equal(new URL(page.url()).search, '?web=1');   // the form itself never navigates
  assert.deepEqual(page.errors, []);
});

test('a malformed market reply shows plain words and Try again', async () => {
  let good = false;
  const page = await openPage(app, { signedIn: false, routes: { ...market, '**/api/shop/listings**': (r) => r.fulfill({ json: good ? { listings: [listing], hasMore: false } : {} }) } });
  await page.waitForSelector('#market-retry', { state: 'visible' });
  assert.equal(await page.textContent('#market-empty-title'), "Couldn't load the market");
  assert.equal(await page.textContent('#market-empty-text'), 'The market sent an unexpected reply.');
  good = true;
  await page.click('#market-retry');
  await page.waitForSelector('.market-item');
  assert.deepEqual(page.errors, []);
});

test("the service's own error message is kept", async () => {
  const page = await openPage(app, { signedIn: false, routes: { '**/api/shop/listings**': (r) => r.fulfill({ status: 503, json: { error: 'The shop is closed for repairs' } }) } });
  await page.waitForSelector('#market-retry', { state: 'visible' });
  assert.equal(await page.textContent('#market-empty-text'), 'The shop is closed for repairs');
  assert.deepEqual(page.errors, []);
});
