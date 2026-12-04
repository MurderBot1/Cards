import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const L = (id, name) => ({ cardId: id, name, set: 'S', number: '1', image: '', game: 'mtg' });
const offer = (id, seller, priceCents, condition) => ({ id, cardId: 'a', seller, priceCents, condition, quantity: 2, language: 'English', foil: false, note: '', sellerRating: null });
const routes = {
  '**/api/shop/cart*': { items: [], groups: [], itemsCents: 0, cardCount: 0 },
  '**/api/shop/prices*': { prices: { a: { fromCents: 100, count: 3, quantity: 6 } } },
  '**/api/shop/listings*': (r) => {
    const url = new URL(r.request().url());
    if (url.searchParams.get('cardId')) return r.fulfill({ json: { listings: [offer('1', 'Cheapo', 100, 'Heavily Played'), offer('2', 'Mid', 200, 'Lightly Played'), offer('3', 'Pricey', 300, 'Near Mint')], hasMore: false } });
    return r.fulfill({ json: { listings: [L('a', 'Forest')], hasMore: false } });
  },
};

test('the offers of a card can be ordered by condition', async () => {
  const page = await openPage(app, { routes });
  await page.waitForSelector('.market-name');
  await page.click('.market-item');
  await page.waitForSelector('.offer:not(.offer--skel)');
  const sellers = () => page.locator('.offer .offer-seller').allTextContents();
  assert.deepEqual(await sellers(), ['Cheapo', 'Mid', 'Pricey']);
  await page.selectOption('[data-role="offer-sort"]', 'condition');
  assert.deepEqual(await sellers(), ['Pricey', 'Mid', 'Cheapo']);
  assert.deepEqual(page.errors, []);
});
