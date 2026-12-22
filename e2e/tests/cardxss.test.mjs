// A hostile card saved on the device draws as text, and the page's policy stops inline handlers.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('card fields cannot run script', async () => {
  const page = await openPage(app, { signedIn: false });
  const bad = '"><img src=x onerror="window.pwned=1">';
  await page.evaluate((text) => {
    const card = { id: 'c1', name: `Bolt ${text}`, game: 'mtg', set: text, rarity: text, condition: text, language: text, quantity: text, image: `https://x/a${text}` };
    localStorage.setItem('binder_web_db_v1', JSON.stringify({ collections: [{ id: 'l1', name: `List ${text}`, cards: [card] }] }));
  }, bad);
  await page.goto(`${app.base}/collection/binder/l1?web=1`, { waitUntil: 'load' });
  await page.reload({ waitUntil: 'load' });
  await page.locator('.tab-btn[data-tab="collection"]').click();
  if (!(await page.locator('.card-row--owned').count())) await page.locator('.collection-card').first().click();
  await page.locator('.card-row--owned').first().waitFor();
  assert.equal(await page.locator('img[onerror]').count(), 0);
  assert.equal(await page.evaluate(() => window.pwned), undefined);
  // even markup that did get in would not run
  await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<img src="data:image/gif;base64,x" onerror="window.pwned=2">'); });
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.pwned), undefined);
  assert.deepEqual(page.errors, []);
});
