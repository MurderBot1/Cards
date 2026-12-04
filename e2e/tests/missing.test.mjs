import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('"Add all to wishlist" puts the missing cards on the wishlist', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const deck = await api.createCollection('Burn', 'deck', { game: 'mtg', format: 'modern' });
    await api.addCardToCollection(deck.id, { id: 'c1', name: 'Lightning Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 3 });
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Burn")');
  await page.click('#deck-missing-toggle');
  await page.click('#missing-to-wishlist');
  await page.waitForSelector('.toast');
  const wished = await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const list = (await api.getCollections()).find((c) => c.kind === 'wishlist');
    return list ? list.cards.map((c) => [c.name, c.quantity]) : null;
  });
  assert.deepEqual(wished, [['Lightning Bolt', 3]]);
  assert.deepEqual(page.errors, []);
});
