// Takes a picture of each page of the web app (phone and desktop) against stubbed network answers, for reviewing a pull request.
//   node screens.mjs [outputFolder]        (default: ./screens)
// Nothing here talks to a real service; card art is a drawn placeholder. The pull request workflow (.github/workflows/pr-screenshots.yml)
// runs this and attaches the pictures to the pull request.
import fs from 'node:fs';
import path from 'node:path';
import { openPage, startApp } from './harness.mjs';

const out = path.resolve(process.argv[2] || 'screens');
fs.mkdirSync(out, { recursive: true });

const SIZES = { phone: { width: 412, height: 860 }, desktop: { width: 1280, height: 860 } };

const uuid = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const card = (n, name, set, rarity) => ({ cardId: `mtg-${uuid(n)}`, name, set, number: '58', image: `https://cards.scryfall.io/small/front/${n}.jpg`, game: 'mtg', rarity });
const offer = (id, seller, priceCents, condition, extra = {}) => ({ id, cardId: `mtg-${uuid(2)}`, seller, priceCents, condition, quantity: 3, language: 'English', foil: false, note: '', sellerRating: { average: 4.8, count: 31 }, ...extra });

// a drawn card, so the pictures show a whole card and not an empty box
const cardSvg = (title) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 488 680"><rect width="488" height="680" rx="26" fill="#1b1b1f"/><rect x="22" y="22" width="444" height="636" rx="14" fill="#c9a24b"/><rect x="40" y="40" width="408" height="60" rx="8" fill="#f3e9cf"/><text x="58" y="82" font-family="sans-serif" font-size="30" font-weight="700" fill="#222">${title}</text><rect x="40" y="112" width="408" height="300" rx="6" fill="#7aa6d6"/><circle cx="244" cy="262" r="90" fill="#f5d547"/><rect x="40" y="426" width="408" height="190" rx="8" fill="#f3e9cf"/><text x="58" y="470" font-family="sans-serif" font-size="22" fill="#333">Rules text of the card.</text><rect x="40" y="624" width="120" height="22" rx="4" fill="#222"/></svg>`;

const CARD_TEXT = {
  b: { name: 'Lightning Bolt', mana_cost: '{R}', type_line: 'Instant', oracle_text: 'Lightning Bolt deals 3 damage to any target.', legalities: {} },
};

const routes = {
  '**/api/shop/cart*': { items: [], groups: [], itemsCents: 0, cardCount: 0 },
  '**/api/shop/prices*': { prices: { [`mtg-${uuid(1)}`]: { fromCents: 150, count: 3, quantity: 9 }, [`mtg-${uuid(2)}`]: { fromCents: 100, count: 3, quantity: 9 } } },
  '**/api/shop/listings*': (r) => {
    const url = new URL(r.request().url());
    if (url.searchParams.get('cardId')) {
      return r.fulfill({ json: { listings: [offer('1', 'CardKing', 100, 'Near Mint'), offer('2', 'bobs_binder', 150, 'Lightly Played', { language: 'Japanese' }), offer('3', 'foilfan', 600, 'Near Mint', { foil: true, quantity: 1, note: 'Fresh from a pack' })], hasMore: false } });
    }
    return r.fulfill({ json: { listings: [card(1, 'Sol Ring', 'CMR', 'Uncommon'), card(2, 'Lightning Bolt', 'M11', 'Common'), card(3, 'Counterspell', '2XM', 'Uncommon'), card(4, 'Llanowar Elves', 'DAR', 'Common')], hasMore: false } });
  },
};

async function openFor(app, size, extraRoutes = {}) {
  const page = await openPage(app, { routes: { ...routes, ...extraRoutes }, viewport: SIZES[size] });
  // card art and the card site answers, drawn / stubbed here
  await page.route('https://cards.scryfall.io/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: cardSvg(({ 1: 'Sol Ring', 2: 'Lightning Bolt', 3: 'Counterspell', 4: 'Llanowar Elves' })[r.request().url().split('/').pop().replace('.jpg', '')] || '') }));
  await page.route('https://api.scryfall.com/cards/*', (r) => r.fulfill({ json: CARD_TEXT.b }));
  return page;
}

async function shot(page, name, size) {
  await page.waitForTimeout(450);   // let the sheet slide in
  const file = path.join(out, `${name}-${size}.png`);
  await page.screenshot({ path: file });
  console.log(file);
}

const app = await startApp();
try {
  for (const size of Object.keys(SIZES)) {
    // the shop
    let page = await openFor(app, size);
    await page.waitForSelector('.market-name');
    await shot(page, '1-shop', size);

    // the big card view: the card, its text, then the sellers
    await page.click('.market-item:has-text("Lightning Bolt")');
    await page.waitForSelector('.offer:not(.offer--skel)', { timeout: 8000 }).catch(async (e) => { console.log(page.errors); await page.screenshot({ path: '/tmp/fail.png' }); throw e; });
    await page.waitForSelector('.offers-text:not(:has(.skeleton))');
    await shot(page, '2-big-card', size);
    await page.close();

    // the collection tab and a list
    page = await openFor(app, size);
    await page.evaluate(async () => {
      const { api } = await import('/js/api.js');
      const c = await api.createCollection('Trade binder', 'collection');
      await api.addCardsToCollection(c.id, [
        { name: 'Sol Ring', game: 'mtg', set: 'CMR', rarity: 'Uncommon', image: '', condition: 'Near Mint', quantity: 2 },
        { name: 'Lightning Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Lightly Played', quantity: 4 },
        { name: 'Counterspell', game: 'mtg', set: '2XM', rarity: 'Uncommon', image: '', condition: 'Near Mint', quantity: 1, foil: true },
      ]);
    });
    await page.reload({ waitUntil: 'load' });
    await page.click('.tab-btn[data-tab="collection"]');
    await page.waitForSelector('.collection-card');
    await shot(page, '3-collection', size);
    await page.click('.collection-card:has-text("Trade binder")');
    await page.waitForSelector('.card-row');
    await shot(page, '4-list', size);
    await page.click('.card-row .card-info');
    await shot(page, '5-card-sheet', size);
    await page.keyboard.press('Escape');

    // settings
    await page.click('.tab-btn[data-tab="settings"]');
    await shot(page, '6-settings', size);
    await page.close();
  }
} finally {
  await app.stop();
}
