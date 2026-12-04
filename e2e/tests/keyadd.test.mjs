import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('n opens the add-card sheet inside a list, and does nothing elsewhere', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    await api.createCollection('Keys', 'collection');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.keyboard.press('n');
  assert.equal(await page.locator('.overlay:not(.hidden)').count(), 0, 'not in a list: nothing opens');
  await page.click('.collection-card:has-text("Keys")');
  await page.keyboard.press('n');
  await page.waitForSelector('.overlay:not(.hidden)');
  assert.deepEqual(page.errors, []);
});
