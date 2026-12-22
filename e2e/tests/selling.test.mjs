// Selling, cart and orders show their state with chips, trackers and marked boxes instead of sentences.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const PHONE = { width: 340, height: 720 };
const DAY = 86400;
const now = Math.floor(Date.now() / 1000);
const seller = { legalName: 'Test Person', phone: '5551234567', address: { line1: '1 Road', line2: '', city: 'Austin', region: 'TX', postal: '78701', country: 'US' }, payout: { kind: 'venmo', ref: '5551234567' }, stripe: null, ready: false };
const group = (over) => ({ id: 'g1', seller: 'bob', status: 'shipped', hold: false, disputed: false, trackingNumber: '', trackingMode: 'manual', shippingCents: 400, payoutCents: 2650, shipMode: 'flat', lines: [{ name: 'Lightning Bolt', qty: 2, priceCents: 1250, condition: 'Near Mint', image: '' }], ...over });
const sale = (over) => group({ buyer: 'julie', paidAt: now - 5 * DAY, shipTo: { name: 'Julie', line1: '9 Lane', city: 'Austin', region: 'TX', postal: '78701' }, canShip: false, canRefund: false, payoutWait: 0, releaseAt: null, ...over });
const order = (groups) => ({ id: 'ord_1', status: 'paid', flag: '', createdAt: now - 5 * DAY, totalCents: 2900, itemsCents: 2500, shippingCents: 400, shipTo: { name: 'Julie', city: 'Austin', region: 'TX' }, groups });
const fits = (page, selector) => page.$eval(selector, (el) => el.scrollWidth <= el.clientWidth + 1);

test('seller sheet: a Private chip, errors under their box, Venmo and PayPal marked Soon, remove names the listings', async () => {
  const page = await openPage(app, {
    viewport: PHONE,
    path: '/settings/selling?web=1',
    routes: {
      '**/api/seller': { seller, payments: { stripe: true, paypal: false } },
      '**/api/shop/listings/mine': { listings: [{ status: 'active', quantity: 2 }, { status: 'active', quantity: 1 }, { status: 'sold', quantity: 0 }] },
    },
  });
  await page.click('#seller-open');
  assert.match(await page.textContent('.private-chip'), /Private/);
  assert.equal(await page.isDisabled('#seller-payout [data-value="venmo"]'), true);
  assert.match(await page.textContent('#seller-payout [data-value="paypal"]'), /Soon/);
  assert.equal(await page.getAttribute('#seller-payout [data-value="stripe"]', 'aria-selected'), 'true');
  await page.fill('#seller-city', '');
  await page.click('#seller-save');
  assert.equal(await page.getAttribute('#seller-city', 'aria-invalid'), 'true');
  assert.equal(await page.$eval('#seller-error', (el) => el.previousElementSibling.contains(document.getElementById('seller-city'))), true);
  assert.equal(await page.textContent('#seller-error'), 'Enter your city');
  assert.equal(await fits(page, '.sheet--seller'), true);
  await page.click('#seller-remove');
  assert.equal(await page.textContent('[data-role="confirm"]'), 'Remove 2 listings');
  assert.deepEqual(page.errors, []);
});

test('orders: trackers, an amber step for a hold, an expected payout date, and a report toast that only says so', async () => {
  let disputed = false;
  const page = await openPage(app, {
    viewport: PHONE,
    path: '/settings/orders?web=1',
    routes: {
      '**/api/shop/orders': (r) => r.fulfill({ json: { orders: [order([group({ disputed, hold: disputed, canDispute: !disputed })])] } }),
      '**/api/shop/orders/dispute': (r) => { disputed = true; return r.fulfill({ json: { ok: true } }); },
      '**/api/shop/sales': { sales: [sale({ id: 's1', status: 'delivered', deliveredAt: now - DAY, payoutWait: 3 * DAY }), sale({ id: 's2', hold: true })] },
    },
  });
  await page.waitForSelector('.sale');
  const first = '.sale[data-gid="s1"]';
  assert.deepEqual(await page.$$eval(`${first} .steps li`, (els) => els.map((el) => el.textContent.replace(' (done)', ''))), ['Paid', 'Shipped', 'Delivered', 'Paid out']);
  assert.match(await page.textContent(`${first} .payout-when`), /^Expected payout [A-Z][a-z]{2} \d+, \d{4}$/);
  assert.match(await page.textContent('.sale[data-gid="s2"] .steps li.is-hold'), /On hold/);
  assert.equal(await page.textContent('.sale[data-gid="s2"] .payout-when'), 'Payout on hold');
  assert.equal(await fits(page, `${first} .steps`), true);
  await page.click('[data-act="dispute"]');
  await page.click('[data-act="dispute"]');   // the second tap confirms
  await page.waitForSelector('.order-group .steps li.is-hold');
  assert.match(await page.textContent('.order-group .steps li.is-hold'), /Under review/);
  assert.match(await page.textContent('.order-group .steps-note'), /payment held/);
  assert.equal(await page.textContent('.toast'), 'Reported');
  assert.deepEqual(page.errors, []);
});

test('back from paying before the money shows: a spinner, a Confirming chip and View orders', async () => {
  const page = await openPage(app, {
    viewport: PHONE,
    path: '/?web=1&checkout=success&order=ord_abc123',
    routes: {
      '**/api/shop/orders/sync': { order: { id: 'ord_abc123', status: 'pending', totalCents: 100, groups: [] } },
      '**/api/shop/orders': { orders: [] },
      '**/api/shop/sales': { sales: [] },
    },
  });
  await page.waitForSelector('.confirm-spinner');
  assert.match(await page.textContent('.placed'), /Confirming/);
  await page.click('.placed [data-act="orders"]');
  await page.waitForSelector('#orders-root', { state: 'visible' });
  assert.deepEqual(page.errors, []);
});
