import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('Compact list rows make the rows shorter and are remembered', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Mine', 'collection');
    await api.addCardsToCollection(c.id, [{ name: 'Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1 }]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Mine")');
  const height = async () => (await page.locator('.card-row').first().boundingBox()).height;
  const before = await height();
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.settings-row[data-section="appearance"]');
  await page.click('#list-density button[data-value="compact"]');
  await page.click('.tab-btn[data-tab="collection"]');
  if (!(await page.locator('.card-row').first().isVisible())) await page.click('.collection-card:has-text("Mine")');
  await page.waitForSelector('.card-row');
  assert.ok(await height() < before, 'shorter rows');
  await page.reload({ waitUntil: 'load' });
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-density')), 'compact');
  assert.deepEqual(page.errors, []);
});
