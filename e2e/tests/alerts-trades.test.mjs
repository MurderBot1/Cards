import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const card = { id: 'c1', name: 'Lightning Bolt', game: 'mtg', set: 'M11', quantity: 2, uid: 'mtg-abc', condition: 'Near Mint' };
const lists = [{ id: 'wishlist', name: 'Wishlist', kind: 'wishlist', cards: [card] }];

test('a cheaper wishlist card is flagged until it is opened, and a friend can be compared', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.route('https://api.scryfall.com/cards/collection', (r) => r.fulfill({ json: { data: [{ id: 'abc', prices: { usd: '5.00' } }] } }));
  await page.route((url) => url.pathname.endsWith('/api/trade'), (r) => r.fulfill({ json: { username: 'Sam', wishlist: null, tradelist: [{ name: 'Lightning Bolt', game: 'mtg', set: '2X2', quantity: 1 }] } }));
  await page.evaluate((l) => {
    localStorage.setItem('binder_web_db_v1', JSON.stringify({ collections: l, settings: { theme: 'dark' } }));
    localStorage.setItem('binder_price_alerts_v1', JSON.stringify({ 'mtg-abc': { ref: 10 } }));
  }, lists);
  await page.reload({ waitUntil: 'load' });

  await page.click('.tab-btn[data-tab="collection"]');
  await page.waitForSelector('.tab-btn[data-tab="collection"].has-alert');
  assert.equal(await page.textContent('.list-section-new'), '1 new');
  await page.click('#list-section-wishlist');
  await page.click('#list-section-body-wishlist .collection-card:not(.collection-card--new)');
  assert.match(await page.textContent('.alert-badge'), /50%/);

  await page.click('#more-btn');
  await page.click('#find-trades-btn');
  await page.fill('.trade-form input', 'sam');
  await page.click('.trade-form button');
  await page.waitForSelector('.trade-list');
  assert.match(await page.textContent('.trade-result'), /Sam has, you want \(1\)/);
  assert.match(await page.textContent('.trade-result'), /Sam's wishlist isn't public/);
  await page.keyboard.press('Escape');

  await page.getByText('Lightning Bolt').first().click();
  await page.waitForSelector('.alert-badge', { state: 'detached' });
  assert.equal(await page.locator('.tab-btn.has-alert').count(), 0);
  assert.deepEqual(page.errors, []);
});
