import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a long list shows a back-to-top button that scrolls to the top and goes away leaving the list', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Long', 'collection');
    const cards = Array.from({ length: 60 }, (_, i) => ({ name: `Card ${i}`, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1 }));
    await api.addCardsToCollection(c.id, cards);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Long")');
  await page.waitForSelector('.card-row');
  assert.equal(await page.isVisible('#list-to-top'), false);
  await page.evaluate(() => { document.getElementById('view-root').scrollTop = 3000; });
  await page.waitForSelector('#list-to-top:not(.hidden)');
  await page.click('#list-to-top');
  await page.waitForFunction(() => document.getElementById('view-root').scrollTop < 5);
  await page.evaluate(() => { document.getElementById('view-root').scrollTop = 3000; });
  await page.waitForSelector('#list-to-top:not(.hidden)');
  await page.click('.tab-btn[data-tab="settings"]');
  await page.waitForSelector('#list-to-top', { state: 'hidden' });
  assert.deepEqual(page.errors, []);
});
