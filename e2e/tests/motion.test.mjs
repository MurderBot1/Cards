import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('Reduce motion switches the animations off and is remembered', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.settings-row[data-section="appearance"]');
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-motion')), null);
  await page.click('#reduce-motion button[data-value="reduced"]');
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-motion')), 'reduced');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).transitionDuration), '1e-06s');
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.getAttribute('data-motion') === 'reduced');
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.settings-row[data-section="appearance"]');
  await page.click('#reduce-motion button[data-value="system"]');
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-motion')), null);
  assert.deepEqual(page.errors, []);
});
