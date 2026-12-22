import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a tab slides in from its own side, and a closed sheet fades before it goes', async () => {
  const page = await openPage(app, { signedIn: false });
  const enter = (name) => page.evaluate((v) => document.getElementById(`view-${v}`).dataset.enter, name);
  await page.click('.tab-btn[data-tab="settings"]');
  assert.equal(await enter('settings'), 'right');
  await page.click('.tab-btn[data-tab="collection"]');
  assert.equal(await enter('collection'), 'left');

  const overlay = '#modal-new-collection';
  const display = () => page.evaluate((s) => getComputedStyle(document.querySelector(s)).display, overlay);
  await page.evaluate((s) => document.querySelector(s).classList.remove('hidden'), overlay);
  await page.waitForTimeout(400);
  // hidden, but still drawn while it leaves
  assert.equal(await page.evaluate((s) => {
    const el = document.querySelector(s);
    el.classList.add('hidden');
    return getComputedStyle(el).display;
  }, overlay), 'flex');
  await page.waitForTimeout(400);
  assert.equal(await display(), 'none');
  assert.deepEqual(page.errors, []);
});
