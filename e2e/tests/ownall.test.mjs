import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a deck can mark every card as owned, then clear the marks', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const d = await api.createCollection('Burn', 'deck', { game: 'mtg', format: 'modern' });
    const card = (name, quantity) => ({ name, game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity });
    await api.addCardsToCollection(d.id, [card('Bolt', 4), card('Smash', 2)]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Burn")');
  const have = () => page.locator('#collection-detail-count').textContent();
  assert.match(await have(), /have 0 of 6/);
  await page.click('#more-btn');
  assert.equal((await page.textContent('#own-all-label')).trim(), 'Mark all as owned');
  await page.click('#own-all-btn');
  await page.waitForFunction(() => document.getElementById('collection-detail-count').textContent.includes('have 6 of 6'));
  await page.click('#more-btn');
  assert.equal((await page.textContent('#own-all-label')).trim(), 'Clear owned marks');
  await page.click('#own-all-btn');
  await page.waitForFunction(() => document.getElementById('collection-detail-count').textContent.includes('have 0 of 6'));
  assert.deepEqual(page.errors, []);
});
