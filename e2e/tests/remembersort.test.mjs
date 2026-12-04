import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a list opens in the order it was left in, others are not affected', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const card = (name) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1 });
    for (const n of ['One', 'Two']) {
      const c = await api.createCollection(n, 'collection');
      await api.addCardsToCollection(c.id, [card('Zed'), card('Abe')]);
    }
  });
  await page.reload({ waitUntil: 'load' });
  const names = () => page.$$eval('.card-row .card-name', (els) => els.map((e) => e.textContent));
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("One")');
  await page.click('#filter-toggle-btn');
  await page.selectOption('#filter-sort', 'name-asc');
  assert.deepEqual(await names(), ['Abe', 'Zed']);
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("One")');
  assert.deepEqual(await names(), ['Abe', 'Zed'], 'One kept its order');
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Two")');
  assert.deepEqual(await names(), ['Zed', 'Abe'], 'Two is still in the order added');
  assert.deepEqual(page.errors, []);
});
