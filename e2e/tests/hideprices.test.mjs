import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('prices can be hidden from the lists', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Mine', 'collection');
    await api.addCardsToCollection(c.id, [{ name: 'Priced', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1 }]);
    localStorage.setItem('binder_prices_v1', JSON.stringify({ 'mtg|priced|M11': { usd: 2, at: Date.now() } }));
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Mine")');
  await page.waitForSelector('.card-row .card-price');
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.settings-row[data-section="prices"]');
  await page.click('#show-prices button[data-value="off"]');
  await page.click('.tab-btn[data-tab="collection"]');
  if (!(await page.locator('.card-row').first().isVisible())) await page.click('.collection-card:has-text("Mine")');
  await page.waitForSelector('.card-row');
  assert.equal(await page.locator('.card-row .card-price').count(), 0);
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.settings-row[data-section="prices"]');
  assert.equal(await page.locator('#show-prices .is-selected').getAttribute('data-value'), 'off');
  assert.deepEqual(page.errors, []);
});
