// A card from a file or from sync can't carry markup or a picture from anywhere, and the page refuses inline scripts.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { CARD_IMAGE_HOSTS, cleanStoredCard, safeImage } from '../js/cardFields.js';
import { WebStore } from '../js/webstore.js';
import { cleanDoc } from '../../cloudflare/src/sync.js';

const BAD_IMAGE = 'https://x/a" onerror="alert(1)';
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const hostile = { id: 'c1', name: 'Bolt', game: 'mtg', condition: '<img src=x onerror=alert(1)>', quantity: '<img src=x onerror=alert(1)>', image: BAD_IMAGE, set: { a: 1 }, foil: 'yes' };

test('only https pictures from the card sites are kept', () => {
  assert.equal(safeImage('https://cards.scryfall.io/small/a.jpg?1'), 'https://cards.scryfall.io/small/a.jpg?1');
  for (const bad of [BAD_IMAGE, 'https://cards.scryfall.io/a" onerror="x', 'https://evil.example/a.jpg', 'https://cards.scryfall.io.evil.example/a', 'https://cards.scryfall.io@evil.example/a', 'http://cards.scryfall.io/a.jpg', 'javascript:alert(1)', 7]) {
    assert.equal(safeImage(bad), '', String(bad));
  }
});

test('a stored card is brought to its types', () => {
  assert.deepEqual(cleanStoredCard(hostile), { id: 'c1', name: 'Bolt', game: 'mtg', condition: 'Near Mint', quantity: 1, image: '' });
  assert.equal(cleanStoredCard({ name: 'x', game: '"><script>', quantity: 1 }), null);
});

test('the website store cleans what is added, synced in, and already saved', () => {
  const storage = memory();
  const store = new WebStore({ storage });
  const id = store.createCollection({ name: 'L' }).body.id;
  const added = store.addCard(id, { name: 'Bolt', game: 'mtg', image: BAD_IMAGE, set: '<b>'.repeat(100) }).body.cards[0];
  assert.equal(added.image, '');
  assert.equal(added.set.length, 100);
  store.syncApply({ collections: [{ id: 'synced', name: 'S', updated: 1, cards: [hostile] }] });
  assert.deepEqual(store.getCollection('synced').body.cards[0], cleanStoredCard(hostile));
  storage.setItem('binder_web_db_v1', JSON.stringify({ collections: [{ id: 'old', name: 'O', cards: [hostile] }] }));
  assert.equal(store.getCollection('old').body.cards[0].image, '');
});

test('the account service cleans pictures too', () => {
  const card = { ...hostile, quantity: 1 };
  assert.equal(cleanDoc({ id: 'd', name: 'D', cards: [card] }).cards[0].image, '');
});

test('the app, the service and the native store allow the same picture sites', () => {
  for (const file of ['../../cloudflare/src/sync.js', '../../native/cardstore/src/store.cpp', '../index.html']) {
    const text = read(file);
    for (const host of CARD_IMAGE_HOSTS) assert.ok(text.includes(host), `${file} lacks ${host}`);
  }
});

test('the content security policy covers the inline script and every service the app calls', () => {
  const html = read('../index.html');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)[1];
  const directive = (name) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `));
  assert.ok(!/unsafe-inline|unsafe-eval|\*/.test(directive('script-src')));
  for (const [, body] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    assert.ok(directive('script-src').includes(`'sha256-${createHash('sha256').update(body).digest('base64')}'`));
  }
  const links = /https:\/\/(?:api\.[a-z0-9.-]+|db\.ygoprodeck\.com|open\.er-api\.com|[a-z0-9.-]+\.workers\.dev)/g;
  for (const file of readdirSync(new URL('../js/', import.meta.url))) {
    for (const [origin] of read(`../js/${file}`).matchAll(links)) assert.ok(directive('connect-src').includes(origin), `${file}: ${origin}`);
  }
});

test('the list views use the escaper that handles quotes', () => {
  const source = read('../js/collections.js');
  assert.doesNotMatch(source, /function escapeHtml/);
  assert.match(source, /import \{[^}]*\bescapeHtml\b[^}]*\} from '\.\/dom\.js'/);
});
