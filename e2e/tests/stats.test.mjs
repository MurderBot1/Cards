import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('Statistics counts the cards across collections', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Binder', 'collection');
    await api.addCardsToCollection(c.id, [
      { name: 'Lightning Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 4 },
      { name: 'Pikachu', game: 'pokemon', set: 'BS', rarity: 'Rare', image: '', condition: 'Near Mint', quantity: 2 },
    ]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('#stats-btn');
  await page.waitForSelector('.stat-tiles');
  const tiles = await page.locator('.stat-tile').allTextContents();
  assert.match(tiles[0], /6\s*cards/);
  assert.match(tiles[1], /2\s*different/);
  assert.equal(await page.locator('.stat-bar').count(), 4, 'two games and two rarities');
  assert.deepEqual(page.errors, []);
});
