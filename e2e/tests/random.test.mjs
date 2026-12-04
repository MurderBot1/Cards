import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('Random card opens the sheet of one of the list\'s cards', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Mine', 'collection');
    const card = (name) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1 });
    await api.addCardsToCollection(c.id, [card('Alpha'), card('Beta')]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Mine")');
  await page.evaluate(() => { Math.random = () => 0.99; });
  await page.click('#more-btn');
  await page.click('#random-card-btn');
  await page.waitForFunction(() => document.getElementById('card-detail-name').textContent === 'Beta');
  assert.equal(await page.locator('#modal-card-detail').isVisible(), true);
  assert.deepEqual(page.errors, []);
});
