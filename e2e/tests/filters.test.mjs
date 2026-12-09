import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const L = (id, name, game) => ({ cardId: id, name, set: 'S', number: '1', image: '', game });
const routes = {
  '**/api/shop/listings*': { listings: [L('a', 'Forest', 'mtg'), L('b', 'Bulbasaur', 'pokemon'), L('c', 'Elf', 'mtg')], hasMore: false },
  '**/api/shop/prices*': { prices: { a: { fromCents: 500, count: 2 }, b: { fromCents: 100, count: 1 } } },
};

test('the shop filters by game, for sale and sort, and clears', async () => {
  const page = await openPage(app, { routes });
  const names = () => page.$$eval('.market-name', (els) => els.map((e) => e.textContent));
  await page.waitForSelector('.market-name');
  assert.deepEqual((await names()).sort(), ['Bulbasaur', 'Elf', 'Forest']);

  await page.selectOption("#market-game", "mtg");
  assert.deepEqual((await names()).sort(), ['Elf', 'Forest']);
  await page.click('#market-more'); await page.click('#market-forsale');
  assert.deepEqual(await names(), ['Forest'], 'Elf has no sellers');

  await page.click('#market-clearfilters');
  assert.deepEqual((await names()).sort(), ['Bulbasaur', 'Elf', 'Forest']);

  await page.selectOption("#market-game", "yugioh");
  assert.equal(await page.textContent('#market-empty-title'), 'Nothing matches');
  assert.deepEqual(page.errors, []);
});
