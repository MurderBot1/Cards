import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('Saved prices can be cleared from Settings', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(() => localStorage.setItem('binder_prices_v1', JSON.stringify({ a: { usd: 1, at: Date.now() }, b: { usd: 2, at: Date.now() } })));
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.settings-row[data-section="prices"]');
  await page.click('#clear-prices');
  await page.waitForFunction(() => document.body.textContent.includes('Cleared 2 saved prices'));
  assert.equal(await page.evaluate(() => localStorage.getItem('binder_prices_v1')), '{}');
  assert.deepEqual(page.errors, []);
});
