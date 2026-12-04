import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('Duplicate makes a copy of a deck with its sideboard marks', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const deck = await api.createCollection('Burn', 'deck', { game: 'mtg', format: 'modern' });
    const withCards = await api.addCardsToCollection(deck.id, [
      { name: 'Lightning Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 4 },
      { name: 'Smash', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 2 },
    ]);
    await api.setCardBoard(deck.id, withCards.cards[1].id, 'side');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Burn")');
  await page.click('#more-btn');
  await page.click('#duplicate-collection-btn');
  await page.waitForFunction(() => document.getElementById('header-title').textContent.includes('(copy)'));
  const copy = await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const all = await api.getCollections();
    const c = all.find((x) => x.name === 'Burn (copy)');
    return { count: all.length, kind: c.kind, format: c.format, cards: c.cards.map((x) => [x.name, x.quantity, x.board || 'main']) };
  });
  assert.equal(copy.count, 2);
  assert.equal(copy.kind, 'deck');
  assert.equal(copy.format, 'modern');
  assert.deepEqual(copy.cards, [['Lightning Bolt', 4, 'main'], ['Smash', 2, 'side']]);
  assert.deepEqual(page.errors, []);
});
