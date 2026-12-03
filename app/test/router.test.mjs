import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPath, parseRoute } from '../js/router.js';

test('each address names a place in the app', () => {
  assert.deepEqual(parseRoute('/shop'), { tab: 'shop', kind: '', id: '', section: '' });
  assert.deepEqual(parseRoute('/collection'), { tab: 'collection', kind: '', id: '', section: '' });
  assert.deepEqual(parseRoute('/collection/deck/abc-1'), { tab: 'collection', kind: 'deck', id: 'abc-1', section: '' });
  assert.deepEqual(parseRoute('/settings/orders'), { tab: 'settings', kind: '', id: '', section: 'orders' });
  assert.equal(parseRoute('/cart').tab, 'cart');
});

test('an unknown address is the Shop, and a half-made list address is just the tab', () => {
  assert.equal(parseRoute('/').tab, 'shop');
  assert.equal(parseRoute('/nonsense/deck/1').tab, 'shop');
  assert.deepEqual(parseRoute('/collection/binder/1'), { tab: 'collection', kind: '', id: '', section: '' });
  assert.deepEqual(parseRoute('/collection/deck'), { tab: 'collection', kind: '', id: '', section: '' });
});

test('buildPath is the inverse of parseRoute', () => {
  for (const path of ['/shop', '/collection', '/collection/deck/abc', '/settings', '/settings/appearance', '/cart', '/collection/wishlist/wishlist']) {
    assert.equal(buildPath(parseRoute(path)), path);
  }
  assert.equal(buildPath({ tab: 'collection', kind: 'deck', id: 'a b/c' }), '/collection/deck/a%20b%2Fc');
  assert.equal(parseRoute('/collection/deck/a%20b%2Fc').id, 'a b/c');
});
