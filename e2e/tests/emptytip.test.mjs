import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const open = async (page, name, kind) => {
  if (!(await page.isVisible(`.collection-card:has-text("${name}")`))) await page.click(`#list-section-${kind}`);
  await page.click(`.collection-card:has-text("${name}")`);
  await page.waitForSelector('#collection-detail-empty:not(.hidden)');
};

test('empty lists offer buttons that fit their kind, on a narrow phone', async () => {
  const page = await openPage(app, { signedIn: false, viewport: { width: 320, height: 640 } });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    await api.createCollection('Box', 'collection');
    await api.createCollection('Trades', 'tradelist');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await open(page, 'Box', 'collection');
  assert.equal(await page.isVisible('#empty-search-btn'), true);
  assert.equal(await page.isVisible('#empty-scan-btn'), false, 'the website has no camera');
  assert.equal(await page.isVisible('#empty-add-btn'), false);
  await page.click('#empty-search-btn');
  await page.waitForSelector('#modal-search:not(.hidden)');
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  if (!(await page.isVisible('#empty-add-btn'))) await open(page, 'Trades', 'tradelist');
  await page.click('#empty-extras-btn');
  assert.match(await page.textContent('.sheet-body'), /Nothing spare/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(page.errors, []);
});

test('the tick button is pointed out once, after a deck gets its first card', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    await api.createCollection('Empty', 'deck', { game: 'mtg', format: 'modern' });
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await open(page, 'Empty', 'deck');
  assert.equal(await page.isVisible('#own-check-tip'), false);
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const deck = (await api.getCollections()).find((c) => c.name === 'Empty');
    await api.addCardToCollection(deck.id, { id: 'b1', name: 'Lightning Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 1 });
    window.dispatchEvent(new Event('binder:collections-changed'));
  });
  await page.waitForSelector('#own-check-tip', { state: 'visible' });
  await page.click('#own-check-tip');
  assert.equal(await page.isVisible('#own-check-tip'), false);
  assert.equal(await page.evaluate(() => localStorage.getItem('binder_tick_tip_seen')), '1');
  assert.deepEqual(page.errors, []);
});
