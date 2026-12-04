import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const L = (id, name) => ({ cardId: id, name, set: 'S', number: '1', image: '', game: 'mtg' });
const routes = {
  '**/api/shop/listings*': { listings: [L('a', 'Forest'), L('b', 'Island')], hasMore: false },
  '**/api/shop/cart*': { cart: { items: [] }, items: [] },
  '**/api/shop/prices*': { prices: { a: { fromCents: 500, count: 1, quantity: 9 }, b: { fromCents: 100, count: 3, quantity: 40 } } },
};

test('cards whose offers were opened show up as a recently viewed strip', async () => {
  const page = await openPage(app, { routes });
  await page.waitForSelector('.market-name');
  assert.equal(await page.locator('#market-viewed').isVisible(), false);
  await page.click('.market-item:has-text("Forest")');
  await page.keyboard.press('Escape');
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.market-name');
  assert.deepEqual(await page.locator('#market-viewed .viewed-card').allTextContents(), ['Forest']);
  await page.fill('#market-search', 'zzz');
  await page.waitForTimeout(500);
  assert.equal(await page.locator('#market-viewed').isVisible(), false, 'hidden while searching');
  assert.deepEqual(page.errors, []);
});
