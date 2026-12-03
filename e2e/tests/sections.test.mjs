import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('the Collection tab has a section per kind of list that opens and closes', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    await api.createCollection('Modern Staples', 'collection');
    await api.createCollection('Burn', 'deck', { game: 'mtg', format: 'modern' });
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');

  const names = await page.locator('.list-section-name').allTextContents();
  assert.deepEqual(names, ['Collections', 'Decks', 'Tradelist', 'Wishlist']);
  await page.screenshot({ path: process.env.SECTIONS_SHOT || '/dev/null', type: 'png' }).catch(() => {});

  assert.equal(await page.locator('.collection-card:has-text("Burn")').isVisible(), true, 'decks start open');
  await page.click('#list-section-deck');
  assert.equal(await page.getAttribute('#list-section-deck', 'aria-expanded'), 'false');
  assert.equal(await page.locator('.collection-card:has-text("Burn")').isVisible(), false, 'closing hides its lists');
  assert.equal(await page.locator('.collection-card:has-text("Modern Staples")').isVisible(), true, 'other sections stay as they were');
  await page.click('#list-section-deck');
  assert.equal(await page.locator('.collection-card:has-text("Burn")').isVisible(), true);

  // the single lists open from their own section
  await page.click('#list-section-wishlist');
  await page.click('[data-kind="wishlist"] .collection-card--new');
  await page.waitForSelector('#subview-collection-detail:not(.hidden)');
});
