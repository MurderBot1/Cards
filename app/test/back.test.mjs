import assert from 'node:assert/strict';
import test from 'node:test';
import { topLayer } from '../js/back.js';

const el = (extra = {}) => ({ isConnected: true, offsetParent: {}, classList: { contains: () => false }, ...extra });
// a page holding just the named things, found by the first part of the selector that asks for them
const page = (things) => {
  const find = (sel) => things[sel.split(':')[0]];
  return { querySelector: (sel) => find(sel) || null, querySelectorAll: (sel) => find(sel) || [], getElementById: () => null };
};

test('the thing on top is picked first: picture, then sheet, then menu, then select mode', () => {
  const zoom = el(); const below = el(); const sheet = el(); const menu = el(); const select = el();
  const all = { '.image-zoom': zoom, '.overlay': [below, sheet], '.more-menu': menu, '#select-bar': select };
  assert.equal(topLayer(page(all)).el, zoom);
  delete all['.image-zoom'];
  assert.equal(topLayer(page(all)).el, sheet);
  delete all['.overlay'];
  assert.equal(topLayer(page(all)).el, menu);
  delete all['.more-menu'];
  assert.equal(topLayer(page(all)).el, select);
  delete all['#select-bar'];
  assert.equal(topLayer(page(all)), null);
});

test('a menu or select bar on a page that is not on show is not on top', () => {
  assert.equal(topLayer(page({ '.more-menu': el({ offsetParent: null }), '#select-bar': el({ offsetParent: null }) })), null);
});

test("the scan screen's open list closes before the screen", () => {
  const list = el();
  assert.equal(topLayer(page({ '.overlay': [el({ id: 'modal-scan' })], '.scan-session-backdrop': list })).el, list);
});
