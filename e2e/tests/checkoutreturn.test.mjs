// Coming back from the payment page: the address is only a claim, so the service is asked before anything is changed.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

async function returnWith(query, status) {
  const calls = [];
  const answer = (name, body) => (r) => { calls.push(name); return r.fulfill(body); };
  const found = status ? { json: { order: { id: 'ord_abc123', status, totalCents: 100, groups: [] } } } : { status: 404, json: { error: 'That order was not found' } };
  const page = await openPage(app, {
    path: `/?web=1&${query}`,
    routes: {
      '**/api/shop/cart': { items: [], groups: [], itemsCents: 0, cardCount: 0 },
      '**/api/shop/orders/sync': answer('sync', found),
      '**/api/shop/orders/abandon': answer('abandon', { json: { ok: true, order: { status: 'cancelled' } } }),
    },
  });
  await page.waitForTimeout(800);
  assert.deepEqual(page.errors, []);
  await page.context().close();
  return calls;
}

test('a cancelled payment abandons only an order that is still waiting to be paid', async () => {
  assert.deepEqual(await returnWith('checkout=cancel&order=ord_abc123', 'pending'), ['sync', 'abandon']);
  assert.deepEqual(await returnWith('checkout=cancel&order=ord_abc123', 'paid'), ['sync']);
  assert.deepEqual(await returnWith('checkout=cancel&order=ord_abc123', null), ['sync']);
});

test('a made-up result or order id is ignored', async () => {
  assert.deepEqual(await returnWith('checkout=other&order=ord_abc123', 'pending'), []);
  assert.deepEqual(await returnWith('checkout=cancel&order=../x', 'pending'), []);
});
