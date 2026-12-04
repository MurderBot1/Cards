import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

// a 1x1 picture, so no network is needed
const PIC = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

test('tapping the picture in a card sheet shows it large; Escape puts it away without closing the sheet', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async (pic) => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Art', 'collection');
    await api.addCardsToCollection(c.id, [{ name: 'Pretty', game: 'mtg', set: 'M11', rarity: 'Common', image: pic, condition: 'Near Mint', quantity: 1 }]);
  }, PIC);
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('.collection-card:has-text("Art")');
  await page.click('.card-row .card-info');
  await page.click('#card-detail-image img');
  await page.waitForSelector('.image-zoom img');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.image-zoom', { state: 'detached' });
  assert.equal(await page.isVisible('#card-detail-name'), true, 'the sheet is still open');
  await page.click('#card-detail-image img');
  await page.click('.image-zoom');
  await page.waitForSelector('.image-zoom', { state: 'detached' });
  assert.deepEqual(page.errors, []);
});
