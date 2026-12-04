import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('Reset appearance puts back the dark theme and medium text', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.settings-row[data-section="appearance"]');
  await page.click('[data-setting="theme"] button[data-value="light"]');
  await page.click('[data-setting="fontSize"] button[data-value="large"]');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light' && document.documentElement.dataset.fontSize === 'large');
  await page.click('#reset-appearance');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark' && document.documentElement.dataset.fontSize === 'medium');
  assert.equal(await page.locator('[data-setting="theme"] .is-selected').getAttribute('data-value'), 'dark');
  assert.equal(await page.locator('[data-setting="fontSize"] .is-selected').getAttribute('data-value'), 'medium');
  assert.deepEqual(page.errors, []);
});
