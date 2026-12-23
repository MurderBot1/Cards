import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const here = (page) => new URL(page.url()).pathname;
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 5000 });
const noSheet = (page) => until(page, () => !document.querySelector('.overlay:not(.hidden), .image-zoom'));
const shown = (page, selector) => page.isVisible(selector);

/** The web app with one binder holding one card, opened by clicking (so /shop, /collection and the list are in the history). */
async function inList(options) {
  const page = await openPage(app, { signedIn: false, ...options });
  await until(page, () => location.pathname === '/shop');
  const id = await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const list = await api.createCollection('Back', 'collection');
    await api.addCardsToCollection(list.id, [{ uid: 'mtg:1', game: 'mtg', name: 'Bolt', quantity: 1 }]);
    return list.id;
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Back")');
  await until(page, (p) => location.pathname === p, `/collection/collection/${id}`);
  return { page, path: `/collection/collection/${id}` };
}

test('browser Back closes the card sheet first, then leaves the list', async () => {
  const { page, path } = await inList();
  await page.click('.card-row');
  await page.waitForSelector('#modal-card-detail:not(.hidden)');
  await page.goBack();
  await noSheet(page);
  assert.equal(here(page), path);
  assert.equal(await shown(page, '#fab-add-card'), true);
  await page.goBack();
  await page.waitForSelector('#subview-collection-list:not(.hidden)');
  assert.equal(here(page), '/collection');
  assert.deepEqual(page.errors, []);
});

test('a sheet closed with its button leaves no dead Back press behind', async () => {
  const { page, path } = await inList();
  await page.click('.card-row');
  await page.click('#card-detail-close');
  await noSheet(page);
  await page.goBack();
  await page.waitForSelector('#subview-collection-list:not(.hidden)');
  assert.equal(here(page), '/collection');

  // and going somewhere else after that takes the guard's place
  await page.click('.collection-card:has-text("Back")');
  await page.click('.card-row');
  await page.click('#card-detail-close');
  await noSheet(page);
  await page.click('.tab-btn[data-tab="settings"]');
  await until(page, () => location.pathname.startsWith('/settings'));
  await page.goBack();
  await until(page, (p) => location.pathname === p, path);
  assert.deepEqual(page.errors, []);
});

test('Back closes stacked things one at a time: picture, move sheet, menu, select mode', async () => {
  const { page, path } = await inList();
  await page.click('.card-row');
  await page.click('#card-detail-move-btn').catch(() => {});
  await page.evaluate(async () => {
    const { openSheet } = await import('/js/sheet.js');
    openSheet({ title: 'One' });
    openSheet({ title: 'Two' });
  });
  const open = () => page.locator('.overlay:not(.hidden):not(.is-closing)').count();
  let count = await open();
  assert.ok(count >= 3);
  while (count) {
    await page.goBack();
    await until(page, (n) => document.querySelectorAll('.overlay:not(.hidden):not(.is-closing)').length === n, count - 1);
    count -= 1;
  }
  await page.click('#more-btn');
  await page.goBack();
  await until(page, () => document.getElementById('more-menu').classList.contains('hidden'));
  await page.click('#more-btn');
  await page.click('#select-cards-btn');
  await page.waitForSelector('#select-bar:not(.hidden)');
  await page.goBack();
  await until(page, () => document.getElementById('select-bar').classList.contains('hidden'));
  assert.equal(here(page), path);
  await page.goBack();
  await page.waitForSelector('#subview-collection-list:not(.hidden)');
  assert.deepEqual(page.errors, []);
});

test('Back on a sheet opened on the first page stays on the site', async () => {
  const page = await openPage(app, { signedIn: false });
  await until(page, () => location.pathname === '/shop');
  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.keyboard.press('?');
  await page.waitForSelector('.overlay .shortcut-list');
  await page.goBack();
  await noSheet(page);
  assert.equal(here(page), '/shop');
  assert.deepEqual(page.errors, []);
});

for (const motion of ['no-preference', 'reduce']) {
  test(`Escape does one step per press (motion: ${motion})`, async () => {
    const { page } = await inList();
    await page.emulateMedia({ reducedMotion: motion });
    await page.evaluate(async () => {
      const { openSheet } = await import('/js/sheet.js');
      openSheet({ title: 'One' });
      openSheet({ title: 'Two' });
    });
    for (const left of [1, 0]) {
      await page.keyboard.press('Escape');
      await until(page, (n) => document.querySelectorAll('.overlay:not(.hidden):not(.is-closing)').length === n, left);
      assert.equal(await shown(page, '#fab-add-card'), true);
    }
    await page.click('#more-btn');
    await page.keyboard.press('Escape');
    await until(page, () => document.getElementById('more-menu').classList.contains('hidden'));
    assert.equal(await shown(page, '#fab-add-card'), true, 'closing the menu was the whole step');
    await page.click('#more-btn');
    await page.click('#select-cards-btn');
    await page.keyboard.press('Escape');
    await until(page, () => document.getElementById('select-bar').classList.contains('hidden'));
    assert.equal(await shown(page, '#fab-add-card'), true);
    await page.keyboard.press('Escape');
    await until(page, () => document.getElementById('fab-add-card').classList.contains('hidden'));
    assert.deepEqual(page.errors, []);
  });
}

test('the apps (no web history): binderBack closes, leaves the page, then says there is nothing left', async () => {
  const page = await openPage(app, { signedIn: false, path: '/', routes: { '**/api/collections': [] } });
  await until(page, () => typeof window.binderBack === 'function');
  const press = () => page.evaluate(() => window.binderBack());
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.settings-row[data-section="appearance"]');
  await page.evaluate(() => {
    const scan = document.getElementById('modal-scan');
    scan.classList.remove('hidden');
    window.scanClosed = 0;
    document.getElementById('scan-modal-back').addEventListener('click', () => { window.scanClosed += 1; });
  });
  assert.equal(await press(), true);
  assert.equal(await page.evaluate(() => window.scanClosed), 1, 'the scanner closed through its own button');
  assert.equal(await press(), true);
  assert.equal(await page.locator('#view-settings .settings-group.is-open').count(), 0);
  assert.equal(await press(), false);
});
