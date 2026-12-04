import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('the High contrast theme can be picked and survives a reload', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.settings-row[data-section="appearance"]');
  await page.click('[data-setting="theme"] button[data-value="contrast"]');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'contrast');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(0, 0, 0)');
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'contrast');
  assert.deepEqual(page.errors, []);
});
