import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('removing the last copy of a card offers Undo, which puts it back with its sideboard mark', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const d = await api.createCollection('Burn', 'deck', { game: 'mtg', format: 'modern' });
    const full = await api.addCardsToCollection(d.id, [{ name: 'Smash', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1 }]);
    await api.setCardBoard(d.id, full.cards[0].id, 'side');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Burn")');
  await page.click('.card-row [data-action="dec"]');
  await page.waitForSelector('#toast .toast-action');
  assert.match(await page.textContent('#toast'), /Removed Smash/);
  assert.equal(await page.locator('.card-row').count(), 0);
  await page.click('#toast .toast-action');
  await page.waitForSelector('.card-row');
  const card = await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const deck = (await api.getCollections()).find((c) => c.name === 'Burn');
    return deck.cards.map((c) => [c.name, c.quantity, c.board]);
  });
  assert.deepEqual(card, [['Smash', 1, 'side']]);
  assert.deepEqual(page.errors, []);
});
