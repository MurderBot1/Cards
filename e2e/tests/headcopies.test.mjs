import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a binder header says how many copies it holds when that differs from the cards', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Piles', 'collection');
    const card = (name, quantity) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity });
    await api.addCardsToCollection(c.id, [card('Many', 4), card('One', 1)]);
    const s = await api.createCollection('Singles', 'collection');
    await api.addCardsToCollection(s.id, [card('A', 1), card('B', 1)]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Piles")');
  assert.match(await page.textContent('#collection-detail-count'), /2 cards · 5 copies/);
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Singles")');
  assert.doesNotMatch(await page.textContent('#collection-detail-count'), /copies/);
  assert.deepEqual(page.errors, []);
});
