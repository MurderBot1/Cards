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

test('the part of a card name that was searched for is marked', async () => {
  const page = await openPage(app, { routes });
  await page.waitForSelector('.market-empty, #market-list', { state: 'attached' });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    api.searchCards = async (game) => (game === 'mtg' ? [{ id: 'a', game: 'mtg', name: 'Lightning Bolt', set: 'M11', number: '1', rarity: 'Common', image: '' }] : []);
  });
  await page.fill('#market-search', 'bolt');
  await page.waitForSelector('.market-name mark');
  assert.deepEqual(await page.locator('.market-name mark').allTextContents(), ['Bolt']);
  assert.equal(await page.locator('.market-name').first().textContent(), 'Lightning Bolt');
  assert.deepEqual(page.errors, []);
});
