import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('an empty deck shows a tip written for decks', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    await api.createCollection('Empty', 'deck', { game: 'mtg', format: 'modern' });
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Empty")');
  assert.match(await page.textContent('#collection-detail-empty-text'), /marks which ones you already own/);
  assert.deepEqual(page.errors, []);
});
