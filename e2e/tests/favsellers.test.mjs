import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const L = (id, name) => ({ cardId: id, name, set: 'S', number: '1', image: '', game: 'mtg' });
const offer = (id, seller, priceCents) => ({ id, cardId: 'a', seller, priceCents, condition: 'Near Mint', quantity: 2, language: 'English', foil: false, note: '', sellerRating: null });
const routes = {
  '**/api/shop/cart*': { items: [], groups: [], itemsCents: 0, cardCount: 0 },
  '**/api/shop/prices*': { prices: { a: { fromCents: 100, count: 3, quantity: 6 } } },
  '**/api/shop/listings*': (r) => {
    const url = new URL(r.request().url());
    if (url.searchParams.get('cardId')) return r.fulfill({ json: { listings: [offer('1', 'Cheapo', 100), offer('2', 'Mid', 200), offer('3', 'Pricey', 300)], hasMore: false } });
    return r.fulfill({ json: { listings: [L('a', 'Forest')], hasMore: false } });
  },
};

test('a starred seller comes first in the offers, and the star is kept', async () => {
  const page = await openPage(app, { routes });
  await page.waitForSelector('.market-name');
  await page.click('.market-item');
  await page.waitForSelector('.offer:not(.offer--skel)');
  const sellers = () => page.locator('.offer .offer-seller').allTextContents();
  assert.deepEqual(await sellers(), ['Cheapo', 'Mid', 'Pricey']);
  await page.locator('.offer:has-text("Pricey") [data-act="fav"]').click();
  assert.deepEqual(await sellers(), ['Pricey', 'Cheapo', 'Mid']);
  assert.equal(await page.getAttribute('.offer:first-child [data-act="fav"]', 'aria-pressed'), 'true');
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.market-name');
  await page.click('.market-item');
  await page.waitForSelector('.offer:not(.offer--skel)');
  assert.deepEqual(await sellers(), ['Pricey', 'Cheapo', 'Mid'], 'still starred after a reload');
  assert.deepEqual(page.errors, []);
});
