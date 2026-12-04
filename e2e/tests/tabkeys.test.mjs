import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('the number keys switch tabs, but not while typing', async () => {
  const page = await openPage(app, { signedIn: false });
  const active = () => page.locator('.tab-btn.is-active').getAttribute('data-tab');
  await page.keyboard.press('2');
  assert.equal(await active(), 'collection');
  await page.keyboard.press('3');
  assert.equal(await active(), 'settings');
  await page.keyboard.press('1');
  assert.equal(await active(), 'shop');
  await page.fill('#market-search', '');
  await page.focus('#market-search');
  await page.keyboard.type('2');
  assert.equal(await active(), 'shop');
  assert.equal(await page.inputValue('#market-search'), '2');
  assert.deepEqual(page.errors, []);
});
