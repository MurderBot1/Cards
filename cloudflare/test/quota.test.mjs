// Cloud sync storage: a cap on one request, on one list after merging, and on the whole account.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderSharePage, MAX_PAGE_ROWS } from '../src/share.js';
import { MAX_ACCOUNT_BYTES, MAX_ACCOUNT_DOCS, MAX_REQUEST_BYTES } from '../src/sync.js';
import { createShop } from './helpers/shopKit.mjs';

const card = (id, name = 'Bolt') => ({ id, name, game: 'mtg', quantity: 1, updated: 2 });
const list = (id, cards = []) => ({ id, name: id, updated: 2, cards, tomb: {} });
const rows = (shop) => shop.DB.sql('SELECT COUNT(*) AS n FROM sync_docs')[0].n;
const sync = (shop, collections, deleted) => shop.call('POST', '/api/sync', { cursor: 0, collections, deleted });

test('a request over the size cap is refused', async () => {
  const shop = await createShop();
  const res = await shop.call('POST', '/api/sync', ' '.repeat(MAX_REQUEST_BYTES + 1), 'julie', { 'Content-Type': 'application/json' });
  assert.equal(res.status, 413);
});

test('size is counted in bytes, and again after two copies merge', async () => {
  const shop = await createShop();
  // three-byte letters: under the cap counted as characters, over it as bytes
  const wide = (prefix, n) => Array.from({ length: n }, (_, i) => card(`${prefix}${i}`, '\u3042'.repeat(300)));
  assert.equal((await sync(shop, [list('a', wide('x', 1700))])).status, 413);
  assert.equal((await sync(shop, [list('a', wide('x', 900))])).status, 200);
  assert.equal((await sync(shop, [list('a', wide('y', 900))])).status, 413);
});

test('an account has a limit on bytes and on lists, and can still delete when over it', async () => {
  const shop = await createShop();
  const filler = JSON.stringify({ id: 'big', name: 'big', updated: 1, cards: [], tomb: {} }).padEnd(MAX_ACCOUNT_BYTES);
  shop.DB.sql('INSERT INTO sync_docs (user_id, id, doc, server_updated) VALUES (1, ?, ?, 1)', 'big', filler);
  assert.equal((await sync(shop, [list('new')])).status, 413);
  assert.equal(rows(shop), 1);
  assert.equal((await sync(shop, [], [{ id: 'big', at: 5 }])).status, 200);
  assert.equal((await sync(shop, [list('new')])).status, 200);
  for (let i = rows(shop); i < MAX_ACCOUNT_DOCS; i++) shop.DB.sql('INSERT INTO sync_docs (user_id, id, doc, server_updated) VALUES (1, ?, ?, 1)', `d${i}`, '{}');
  assert.equal((await sync(shop, [list('one-too-many')])).status, 413);
});

test('a public page shows a bounded number of rows', () => {
  const doc = list('a', Array.from({ length: MAX_PAGE_ROWS + 5 }, (_, i) => card(`c${i}`)));
  return renderSharePage(doc).text().then((html) => {
    assert.equal(html.split('<li>').length - 1, MAX_PAGE_ROWS);
    assert.match(html, /5 more not shown/);
  });
});
