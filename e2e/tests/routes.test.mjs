import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const here = (page) => new URL(page.url()).pathname;

test('the address follows the page, and a reload opens the same place', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.waitForFunction(() => location.pathname === '/shop');   // the first page is tidied to /shop

  const id = await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    return (await api.createCollection('Burn', 'deck', { game: 'mtg', format: 'modern' })).id;
  });
  await page.reload({ waitUntil: 'load' });

  await page.click('.tab-btn[data-tab="collection"]');
  await page.waitForFunction(() => location.pathname === '/collection');
  await page.click('.collection-card:has-text("Burn")');
  await page.waitForFunction((p) => location.pathname === p, `/collection/deck/${id}`);

  // a reload on the deck opens the deck
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#subview-collection-detail:not(.hidden)');
  assert.equal(here(page), `/collection/deck/${id}`);
  assert.match(await page.textContent('#header-title'), /Burn/);

  // back goes to the lists, back again to the Shop
  await page.goBack();
  await page.waitForSelector('#subview-collection-list:not(.hidden)');
  assert.equal(here(page), '/collection');

  await page.click('.tab-btn[data-tab="settings"]');
  await page.waitForFunction(() => location.pathname.startsWith('/settings'));
  await page.click('.settings-row[data-section="appearance"]');
  await page.waitForFunction(() => location.pathname === '/settings/appearance');
  await page.reload({ waitUntil: 'load' });
  assert.equal(await page.locator('#view-settings .settings-group[data-section="appearance"].is-open').count(), 1);
  assert.equal(here(page), '/settings/appearance');
  assert.deepEqual(page.errors, []);
});

test('a list that is gone opens the Collection tab, and an unknown address the Shop', async () => {
  const gone = await openPage(app, { signedIn: false, path: '/collection/deck/nope?web=1' });
  await gone.waitForFunction(() => location.pathname === '/collection');
  const odd = await openPage(app, { signedIn: false, path: '/whatever?web=1' });
  await odd.waitForFunction(() => location.pathname === '/shop');
});
