import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('Print lays the list out on a page of its own', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const d = await api.createCollection('Burn', 'deck', { game: 'mtg', format: 'modern' });
    await api.addCardsToCollection(d.id, [{ name: 'Lightning Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 4 }]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.evaluate(() => { window.__printed = ''; window.print = () => { window.__printed = document.getElementById('print-page').innerText; }; });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Burn")');
  await page.click('#more-btn');
  await page.click('#print-list-btn');
  await page.waitForFunction(() => window.__printed !== '');
  const text = await page.evaluate(() => window.__printed);
  assert.match(text, /Burn/);
  assert.match(text, /Main deck \(4\)/);
  assert.match(text, /Lightning Bolt/);
  assert.deepEqual(page.errors, []);
});
