import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('the lists can be ordered by name, and the choice is remembered', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    await api.createCollection('Zebra', 'collection');
    await api.createCollection('Apple', 'collection');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  const names = () => page.locator('[data-kind="collection"] .tile-name').allTextContents();
  assert.deepEqual(await names(), ['Zebra', 'Apple']);
  await page.selectOption('#list-sort', 'name');
  assert.deepEqual(await names(), ['Apple', 'Zebra']);
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  assert.equal(await page.inputValue('#list-sort'), 'name');
  assert.deepEqual(await names(), ['Apple', 'Zebra']);
  assert.deepEqual(page.errors, []);
});
