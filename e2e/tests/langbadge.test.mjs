import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a card that is not English says so in its row', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Tongues', 'collection');
    const card = (name, language) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1, language });
    await api.addCardsToCollection(c.id, [card('Eng', 'English'), card('Kami', 'Japanese'), card('Blank', '')]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Tongues")');
  await page.waitForSelector('.card-row');
  assert.deepEqual(await page.locator('.lang-badge').allTextContents(), ['Japanese']);
  assert.equal(await page.locator('.card-row:has-text("Kami") .lang-badge').count(), 1);
  assert.deepEqual(page.errors, []);
});
