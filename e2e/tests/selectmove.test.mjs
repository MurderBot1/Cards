import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('several picked cards can be moved to another list together', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('From', 'collection');
    await api.createCollection('Dest', 'collection');
    const card = (name) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 2 });
    await api.addCardsToCollection(c.id, [card('Alpha'), card('Beta'), card('Gamma')]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("From")');
  await page.click('#more-btn');
  await page.click('#select-cards-btn');
  assert.equal(await page.isDisabled('#select-move'), true);
  await page.click('.card-row:has-text("Alpha")');
  await page.click('.card-row:has-text("Gamma")');
  await page.click('#select-move');
  await page.selectOption('#select-move-target', { label: 'Dest' });
  await page.click('#select-move-go');
  await page.waitForFunction(() => document.querySelectorAll('#collection-card-list .card-row').length === 1);
  assert.deepEqual(await page.locator('#collection-card-list .card-name').allTextContents(), ['Beta']);
  // the cards (with both copies) are now in Dest
  const moved = await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const d = (await api.getCollections()).find((c) => c.name === 'Dest');
    return d.cards.map((c) => `${c.name}x${c.quantity}`).sort();
  });
  assert.deepEqual(moved, ['Alphax2', 'Gammax2']);
  assert.deepEqual(page.errors, []);
});
