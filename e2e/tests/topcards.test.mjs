import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('the menu lists the most valuable cards of a list', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Mine', 'collection');
    const card = (name, quantity) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity });
    await api.addCardsToCollection(c.id, [card('Cheap', 1), card('Gem', 2), card('Mystery', 1)]);
    const at = Date.now();
    localStorage.setItem('binder_prices_v1', JSON.stringify({ 'mtg|cheap|M11': { usd: 1, at }, 'mtg|gem|M11': { usd: 30, at } }));
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Mine")');
  await page.click('#more-btn');
  await page.click('#top-cards-btn');
  await page.waitForSelector('.top-row');
  const rows = await page.locator('.top-row').allTextContents();
  assert.match(rows[0], /Gem × 2\s*\$60\.00/);
  assert.match(rows[1], /Cheap\s*\$1\.00/);
  assert.match(await page.locator('.top-note').textContent(), /1 card has no price/);
  assert.deepEqual(page.errors, []);
});
