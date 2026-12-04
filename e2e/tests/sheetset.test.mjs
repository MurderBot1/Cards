import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a card sheet can narrow the list to the card\'s set', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Sets', 'collection');
    const card = (name, set) => ({ name, game: 'mtg', set, rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1 });
    await api.addCardsToCollection(c.id, [card('Alpha One', 'LEA'), card('Alpha Two', 'LEA'), card('Modern', 'M11')]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Sets")');
  const names = () => page.$$eval('.card-row .card-name', (els) => els.map((e) => e.textContent));
  assert.equal((await names()).length, 3);
  await page.click('.card-row:has-text("Alpha One") .card-info');
  await page.click('#card-detail-set-btn');
  await page.waitForFunction(() => document.querySelectorAll('.card-row').length === 2);
  assert.deepEqual((await names()).sort(), ['Alpha One', 'Alpha Two']);
  assert.equal(await page.textContent('#filter-badge'), '1');
  assert.deepEqual(page.errors, []);
});
