import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a list with foils can show only the foils', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Shiny', 'collection');
    const card = (name, foil) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1, foil });
    await api.addCardsToCollection(c.id, [card('Plain', false), card('Sparkle', true)]);
    const d = await api.createCollection('Dull', 'collection');
    await api.addCardsToCollection(d.id, [card('Flat', false)]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Dull")');
  await page.click('#filter-toggle-btn');
  assert.equal(await page.isVisible('#filter-finish'), false, 'no foils: no finish filter');
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Shiny")');
  if (!(await page.isVisible('#filter-panel'))) await page.click('#filter-toggle-btn');
  await page.selectOption('#filter-finish', 'foil');
  const names = await page.$$eval('.card-row .card-name', (els) => els.map((e) => e.textContent));
  assert.deepEqual(names, ['Sparkle']);
  assert.deepEqual(page.errors, []);
});
