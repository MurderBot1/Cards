import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('the condition for new cards can be chosen in Settings and is kept', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.settings-row[data-section="cards"]').catch(() => {});
  await page.selectOption('#new-condition', 'Lightly Played');
  await page.reload({ waitUntil: 'load' });
  assert.equal(await page.evaluate(() => localStorage.getItem('binder_new_condition')), 'Lightly Played');
  await page.click('.tab-btn[data-tab="settings"]');
  assert.equal(await page.$eval('#new-condition', (el) => el.value), 'Lightly Played');
  assert.deepEqual(page.errors, []);
});
