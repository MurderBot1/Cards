import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('cards can be sorted best condition first', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Shape', 'collection');
    const card = (name, condition) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition, quantity: 1 });
    await api.addCardsToCollection(c.id, [card('Worn', 'Damaged'), card('Fresh', 'Near Mint'), card('Okay', 'Lightly Played')]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Shape")');
  await page.click('#filter-toggle-btn');
  await page.selectOption('#filter-sort', 'condition-best');
  assert.deepEqual(await page.$$eval('.card-row .card-name', (els) => els.map((e) => e.textContent)), ['Fresh', 'Okay', 'Worn']);
  assert.deepEqual(page.errors, []);
});
