import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const routes = {
  '**/api/shop/prices*': { prices: { cat1: { fromCents: 150, count: 2, quantity: 3 } } },
  '**/api/shop/listings*': { listings: [], hasMore: false },
  '**/api/shop/cart*': { items: [], groups: [], itemsCents: 0, cardCount: 0 },
};

test('a wishlist marks the cards a seller has, with the lowest price', async () => {
  const page = await openPage(app, { signedIn: false, routes });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const w = await api.createCollection('Wants', 'wishlist');
    const card = (name, uid) => ({ name, uid, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1 });
    await api.addCardsToCollection(w.id, [card('Available', 'cat1'), card('Nowhere', 'cat2')]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  if (!(await page.isVisible('.collection-card:has-text("Wants")'))) await page.click('#list-section-wishlist');
  await page.click('.collection-card:has-text("Wants")');
  await page.waitForSelector('.stock-badge');
  assert.equal(await page.locator('.stock-badge').count(), 1);
  assert.match(await page.textContent('.card-row:has-text("Available") .stock-badge'), /In shop from .*1\.50/);
  assert.equal(await page.locator('.card-row:has-text("Nowhere") .stock-badge').count(), 0);
  assert.deepEqual(page.errors, []);
});
