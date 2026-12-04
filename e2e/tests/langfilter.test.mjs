import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a list with languages can be narrowed to one language', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Many tongues', 'collection');
    const card = (name, language) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1, language });
    await api.addCardsToCollection(c.id, [card('Plain', ''), card('Kaminari', 'Japanese'), card('Blitz', 'German')]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Many tongues")');
  await page.click('#filter-toggle-btn');
  await page.selectOption('#filter-language', 'Japanese');
  const names = await page.$$eval('.card-row .card-name', (els) => els.map((e) => e.textContent));
  assert.deepEqual(names, ['Kaminari']);
  assert.deepEqual(page.errors, []);
});
