import assert from 'node:assert/strict';
import test from 'node:test';
import { lastGame, setLastGame } from '../js/lastGame.js';
import { keepAwake } from '../js/wakeLock.js';

test('the scan and search games are remembered separately, and an unknown value is ignored', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.equal(lastGame('scan'), 'mtg');
  setLastGame('scan', 'pokemon');
  setLastGame('search', 'chess');
  assert.equal(lastGame('scan'), 'pokemon');
  assert.equal(lastGame('search'), 'mtg');
  delete globalThis.localStorage;
  assert.equal(lastGame('scan'), 'mtg');
});

test('the screen lock is taken once, given back, and taken again after the app was hidden', async () => {
  const taken = [];
  const listeners = [];
  globalThis.document = { visibilityState: 'visible', addEventListener: (type, fn) => listeners.push(fn) };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { wakeLock: { request: async () => { const lock = { released: false, addEventListener(t, fn) { this.onrelease = fn; }, release: async () => { lock.released = true; lock.onrelease(); } }; taken.push(lock); return lock; } } },
  });
  const tick = () => new Promise((r) => setImmediate(r));
  keepAwake(true); await tick();
  keepAwake(true); await tick();
  assert.equal(taken.length, 1);
  taken[0].release(); await tick();   // the browser drops it when the page is hidden
  listeners.forEach((fn) => fn()); await tick();
  assert.equal(taken.length, 2);
  keepAwake(false);
  assert.equal(taken[1].released, true);
  listeners.forEach((fn) => fn()); await tick();
  assert.equal(taken.length, 2);
});
