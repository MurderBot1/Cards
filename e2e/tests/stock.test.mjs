import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const L = (id, name) => ({ cardId: id, name, set: 'S', number: '1', image: '', game: 'mtg' });
const routes = {
  '**/api/shop/listings*': { listings: [L('a', 'Forest'), L('b', 'Island')], hasMore: false },
  '**/api/shop/prices*': { prices: { a: { fromCents: 500, count: 1, quantity: 2 }, b: { fromCents: 100, count: 3, quantity: 40 } } },
};

test('a card with only a few copies for sale says so', async () => {
  const page = await openPage(app, { routes });
  await page.waitForSelector('.market-name');
  const forest = await page.locator('.market-item:has-text("Forest") .market-sub').textContent();
  const island = await page.locator('.market-item:has-text("Island") .market-sub').textContent();
  assert.match(forest, /Only 2 left/);
  assert.doesNotMatch(island, /left/);
  assert.equal(await page.locator('.market-item:has-text("Forest") .low-stock').count(), 1);
  assert.deepEqual(page.errors, []);
});
