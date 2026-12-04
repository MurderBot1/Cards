import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const routes = {
  '**/api/shop/cart*': { items: [], groups: [], itemsCents: 0, cardCount: 0 },
  '**/api/shop/prices*': { prices: {} },
  '**/api/shop/listings*': { listings: [], hasMore: false },
};

test('the shop filters are still set after a reload', async () => {
  const page = await openPage(app, { routes });
  await page.click('#market-filters [data-game="pokemon"]');
  await page.click('#market-forsale');
  await page.selectOption('#market-sort', 'low');
  await page.reload({ waitUntil: 'load' });
  assert.equal(await page.locator('#market-filters [data-game="pokemon"].is-on').count(), 1);
  assert.equal(await page.getAttribute('#market-forsale', 'aria-pressed'), 'true');
  assert.equal(await page.inputValue('#market-sort'), 'low');
  await page.click('#market-clearfilters');
  await page.reload({ waitUntil: 'load' });
  assert.equal(await page.getAttribute('#market-forsale', 'aria-pressed'), 'false');
  assert.deepEqual(page.errors, []);
});
