import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('Escape goes back out of an open list, but first closes a sheet', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    await api.createCollection('Esc', 'collection');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Esc")');
  assert.equal(await page.isVisible('#fab-add-card'), true);
  await page.click('#fab-add-card');
  await page.waitForSelector('.overlay:not(.hidden)');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.overlay:not(.hidden)'));
  assert.equal(await page.isVisible('#fab-add-card'), true, 'the first Escape only closed the sheet');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('fab-add-card').classList.contains('hidden'));
  assert.deepEqual(page.errors, []);
});
