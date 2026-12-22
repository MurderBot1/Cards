import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const cart = {
  items: [{ unavailable: false, short: false, listingId: 'l1', qty: 2, available: 4, lineCents: 2500, listing: { name: 'Lightning Bolt', condition: 'Near Mint', foil: false, set: 'LEA', number: '161', seller: 'bob', image: '' } }],
  groups: [], itemsCents: 2500, cardCount: 2,
};
const address = { name: 'Julie', line1: '1600 Pennsylvania Ave NW', line2: '', city: 'Washington', region: 'DC', postal: '20500', country: 'US' };

test('checkout: address, then the quote with shipping, then off to the payment page', async () => {
  let checkoutBody = null;
  const page = await openPage(app, {
    routes: {
      '**/api/shop/cart': cart,
      '**/api/shop/buyer': { address, methods: [], payments: { stripe: true, paypal: false } },
      '**/api/shop/checkout/quote': { groups: [{ seller: 'bob', lines: [{ qty: 2, name: 'Lightning Bolt', priceCents: 1250 }], shippingCents: 400, shippingService: 'USPS Ground', shippingMode: 'shippo' }], totalCents: 2900, problems: [] },
      '**/api/shop/checkout': (r) => { checkoutBody = r.request().postDataJSON(); return r.fulfill({ json: { url: 'https://pay.example.test/paid-stub' } }); },
      'https://pay.example.test/**': (r) => r.fulfill({ contentType: 'text/html', body: 'paid' }),
    },
  });
  await page.waitForFunction(() => document.getElementById('header-cart-count')?.textContent === '2');
  await page.click('#header-cart');
  await page.click('[data-act="checkout"]');
  await page.waitForSelector('#checkout-review');
  await page.click('#checkout-review');
  await page.waitForSelector('[data-pay="stripe"]');
  assert.match(await page.textContent('[data-pay="stripe"]'), /Pay \$29\.00 on Stripe/);
  assert.match(await page.textContent('.sheet--shop'), /USPS Ground/);
  await page.click('[data-pay="stripe"]');
  await page.waitForURL('**/paid-stub');
  assert.ok(checkoutBody, 'the checkout was asked for');
  assert.equal(checkoutBody.provider || 'stripe', 'stripe');
  assert.deepEqual(page.errors, []);
});

test('checkout problems from the quote block paying', async () => {
  const page = await openPage(app, {
    routes: {
      '**/api/shop/cart': cart,
      '**/api/shop/buyer': { address, methods: [], payments: { stripe: true, paypal: false } },
      '**/api/shop/checkout/quote': { groups: [], totalCents: 0, problems: ['Lightning Bolt is no longer available'] },
    },
  });
  await page.waitForFunction(() => document.getElementById('header-cart-count')?.textContent === '2');
  await page.click('#header-cart');
  await page.click('[data-act="checkout"]');
  await page.click('#checkout-review');
  await page.waitForSelector('[data-pay="stripe"]');
  assert.equal(await page.isDisabled('[data-pay="stripe"]'), true);
});
