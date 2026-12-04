import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('Copy as text puts the list on the clipboard', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const t = await api.createCollection('Binder', 'collection');
    await api.addCardsToCollection(t.id, [{ name: 'Lightning Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Lightly Played', quantity: 4 }]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.evaluate(() => {
    window.__copied = '';
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied = t; } }, configurable: true });
  });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Binder")');
  await page.click('#more-btn');
  await page.click('#copy-text-btn');
  await page.waitForFunction(() => window.__copied !== '');
  assert.equal(await page.evaluate(() => window.__copied), 'Binder - 4 cards\n4x Lightning Bolt (M11) LP\n');
  assert.deepEqual(page.errors, []);
});
