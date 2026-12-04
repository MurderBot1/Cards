import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('several cards can be picked and removed together', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Mine', 'collection');
    const card = (name) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 2 });
    await api.addCardsToCollection(c.id, [card('Alpha'), card('Beta'), card('Gamma')]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Mine")');
  await page.click('#more-btn');
  await page.click('#select-cards-btn');
  await page.click('.card-row:has-text("Alpha")');
  await page.click('.card-row:has-text("Gamma")');
  assert.equal(await page.textContent('#select-count'), '2 selected');
  await page.click('#select-remove');
  assert.match(await page.textContent('#select-remove'), /Tap again to remove 2/);
  await page.click('#select-remove');
  await page.waitForFunction(() => document.querySelectorAll('#collection-card-list .card-row').length === 1);
  assert.deepEqual(await page.locator('#collection-card-list .card-name').allTextContents(), ['Beta']);
  assert.equal(await page.locator('#select-bar').isVisible(), false);
  assert.deepEqual(page.errors, []);
});
