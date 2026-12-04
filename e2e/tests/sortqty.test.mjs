import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('cards can be sorted by most copies', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Mine', 'collection');
    const card = (name, quantity) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity });
    await api.addCardsToCollection(c.id, [card('Few', 1), card('Many', 5)]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Mine")');
  await page.click('#filter-toggle-btn');
  const options = await page.$$eval('#filter-sort option', (os) => os.map((o) => o.value));
  assert.ok(options.includes('copies-desc') && options.includes('set-asc'));
  const select = page.locator('#filter-sort');
  await select.selectOption('copies-desc');
  const first = await page.locator('.card-row .card-name').first().textContent();
  assert.match(first, /Many/);
  assert.deepEqual(page.errors, []);
});
