import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const host = 'https://cards.scryfall.io';
const card = (id, name) => ({ id, name, game: 'mtg', set: 'M11', quantity: 1, condition: 'Near Mint', image: `${host}/small/front/${id}.jpg` });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

test('an opened card swaps in the large picture, and keeps the saved one when there is none', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.route(`${host}/**`, (r) => (r.request().url().includes('/large/front/b') ? r.abort() : r.fulfill({ body: png, contentType: 'image/png' })));
  await page.evaluate((cards) => {
    localStorage.setItem('binder_web_db_v1', JSON.stringify({ collections: [{ id: 'l1', name: 'Binder', cards }], settings: { theme: 'dark' } }));
  }, [card('a', 'Alpha'), card('b', 'Beta')]);
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Binder")');

  const src = () => page.getAttribute('#card-detail-image img', 'src');
  await page.getByText('Alpha').first().click();
  await page.waitForSelector('#card-detail-image img[src*="/large/"]');
  await page.click('#card-detail-close');
  await page.getByText('Beta').first().click();
  await page.waitForTimeout(500);
  assert.match(await src(), /\/small\/front\/b/);
  assert.deepEqual(page.errors, []);
});
