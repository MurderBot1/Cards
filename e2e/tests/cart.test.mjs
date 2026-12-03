import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const line = (qty) => ({
  unavailable: false, short: false, listingId: 'l1', qty, available: 4, lineCents: 1250 * qty,
  listing: { name: 'Lightning Bolt', condition: 'Near Mint', foil: false, set: 'LEA', number: '161', seller: 'bob', image: '' },
});

test('the cart lists its cards and offers checkout', async () => {
  let qty = 2;
  const cart = () => ({ items: qty ? [line(qty)] : [], groups: [], itemsCents: 1250 * qty, cardCount: qty });
  const page = await openPage(app, {
    routes: {
      '**/api/shop/cart': (r) => r.fulfill({ json: cart() }),
    },
  });
  await page.waitForFunction(() => document.getElementById('header-cart-count')?.textContent === '2');
  await page.click('#header-cart');
  await page.waitForSelector('.cart-line');
  assert.match(await page.textContent('.cart-line'), /Lightning Bolt/);
  assert.match(await page.textContent('.cart-title'), /2 cards/);
  assert.equal(await page.isEnabled('[data-act="checkout"]'), true);
  assert.deepEqual(page.errors, []);
});

test('an empty cart says so and offers the shop', async () => {
  const page = await openPage(app, { routes: { '**/api/shop/cart': { items: [], groups: [], itemsCents: 0, cardCount: 0 } } });
  await page.click('#header-cart');
  await page.waitForSelector('.empty-cta');
  assert.match(await page.textContent('body'), /Your cart is empty/);
});
