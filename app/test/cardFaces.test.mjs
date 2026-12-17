import test from 'node:test';
import assert from 'node:assert/strict';
import { backImageFor, flipLabel, faceImage, forgetBackImages } from '../js/cardFaces.js';

const dfc = { game: 'mtg', uid: 'mtg-abc', image: 'https://x/front.jpg' };

test('a card with a back picture gives its URL, and asks once', async () => {
  forgetBackImages();
  let calls = 0;
  const fetchBack = async (uid) => { calls++; assert.equal(uid, 'mtg-abc'); return { image: 'https://x/back.jpg' }; };
  assert.equal(await backImageFor(dfc, fetchBack), 'https://x/back.jpg');
  assert.equal(await backImageFor(dfc, fetchBack), 'https://x/back.jpg');
  assert.equal(calls, 1);
});

test('single-faced answers are remembered too, and cards that cannot have a back never ask', async () => {
  forgetBackImages();
  let calls = 0;
  const fetchBack = async () => { calls++; return { image: '' }; };
  assert.equal(await backImageFor({ game: 'mtg', uid: 'mtg-one' }, fetchBack), '');
  assert.equal(await backImageFor({ game: 'mtg', uid: 'mtg-one' }, fetchBack), '');
  assert.equal(calls, 1);
  assert.equal(await backImageFor({ game: 'pokemon', uid: 'pkm-1' }, fetchBack), '');
  assert.equal(await backImageFor({ game: 'mtg' }, fetchBack), '');   // never picked from the catalog: no id
  assert.equal(await backImageFor(null, fetchBack), '');
  assert.equal(calls, 1);
});

test('a failed lookup shows nothing and is tried again next time; only https pictures are used', async () => {
  forgetBackImages();
  let fail = true;
  const fetchBack = async () => { if (fail) throw new Error('offline'); return { image: 'https://x/back.jpg' }; };
  assert.equal(await backImageFor(dfc, fetchBack), '');
  fail = false;
  assert.equal(await backImageFor(dfc, fetchBack), 'https://x/back.jpg');
  forgetBackImages();
  assert.equal(await backImageFor(dfc, async () => ({ image: 'javascript:alert(1)' })), '');
});

test('the flip button label and the picture shown', () => {
  assert.equal(flipLabel(false), 'Flip card');
  assert.equal(flipLabel(true), 'Show front');
  assert.equal(faceImage(dfc, 'https://x/back.jpg', false), 'https://x/front.jpg');
  assert.equal(faceImage(dfc, 'https://x/back.jpg', true), 'https://x/back.jpg');
  assert.equal(faceImage(dfc, '', true), 'https://x/front.jpg');
});
