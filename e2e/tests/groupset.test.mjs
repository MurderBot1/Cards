import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a binder can be laid out by set, and the choice is remembered', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Mine', 'collection');
    const card = (name, set) => ({ name, game: 'mtg', set, rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1 });
    await api.addCardsToCollection(c.id, [card('Bolt', 'Zendikar'), card('Forest', 'Alpha'), card('Island', 'Zendikar')]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Mine")');
  assert.equal(await page.locator('#collection-card-list .card-group-head').count(), 0);
  await page.click('#filter-toggle-btn');
  await page.check('#group-set-toggle');
  assert.deepEqual(await page.locator('#collection-card-list .card-group-head').allTextContents(), ['Alpha1', 'Zendikar2']);
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Mine")');
  assert.equal(await page.locator('#collection-card-list .card-group-head').count(), 2);
  assert.deepEqual(page.errors, []);
});
