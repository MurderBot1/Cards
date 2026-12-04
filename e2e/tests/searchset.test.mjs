import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('searching a list also matches the set', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Mine', 'collection');
    const card = (name, set) => ({ name, game: 'mtg', set, rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1 });
    await api.addCardsToCollection(c.id, [card('Bolt', 'Alpha'), card('Forest', 'Zendikar')]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Mine")');
  await page.fill('#collection-search-input', 'zendikar');
  await page.waitForFunction(() => document.querySelectorAll('#collection-card-list .card-row').length === 1);
  assert.deepEqual(await page.locator('#collection-card-list .card-name').allTextContents(), ['Forest']);
  assert.deepEqual(page.errors, []);
});
