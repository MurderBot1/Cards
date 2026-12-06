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

const pikachu = { id: 'pkm-base1-58', game: 'pokemon', name: 'Pikachu', set: 'BS', number: '58', rarity: 'Common', image: '' };

test('searching the shop for a card only the slow Pokémon site has still shows it', async () => {
  const page = await openPage(app, { routes });
  await page.waitForSelector('.market-empty, #market-list', { state: 'attached' });
  await page.evaluate(async (card) => {
    const { api } = await import('/js/api.js');
    // Magic and Yu-Gi-Oh! answer at once with nothing; Pokémon takes 4 seconds, longer than the search's quick-game wait
    api.searchCards = async (game) => {
      if (game !== 'pokemon') return [];
      await new Promise((r) => setTimeout(r, 4000));
      return [card];
    };
  }, pikachu);
  await page.fill('#market-search', 'pikachu');
  await page.waitForSelector('.market-name', { timeout: 15000 });
  assert.equal((await page.locator('.market-name').first().textContent()).trim(), 'Pikachu');
  assert.deepEqual(page.errors, []);
});

test('a search that finds nothing anywhere says so', async () => {
  const page = await openPage(app, { routes });
  await page.waitForSelector('.market-empty, #market-list', { state: 'attached' });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    api.searchCards = async () => [];
  });
  await page.fill('#market-search', 'zzzzzz');
  await page.waitForSelector('#market-empty:not(.hidden)', { timeout: 10000 });
  assert.equal(await page.locator('.market-name').count(), 0);
  assert.deepEqual(page.errors, []);
});
