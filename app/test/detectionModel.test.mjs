import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actionLabel, detectionView, formatBytes, normalizeMode } from '../js/detectionModel.js';

const model = (over = {}) => ({ available: true, installed: false, state: 'idle', bytes: 0, total: 0, error: null, ...over });

test('only "corner" is corner detection; nothing saved yet is card detection', () => {
  assert.equal(normalizeMode('corner'), 'corner');
  for (const v of ['card', undefined, null, '', 'sideways', 5]) assert.equal(normalizeMode(v), 'card');
});

test('sizes read as KB or MB', () => {
  assert.equal(formatBytes(0), '1 KB');
  assert.equal(formatBytes(850 * 1024), '850 KB');
  assert.equal(formatBytes(12668176), '12.1 MB');
  assert.equal(formatBytes(250 * 1024 * 1024), '250 MB');
  assert.equal(formatBytes(-1), '0 KB');
  assert.equal(formatBytes('x'), '0 KB');
});

test('card detection has nothing to say about the model', () => {
  for (const m of [model(), model({ installed: true }), model({ state: 'error', error: 'HTTP 404' }), null, undefined]) {
    assert.deepEqual(detectionView('card', m), { text: '', action: null, busy: false, fraction: null });
  }
  assert.equal(detectionView(undefined, model()).text, '');
});

test('corner detection with the model in place is ready', () => {
  const v = detectionView('corner', model({ installed: true }));
  assert.equal(v.text, 'Corner model ready.');
  assert.equal(v.action, null);
  assert.equal(v.busy, false);
});

test('while it downloads: progress, no button', () => {
  const v = detectionView('corner', model({ state: 'downloading', bytes: 6 * 1024 * 1024, total: 12 * 1024 * 1024 }));
  assert.equal(v.text, 'Downloading the corner model… 6.0 MB of 12.0 MB');
  assert.equal(v.busy, true);
  assert.equal(v.action, null);
  assert.equal(v.fraction, 0.5);
  // size not known yet
  const early = detectionView('corner', model({ state: 'downloading', bytes: 0, total: 0 }));
  assert.equal(early.text, 'Downloading the corner model… 1 KB');
  assert.equal(early.fraction, null);
  assert.equal(early.busy, true);
});

test('a failed download says why, keeps card detection, and offers another try', () => {
  const v = detectionView('corner', model({ state: 'error', error: 'could not download corner_detector.onnx (HTTP 404)' }));
  assert.match(v.text, /Couldn't download the corner model \(could not download corner_detector\.onnx \(HTTP 404\)\)\./);
  assert.match(v.text, /Card detection is used until/);
  assert.equal(v.action, 'retry');
  assert.equal(detectionView('corner', model({ state: 'error' })).text.includes('()'), false);
});

test('not downloaded yet: say so and offer the download', () => {
  const v = detectionView('corner', model());
  assert.match(v.text, /isn't downloaded yet/);
  assert.equal(v.action, 'download');
});

test('a build that cannot download says that instead of offering a button', () => {
  const v = detectionView('corner', model({ available: false }));
  assert.match(v.text, /can't download the corner model/);
  assert.equal(v.action, null);
  // ...unless the model is already there (put in the data directory by hand): then it is just ready
  assert.equal(detectionView('corner', model({ available: false, installed: true })).text, 'Corner model ready.');
});

test('the status is not known yet (the request is still out): show nothing', () => {
  assert.equal(detectionView('corner', null).text, '');
});

test('button labels', () => {
  assert.equal(actionLabel('retry'), 'Try again');
  assert.equal(actionLabel('download'), 'Download model');
  assert.equal(actionLabel(null), '');
});
