import assert from 'node:assert/strict';
import test from 'node:test';
import { settleSheet } from '../js/scanSheet.js';

test('a released drag opens the sheet past halfway, or on a fast flick up', () => {
  // offset = how far down from fully open (0 = open, max = closed)
  assert.equal(settleSheet({ offset: 100, max: 400 }), true, 'closer to open than to closed');
  assert.equal(settleSheet({ offset: 300, max: 400 }), false, 'closer to closed');
  assert.equal(settleSheet({ offset: 200, max: 400 }), false, 'exactly halfway stays closed');
  assert.equal(settleSheet({ offset: 390, max: 400, velocity: -0.8 }), true, 'a fast flick up opens it from anywhere');
  assert.equal(settleSheet({ offset: 10, max: 400, velocity: 0.8 }), false, 'a fast flick down closes it from anywhere');
  assert.equal(settleSheet({ offset: 10, max: 400, velocity: -0.1 }), true, 'a slow drag goes by position');
});

test('a sheet with nowhere to go stays closed', () => {
  assert.equal(settleSheet({ offset: 0, max: 0 }), false);
  assert.equal(settleSheet({ offset: 0, max: -5, velocity: -2 }), false);
});
