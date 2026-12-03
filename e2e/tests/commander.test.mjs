import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const CARDS = [
  { id: 'x1', name: "Atraxa, Praetors' Voice", set: 'C16', number: '28', rarity: 'Mythic', image: '' },
  { id: 'x2', name: 'Kenrith, the Returned King', set: 'ELD', number: '303', rarity: 'Mythic', image: '' },
];

test('a Commander deck: choose a commander from the empty slot, then change it', async () => {
  const page = await openPage(app, { signedIn: false });
  // a deck made in the browser's own store; card search answers from a fixed list
  const stubSearch = () => page.evaluate(async (cards) => {
    const { api } = await import('/js/api.js');
    api.searchCards = async (game, q) => cards.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
  }, CARDS);
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    await api.createCollection('Empty Deck', 'deck', { game: 'mtg', format: 'commander' });
  });
  await page.reload({ waitUntil: 'load' });
  await stubSearch();
  await page.click('.tab-btn[data-tab="collection"]');
  if ((await page.getAttribute('#list-section-deck', 'aria-expanded')) !== 'true') await page.click('#list-section-deck');
  await page.click('.collection-card:has-text("Empty Deck")');

  assert.equal(await page.isEnabled('.commander-slot'), true, 'the empty slot can be clicked');
  await page.click('.commander-slot');
  await page.fill('[data-role="q"]', 'atra');
  await page.click('.commander-pick-item:has-text("Atraxa")');
  await page.waitForSelector('.commander-badge');
  await page.waitForSelector('[data-role="q"]', { state: 'detached' });   // the sheet has slid away
  assert.match(await page.textContent('.card-row .card-name'), /Atraxa/);
  assert.equal(await page.locator('.commander-slot').count(), 0, 'the slot is filled');

  await page.click('.card-group-head .link-btn');   // Change
  await page.fill('[data-role="q"]', 'kenr');
  await page.click('.commander-pick-item:has-text("Kenrith")');
  await page.waitForFunction(() => [...document.querySelectorAll('.card-row')].some((r) => r.querySelector('.commander-badge') && /Kenrith/.test(r.textContent)));
  const badges = await page.locator('.commander-badge').count();
  assert.equal(badges, 1, 'only one commander');
  assert.deepEqual(page.errors, []);
});
