import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a card sheet steps to the next and previous card of the list', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Mine', 'collection');
    const card = (name) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1 });
    await api.addCardsToCollection(c.id, [card('Alpha'), card('Beta'), card('Gamma')]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Mine")');
  const name = () => page.textContent('#card-detail-name');
  await page.click('.card-row:has-text("Alpha") .card-info');
  assert.equal(await name(), 'Alpha');
  assert.equal(await page.isDisabled('#card-detail-prev'), true);
  await page.click('#card-detail-next');
  assert.equal(await name(), 'Beta');
  await page.keyboard.press('ArrowRight');
  assert.equal(await name(), 'Gamma');
  assert.equal(await page.isDisabled('#card-detail-next'), true);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await name(), 'Beta');
  assert.deepEqual(page.errors, []);
});
