import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const ID = 'mtg-00000000-0000-4000-8000-000000000002';
const feed = { cardId: ID, name: 'Lightning Bolt', set: 'M11', number: '146', image: 'https://cards.scryfall.io/small/front/2.jpg', game: 'mtg' };
const offer = (id, seller, priceCents) => ({ id, cardId: ID, seller, priceCents, condition: 'Near Mint', quantity: 3, language: 'English', foil: false, note: '', sellerRating: null });
const routes = {
  '**/api/shop/cart*': { items: [], groups: [], itemsCents: 0, cardCount: 0 },
  '**/api/shop/prices*': { prices: { [ID]: { fromCents: 100, count: 2, quantity: 6 } } },
  '**/api/shop/listings*': (r) => {
    const url = new URL(r.request().url());
    return r.fulfill({ json: { listings: url.searchParams.get('cardId') ? [offer('1', 'CardKing', 100), offer('2', 'Bob', 150)] : [feed], hasMore: false } });
  },
};
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 488 680"><rect width="488" height="680" fill="#c9a24b"/></svg>';

async function open(viewport, { text = true, big = true } = {}) {
  const page = await openPage(app, { routes, viewport });
  const asked = [];
  await page.route('https://cards.scryfall.io/**', (r) => { asked.push(r.request().url()); return big || r.request().url().includes('/small/') ? r.fulfill({ contentType: 'image/svg+xml', body: svg }) : r.fulfill({ status: 404, body: '' }); });
  await page.route('https://api.scryfall.com/cards/*', (r) => (text
    ? r.fulfill({ json: { name: 'Lightning Bolt', mana_cost: '{R}', type_line: 'Instant', oracle_text: 'Lightning Bolt deals 3 damage to any target.' } })
    : r.fulfill({ status: 503, body: '' })));
  await page.route('https://svgs.scryfall.io/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: svg }));
  await page.waitForSelector('.market-name');
  await page.click('.market-item');
  await page.waitForSelector('.offer:not(.offer--skel)');
  page.asked = asked;
  return page;
}

const box = async (page, selector) => page.locator(selector).first().boundingBox();

test('the card view is big, leaves room at the sides, and shows the whole card, its text, a line, then the sellers', async () => {
  for (const viewport of [{ width: 412, height: 860 }, { width: 1280, height: 860 }]) {
    const page = await open(viewport);
    await page.waitForSelector('.offers-text:not(:has(.skeleton))');
    const sheet = await box(page, '.sheet--wide');
    const art = await box(page, '.offers-art');
    const text = await box(page, '.offers-text');
    const name = await box(page, '.offers-name');
    const rule = await box(page, '.offers-rule');
    const firstOffer = await box(page, '.offer');
    // room on both sides to click off, but most of the width used
    assert.ok(sheet.x >= 8, `room on the left (${sheet.x})`);
    assert.ok(viewport.width - (sheet.x + sheet.width) >= 8, 'room on the right');
    assert.ok(sheet.width >= Math.min(viewport.width * 0.85, 700), `the view is wide (${sheet.width})`);
    // the card is shown big and whole (5:7), not cropped
    assert.ok(Math.abs(art.height / art.width - 1.4) < 0.03, 'the whole card, in its own shape');
    assert.ok(art.width >= 130, `the card is not tiny (${art.width})`);
    assert.ok(await page.locator('.offers-art img').evaluate((img) => getComputedStyle(img).objectFit === 'contain'), 'not cropped');
    // the name, the set line and the card text are to the right of the card, in that order
    assert.ok(name.x >= art.x + art.width, 'the name is right of the card');
    assert.ok(text.x >= art.x + art.width, 'the text is right of the card');
    assert.ok(text.y > name.y + name.height, 'the text is under the name');
    // the {R} in the mana cost is the symbol's picture (its alt text is "{R}")
    assert.equal(await page.locator('.offers-text img.mana').count(), 1, 'the mana symbol is a picture');
    assert.equal(await page.locator('.offers-text img.mana').getAttribute('alt'), '{R}');
    assert.equal(await page.locator('.offers-text').textContent(), 'Lightning Bolt  \nInstant\nLightning Bolt deals 3 damage to any target.');
    assert.match(await page.locator('.offers-title .market-meta').textContent(), /Magic · M11 · 146/);
    // a line, and then the sellers
    assert.ok(rule.y >= art.y + art.height, 'the line is under the card');
    assert.ok(firstOffer.y > rule.y, 'the sellers are under the line');
    assert.deepEqual(page.errors, []);
    await page.close();
  }
});

test('the big picture is asked for, and the small one is used if there is no big one', async () => {
  const page = await open({ width: 412, height: 860 });
  await page.waitForTimeout(300);
  assert.ok(page.asked.some((u) => u.includes('/large/front/2.jpg')), 'the large picture was asked for');
  await page.close();
  const noBig = await open({ width: 412, height: 860 }, { big: false });
  await noBig.waitForFunction(() => document.querySelector('.offers-art img')?.src.includes('/small/'));
  assert.ok((await noBig.locator('.offers-art img').getAttribute('src')).includes('/small/'));
  assert.deepEqual(noBig.errors, []);
  await noBig.close();
});

test('if the card site has no text for the card the sellers still show and no empty space is left', async () => {
  const page = await open({ width: 412, height: 860 }, { text: false });
  await page.waitForFunction(() => !document.querySelector('.offers-text'));
  assert.equal(await page.locator('.offer').count(), 2);
  assert.equal(await page.locator('.offers-name').textContent(), 'Lightning Bolt');
  assert.deepEqual(page.errors, []);
});

test('a tap on the dark area beside the view closes it', async () => {
  const page = await open({ width: 1280, height: 860 });
  const sheet = await box(page, '.sheet--wide');
  await page.mouse.click(Math.round((232 + sheet.x) / 2), 400);   // between the sidebar and the view: the dark area
  await page.waitForSelector('.sheet--wide', { state: 'detached', timeout: 3000 });
  assert.deepEqual(page.errors, []);
});
