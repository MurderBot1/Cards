import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('finished searches are saved and listed under the empty search bar', async () => {
  const page = await openPage(app);
  await page.click('#market-search');
  await page.type('#market-search', 'pika', { delay: 400 });
  await page.type('#market-search', 'chu');
  await page.waitForTimeout(500);
  assert.equal(await page.locator('#market-recent').isVisible(), false, 'hidden while there is text in the box');
  await page.press('#market-search', 'Enter');
  await page.click('#market-clear');
  await page.click('#market-search');
  assert.deepEqual(await page.locator('#market-recent [data-q]').allTextContents(), ['pikachu'], 'only the finished search is saved');
  await page.reload({ waitUntil: 'load' });
  await page.click('#market-search');
  await page.click('#market-recent [data-q]');
  assert.equal(await page.inputValue('#market-search'), 'pikachu');
  await page.click('#market-clear');
  await page.click('#market-search');
  await page.click('#market-recent [data-clear]');
  assert.equal(await page.locator('#market-recent').isVisible(), false);
  assert.deepEqual(page.errors, []);
});
