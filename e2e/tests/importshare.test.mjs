import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const phone = { width: 360, height: 760 };
const shot = async (page, name) => { if (process.env.SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); } };

// a page with one list of the given kind open
async function listOpen(kind, cards = [], options = {}) {
  const page = await openPage(app, { viewport: phone, ...options });
  await page.evaluate(async ([kind, cards]) => {
    const { api } = await import('/js/api.js');
    const c = await api.createCollection('Trade binder', kind);
    if (cards.length) await api.addCardsToCollection(c.id, cards);
  }, [kind, cards]);
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  if (kind === 'wishlist') await page.click('.list-section:has-text("Wishlist")').catch(() => {});
  await page.click('.collection-card:has-text("Trade binder")');
  return page;
}
const pick = async (page, button) => { await page.click('#more-btn'); await page.click(button); };

test('a file with no name column: tap the column, then the unmatched card is listed and marked', async () => {
  const page = await listOpen('collection', [], {
    routes: { 'https://api.scryfall.com/cards/collection': { data: [] } },
  });
  await pick(page, '#import-collection-btn');
  assert.deepEqual(await page.locator('.import-apps .chip').allTextContents(), ['Moxfield', 'Deckbox', 'ManaBox', 'TCGplayer', 'Archidekt', 'Delver Lens', 'Binder', 'CSV']);
  await page.click('.import-paste summary');
  await page.fill('#import-text', 'Karte,Count\nNo Such Card,2\n');
  assert.equal(await page.textContent('#import-columns-title'), 'Tap the card name column');
  assert.equal(await page.isDisabled('#import-go'), true);
  await shot(page, 'import-columns');
  await page.click('button[aria-label="Card names are in Karte"]');
  assert.equal(await page.getAttribute('button[aria-label="Card names are in Karte"]', 'aria-pressed'), 'true');
  await page.click('#import-go');   // preview
  await page.waitForSelector('#import-result .chip--warn');
  await page.click('#import-go');   // add
  await page.waitForFunction(() => document.getElementById('import-go').textContent === 'Done');
  assert.match(await page.textContent('#import-result'), /2 cards added.*1 unmatched/);
  assert.equal(await page.isVisible('.import-unmatched'), false);
  await page.click('#import-result .chip--warn');
  assert.match(await page.textContent('.import-unmatched'), /2 × No Such Card/);
  await shot(page, 'import-result');
  await page.click('#import-go');
  await page.waitForSelector('#modal-import', { state: 'hidden' });
  assert.equal(await page.getAttribute('.card-row .unmatched-badge', 'aria-label'), 'Unmatched card');
  await shot(page, 'list-unmatched');
  assert.deepEqual(page.errors, []);
});

test('deleting a list shows what goes, and the button counts the cards', async () => {
  const page = await listOpen('collection', [
    { name: 'Sol Ring', game: 'mtg', image: 'https://cards.scryfall.io/a.jpg', quantity: 2 },
    { name: 'Counterspell', game: 'mtg', image: 'https://cards.scryfall.io/b.jpg', quantity: 1 },
  ]);
  await pick(page, '#delete-collection-btn');
  assert.equal(await page.textContent('#confirm-delete-name'), 'Trade binder');
  assert.equal(await page.textContent('#confirm-delete-count'), '3 cards');
  assert.equal(await page.locator('#confirm-delete-thumbs img').count(), 2);
  assert.equal(await page.textContent('#confirm-delete-submit'), 'Delete 3 cards');
  await shot(page, 'delete');
  await page.click('#confirm-delete-submit');
  await page.waitForSelector('#modal-confirm-delete', { state: 'hidden' });
  assert.equal(await page.locator('.collection-card:has-text("Trade binder")').count(), 0);
  assert.deepEqual(page.errors, []);
});

test('sharing says what is shared in chips, and the public page is a switch with its address', async () => {
  let published = null;
  let listId = '';
  const page = await listOpen('wishlist', [], {
    routes: {
      '**/share': (r) => r.fulfill({ json: r.request().method() === 'GET' ? { shares: [] } : {} }),
      '**/public': (r) => {
        if (r.request().method() === 'GET') return r.fulfill({ json: { public: published ? [published] : [] } });
        listId = r.request().postDataJSON().id;
        published = { kind: 'wishlist', id: listId, url: 'https://binder.example/Test-Account/wishlist' };
        return r.fulfill({ json: published });
      },
      '**/public/revoke': (r) => { published = null; return r.fulfill({ json: {} }); },
    },
  });
  await pick(page, '#share-collection-btn');
  await page.waitForFunction(() => !document.getElementById('share-public-block').classList.contains('hidden') && !document.getElementById('share-public-toggle').disabled);
  assert.deepEqual((await page.locator('#share-intro li').allTextContents()).map((t) => t.trim()), ['View only', 'No account details']);
  assert.match(await page.textContent('#share-public-block'), /Shows your username/);
  assert.match(await page.textContent('#share-public-address'), /\/Test-Account\/wishlist$/);
  const toggle = page.getByRole('switch', { name: 'Public page' });
  assert.equal(await toggle.getAttribute('aria-checked'), 'false');
  await shot(page, 'share-off');
  await toggle.click();
  await page.waitForFunction(() => document.getElementById('share-public-toggle').getAttribute('aria-checked') === 'true');
  assert.equal(await page.inputValue('#share-public-link'), 'https://binder.example/Test-Account/wishlist');
  await shot(page, 'share-on');
  await toggle.click();
  await page.waitForFunction(() => document.getElementById('share-public-toggle').getAttribute('aria-checked') === 'false');
  assert.deepEqual(page.errors, []);
});

// no camera here: draw the ring and tick the way the scanner does
test('the scan screen has a chip instead of a paragraph, and a ring and tick', async () => {
  const page = await openPage(app, { viewport: phone });
  await page.evaluate(async () => {
    document.getElementById('modal-scan').classList.remove('hidden');
    const ring = await import('/js/scanRing.js');
    ring.ringAround([{ x: 80, y: 60 }, { x: 240, y: 280 }]);
    ring.setRingProgress(2 / 3);
  });
  assert.equal((await page.textContent('.scan-auto-note')).trim(), 'Auto-add');
  assert.equal(await page.isVisible('#scan-ring'), true);
  await shot(page, 'scan-ring');
  await page.evaluate(async () => (await import('/js/scanRing.js')).showTick());
  assert.equal(await page.isVisible('#scan-tick'), true);
  await shot(page, 'scan-tick');
  await page.waitForSelector('#scan-tick', { state: 'hidden' });
  assert.deepEqual(page.errors, []);
});
