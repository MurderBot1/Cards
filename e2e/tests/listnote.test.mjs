import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a list can carry a private note that is kept', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    await api.createCollection('Noted', 'collection');
    await api.createCollection('Plain', 'collection');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Noted")');
  assert.equal(await page.isVisible('#list-note'), false);
  await page.click('#more-btn');
  assert.equal((await page.textContent('#note-btn-label')).trim(), 'Add a note');
  await page.click('#note-btn');
  await page.fill('#list-note-input', 'For Friday');
  await page.click('#list-note-save');
  assert.equal(await page.textContent('#list-note'), 'For Friday');
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Noted")');
  assert.equal(await page.textContent('#list-note'), 'For Friday', 'kept after a reload');
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Plain")');
  assert.equal(await page.isVisible('#list-note'), false, 'another list has no note');
  assert.deepEqual(page.errors, []);
});
