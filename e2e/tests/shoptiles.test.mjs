import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const many = Array.from({ length: 6 }, (_, i) => ({ cardId: `c${i}`, name: `Card ${i}`, set: 'S', number: String(i), image: '', game: 'mtg' }));
const routes = {
  '**/api/shop/cart*': { items: [], groups: [], itemsCents: 0, cardCount: 0 },
  '**/api/shop/prices*': { prices: {} },
  '**/api/shop/listings*': { listings: many, hasMore: false },
};

test('Small shop tiles put more cards in a row and are remembered', async () => {
  const page = await openPage(app, { routes });
  await page.waitForSelector('.market-item');
  const across = () => page.evaluate(() => {
    const tops = [...document.querySelectorAll('.market-item')].map((el) => Math.round(el.getBoundingClientRect().top));
    return tops.filter((t) => t === tops[0]).length;
  });
  const before = await across();
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.settings-row[data-section="appearance"]');
  await page.click('#shop-tiles button[data-value="small"]');
  await page.click('.tab-btn[data-tab="shop"]');
  await page.waitForSelector('.market-item');
  assert.ok(await across() > before, 'more tiles in a row');
  await page.reload({ waitUntil: 'load' });
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-shop-tiles')), 'small');
  assert.deepEqual(page.errors, []);
});
