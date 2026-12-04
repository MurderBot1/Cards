import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a card sheet says which other lists hold the card', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const card = (quantity) => ({ name: 'Lightning Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity });
    const a = await api.createCollection('Mine', 'collection');
    const b = await api.createCollection('Burn', 'deck', { game: 'mtg', format: 'modern' });
    await api.addCardsToCollection(a.id, [card(1)]);
    await api.addCardsToCollection(b.id, [card(4)]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Mine")');
  await page.click('.card-row .card-info');
  assert.equal((await page.textContent('#card-detail-also')).trim(), 'Also in: Burn × 4');
  assert.deepEqual(page.errors, []);
});
