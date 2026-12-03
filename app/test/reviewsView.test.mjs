import assert from 'node:assert/strict';
import test from 'node:test';
import { ratingLabel, starsText } from '../js/reviewsView.js';

test('stars and the rating label', () => {
  assert.equal(starsText(5), '★★★★★');
  assert.equal(starsText(4.5), '★★★★★', 'rounds to the nearest star');
  assert.equal(starsText(0), '☆☆☆☆☆');
  assert.equal(starsText(undefined), '☆☆☆☆☆');
  assert.equal(ratingLabel({ average: 4.5, count: 12 }), '★ 4.5 (12)');
  assert.equal(ratingLabel({ average: 5, count: 1 }), '★ 5.0 (1)');
  assert.equal(ratingLabel(null), '');
  assert.equal(ratingLabel({ average: 0, count: 0 }), '');
});
