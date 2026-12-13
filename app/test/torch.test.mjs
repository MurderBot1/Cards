import test from 'node:test';
import assert from 'node:assert/strict';
import { torchSupported, setTorch } from '../js/torch.js';

function fakeTrack(caps) {
  const calls = [];
  return {
    calls,
    getCapabilities: () => caps,
    applyConstraints: async (c) => { calls.push(c); },
  };
}

test('torchSupported is true only when the track reports a torch', () => {
  assert.equal(torchSupported(fakeTrack({ torch: true })), true);
  assert.equal(torchSupported(fakeTrack({})), false);
  assert.equal(torchSupported(fakeTrack({ torch: false })), false);
  assert.equal(torchSupported(null), false);
  assert.equal(torchSupported({}), false);
  assert.equal(torchSupported({ getCapabilities() { throw new Error('nope'); } }), false);
});

test('setTorch applies the advanced torch constraint and reports the result', async () => {
  const t = fakeTrack({ torch: true });
  assert.equal(await setTorch(t, true), true);
  assert.equal(await setTorch(t, false), false);
  assert.deepEqual(t.calls, [{ advanced: [{ torch: true }] }, { advanced: [{ torch: false }] }]);
});

test('setTorch does nothing, and says off, when there is no torch or the camera refuses', async () => {
  const none = fakeTrack({});
  assert.equal(await setTorch(none, true), false);
  assert.equal(none.calls.length, 0);
  const refuses = { getCapabilities: () => ({ torch: true }), applyConstraints: async () => { throw new Error('busy'); } };
  assert.equal(await setTorch(refuses, true), false);
});

import { torchAllowedOn } from '../js/torch.js';

test('the flashlight button is for the Android and iOS apps only', () => {
  assert.equal(torchAllowedOn('android'), true);
  assert.equal(torchAllowedOn('ios'), true);
  for (const p of ['windows', 'macos', 'linux', null, undefined, '']) assert.equal(torchAllowedOn(p), false);
});
