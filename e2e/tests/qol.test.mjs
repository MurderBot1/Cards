// Small conveniences: the share menu, Enter on a search box, the remembered game, and the short scanner text.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('the game picked for search is still picked after a reload', async () => {
  const page = await openPage(app);
  const picked = () => page.getAttribute('#search-game-picker [data-value="pokemon"]', 'aria-selected');
  await page.$eval('#search-game-picker [data-value="pokemon"]', (el) => el.click());
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#search-game-picker [data-value="pokemon"]').getAttribute('aria-selected') === 'true');
  assert.equal(await picked(), 'true');
  assert.deepEqual(page.errors, []);
});

test('Enter puts the keyboard away, and the scanner starts with short text', async () => {
  const page = await openPage(app);
  const focusedAfterEnter = await page.$eval('#db-search-input', (input) => {
    document.getElementById('modal-search').classList.remove('hidden');
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    return document.activeElement === input;
  });
  assert.equal(focusedAfterEnter, false);
  assert.equal(await page.textContent('#scan-hint'), 'Hold steady');
  assert.equal(await page.textContent('#scan-session-title'), 'No scans yet');
  assert.deepEqual(page.errors, []);
});
