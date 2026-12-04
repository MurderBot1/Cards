import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a card with no price says so once prices were looked up', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Mine', 'collection');
    const card = (name) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1 });
    await api.addCardsToCollection(c.id, [card('Priced'), card('Mystery')]);
    localStorage.setItem('binder_prices_v1', JSON.stringify({ 'mtg|priced|M11': { usd: 2, at: Date.now() } }));
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Mine")');
  await page.waitForSelector('.card-row:has-text("Mystery") .card-price--none');
  assert.equal(await page.locator('.card-row:has-text("Priced") .card-price--none').count(), 0);
  assert.match(await page.locator('.card-row:has-text("Priced") .card-price').textContent(), /\$2\.00/);
  assert.deepEqual(page.errors, []);
});
