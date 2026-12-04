import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a deck shows the average price of a copy next to its total', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const deck = await api.createCollection('Burn', 'deck', { game: 'mtg', format: 'modern' });
    const card = (name, quantity) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity });
    await api.addCardsToCollection(deck.id, [card('Bolt', 3), card('Smash', 1)]);
    const at = Date.now();
    localStorage.setItem('binder_prices_v1', JSON.stringify({ 'mtg|bolt|M11': { usd: 1, at }, 'mtg|smash|M11': { usd: 5, at } }));
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Burn")');
  await page.waitForFunction(() => document.getElementById('collection-detail-count').textContent.includes('avg'));
  const text = await page.locator('#collection-detail-count').textContent();
  assert.match(text, /\$8\.00 · avg \$2\.00/);
  assert.deepEqual(page.errors, []);
});
