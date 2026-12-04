import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('the Collection tab says what the binders are worth', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const b = await api.createCollection('Binder', 'collection');
    const card = (name, quantity) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity });
    await api.addCardsToCollection(b.id, [card('Bolt', 2)]);
    const d = await api.createCollection('Deck', 'deck', { game: 'mtg', format: 'modern' });
    await api.addCardsToCollection(d.id, [card('Bolt', 4)]);
    localStorage.setItem('binder_prices_v1', JSON.stringify({ 'mtg|bolt|M11': { usd: 1.5, usdFoil: null, at: Date.now() } }));
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  const label = await page.textContent('#collection-count');
  assert.match(label, /2 lists · binders worth \$3\.00/);
  assert.deepEqual(page.errors, []);
});
