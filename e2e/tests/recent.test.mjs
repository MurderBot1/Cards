import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('the shop remembers what was searched for and offers it again', async () => {
  const page = await openPage(app);
  await page.fill('#market-search', 'lightning bolt');
  await page.waitForTimeout(500);
  assert.equal(await page.locator('#market-recent').isVisible(), false, 'hidden while there is text in the box');
  await page.click('#market-clear');
  assert.deepEqual(await page.locator('#market-recent [data-q]').allTextContents(), ['lightning bolt']);
  await page.reload({ waitUntil: 'load' });
  await page.click('#market-recent [data-q]');
  assert.equal(await page.inputValue('#market-search'), 'lightning bolt');
  await page.click('#market-clear');
  await page.click('#market-recent [data-clear]');
  assert.equal(await page.locator('#market-recent').isVisible(), false);
  assert.deepEqual(page.errors, []);
});
