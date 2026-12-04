import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a card sheet links to the card on a card site', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Mine', 'collection');
    await api.addCardsToCollection(c.id, [{ name: 'Sol Ring', game: 'mtg', set: 'CMR', rarity: 'Uncommon', image: '', condition: 'Near Mint', quantity: 1 }]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.evaluate(() => { window.__opened = null; window.open = (u) => { window.__opened = u; return null; }; });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Mine")');
  await page.click('.card-row .card-info');
  assert.equal((await page.textContent('#card-detail-site')).trim(), 'See it on Scryfall');
  await page.click('#card-detail-site');
  assert.match(await page.evaluate(() => window.__opened), /^https:\/\/scryfall\.com\/search\?q=/);
  assert.deepEqual(page.errors, []);
});
