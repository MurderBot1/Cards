import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a deck tile names its format', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    await api.createCollection('Burn', 'deck', { game: 'mtg', format: 'modern' });
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  if (!(await page.isVisible('.collection-card:has-text("Burn")'))) await page.click('#list-section-deck');
  assert.match(await page.textContent('.collection-card:has-text("Burn") .tile-meta'), /^Modern · 0 cards/);
  assert.deepEqual(page.errors, []);
});
