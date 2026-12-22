import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('Trade extras lists spare copies and puts them on the tradelist', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Binder', 'collection');
    await api.addCardToCollection(c.id, { id: 'b1', name: 'Lightning Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 6 });
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  await page.click('#trade-extras-btn');
  await page.waitForSelector('.extras-row');
  assert.match(await page.textContent('.extras-row'), /Lightning Bolt.*\+2.*2 spare \(have 6, keep 4\)/);
  assert.equal(await page.locator('.extras-row .pip').count(), 4, 'a dot for each copy kept');
  assert.equal(await page.locator('.sheet-body .stat-tile').count(), 2);
  await page.click('#extras-to-tradelist');
  await page.waitForSelector('.extras-row', { state: 'detached' });
  const traded = await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const list = (await api.getCollections()).find((c) => c.kind === 'tradelist');
    return list ? list.cards.map((c) => [c.name, c.quantity]) : null;
  });
  assert.deepEqual(traded, [['Lightning Bolt', 2]]);
  assert.deepEqual(page.errors, []);
});
