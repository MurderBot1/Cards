import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a list shows how many copies it holds of each rarity', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Mine', 'collection');
    const card = (name, rarity, quantity) => ({ name, game: 'mtg', set: 'M11', rarity, image: '', condition: 'Near Mint', quantity });
    await api.addCardsToCollection(c.id, [card('A', 'Rare', 2), card('B', 'Common', 5), card('C', 'Common', 1)]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Mine")');
  assert.equal((await page.textContent('#collection-rarities')).trim(), 'Common 6 · Rare 2');
  assert.deepEqual(page.errors, []);
});
