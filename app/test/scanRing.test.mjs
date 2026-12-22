import assert from 'node:assert/strict';
import test from 'node:test';
import { ringBox } from '../js/scanRing.js';

test('the ring sits just outside the card outline, whatever its corners', () => {
  assert.deepEqual(ringBox([{ x: 10, y: 20 }, { x: 110, y: 160 }], 8), { x: 2, y: 12, width: 116, height: 156 });
  // a card held at an angle: the box around all four corners
  assert.deepEqual(ringBox([{ x: 30, y: 10 }, { x: 90, y: 20 }, { x: 80, y: 100 }, { x: 20, y: 90 }], 0), { x: 20, y: 10, width: 70, height: 90 });
});
