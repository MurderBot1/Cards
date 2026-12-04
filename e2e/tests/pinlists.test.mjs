import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a pinned list moves to the front of its section and stays there', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    for (const n of ['First', 'Second', 'Third']) await api.createCollection(n, 'collection');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  const names = () => page.$$eval('.collection-card:not(.collection-card--new) .tile-name', (els) => els.map((e) => e.textContent));
  assert.deepEqual((await names()).slice(0, 3), ['First', 'Second', 'Third']);
  await page.locator('.collection-tile:has-text("Third") .tile-pin').click();
  assert.deepEqual((await names()).slice(0, 3), ['Third', 'First', 'Second']);
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  assert.deepEqual((await names()).slice(0, 3), ['Third', 'First', 'Second'], 'kept after a reload');
  await page.locator('.collection-tile:has-text("Third") .tile-pin').click();
  assert.deepEqual((await names()).slice(0, 3), ['First', 'Second', 'Third'], 'unpinned');
  assert.deepEqual(page.errors, []);
});
