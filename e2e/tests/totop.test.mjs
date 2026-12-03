import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const many = Array.from({ length: 80 }, (_, i) => ({ cardId: `c${i}`, name: `Card ${i}`, set: 'S', number: String(i), image: '', game: 'mtg' }));
const routes = {
  '**/api/shop/cart*': { items: [], groups: [], itemsCents: 0, cardCount: 0 },
  '**/api/shop/prices*': { prices: {} },
  '**/api/shop/listings*': { listings: many, hasMore: false },
};

test('a long list of results gets a back to the top button', async () => {
  const page = await openPage(app, { routes });
  await page.waitForSelector('.market-item');
  assert.equal(await page.locator('#shop-to-top').isVisible(), false);
  await page.evaluate(() => { document.getElementById('view-root').scrollTop = 2000; });
  await page.waitForSelector('#shop-to-top:not(.hidden)');
  await page.click('#shop-to-top');
  await page.waitForFunction(() => document.getElementById('view-root').scrollTop === 0);
  await page.waitForSelector('#shop-to-top', { state: 'hidden' });
  assert.deepEqual(page.errors, []);
});
