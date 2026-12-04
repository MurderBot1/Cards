import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a deck deals a sample hand, a mulligan makes it smaller and drawing adds a card', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const deck = await api.createCollection('Burn', 'deck', { game: 'mtg', format: 'modern' });
    for (const [i, name] of ['Bolt', 'Forest', 'Mountain', 'Shock', 'Helix', 'Path', 'Swords', 'Wrath'].entries()) {
      await api.addCardToCollection(deck.id, { id: `c${i}`, name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 2 });
    }
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Burn")');
  await page.click('#deck-hand-btn');
  await page.waitForSelector('.hand-grid .hand-card');
  assert.equal(await page.locator('.hand-grid .hand-card').count(), 7);
  await page.click('[data-act="mulligan"]');
  assert.equal(await page.locator('.hand-grid .hand-card').count(), 6);
  await page.click('[data-act="draw"]');
  assert.equal(await page.locator('.hand-grid .hand-card').count(), 7);
  await page.click('[data-act="again"]');
  assert.equal(await page.locator('.hand-grid .hand-card').count(), 7);
  assert.deepEqual(page.errors, []);
});
