import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const bolt = { id: '11111111-1111-1111-1111-111111111111', name: 'Lightning Bolt', set: 'm11', collector_number: '146', rarity: 'common' };

test('Enter creates a list and opens it; search shows loading, failure with Retry, none and copies; rows open by keyboard', async () => {
  let mode = 'fail';
  const page = await openPage(app, {
    signedIn: false,
    routes: {
      'https://api.scryfall.com/cards/search**': async (r) => {
        if (mode === 'fail') return r.fulfill({ status: 500, json: {} });
        const q = new URL(r.request().url()).searchParams.get('q');
        if (q === 'zzz') return r.fulfill({ status: 404, json: {} });
        await new Promise((resolve) => setTimeout(resolve, 300));
        return r.fulfill({ json: { data: [bolt] } });
      },
    },
  });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('text=New collection');
  await page.fill('#new-collection-name', 'Burn pile');
  await page.press('#new-collection-name', 'Enter');
  await page.waitForSelector('#collection-detail-empty, #subview-collection-detail:not(.hidden)');
  assert.equal(await page.textContent('#header-title'), 'Burn pile');

  await page.click('#fab-add-card');
  await page.fill('#db-search-input', 'bolt');
  await page.waitForSelector('#db-search-retry:not(.hidden)');
  assert.equal(await page.textContent('#db-search-empty-title'), 'Search failed');
  mode = 'ok';
  await page.click('#db-search-retry');
  await page.waitForSelector('.search-placeholder');
  const row = page.locator('.card-row--result');
  await row.waitFor();
  assert.equal(await row.evaluate((el) => getComputedStyle(el).borderTopWidth), '0px');
  assert.equal(await row.locator('.in-list-chip').isVisible(), false);
  await row.click();
  await row.locator('.in-list-chip:has-text("×1")').waitFor();
  await page.fill('#db-search-input', 'zzz');
  assert.equal(await page.locator('.card-row--result').count(), 0, 'old results go as soon as the query changes');
  await page.waitForSelector('#db-search-empty-title:has-text("No cards found")');
  await page.click('#search-modal-back');

  await page.focus('.card-open');
  for (const key of ['Enter', 'Space']) {
    await page.keyboard.press(key);
    await page.waitForSelector('#card-detail-prev', { state: 'visible' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('#card-detail-prev', { state: 'hidden' });
    await page.focus('.card-open');
  }

  await page.click('#more-btn');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#more-menu', { state: 'hidden' });
  assert.equal(await page.isVisible('#subview-collection-detail'), true, 'Escape closes only the menu');
  assert.deepEqual(page.errors, []);
});
