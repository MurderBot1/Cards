import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { LISTING, createShop, fakeWorld } from './helpers/shopKit.mjs';
import { cleanReview, ratingOut } from '../src/reviews.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

// julie (1) bought from bob (2): an order with one group in the given state
function order(shop, id, status, extra = {}) {
  shop.DB.sql("INSERT INTO orders (id, buyer_id, status, provider, items_cents, shipping_cents, total_cents, ship_name, ship_line1, ship_city, ship_region, ship_postal, ship_country, created_at, updated_at, expires_at) VALUES (?, 1, 'paid', 'stripe', 1000, 400, 1400, 'Julie', '9 Lane', 'Austin', 'TX', '78701', 'US', 1, 1, 1)", `o_${id}`);
  shop.DB.sql("INSERT INTO order_groups (id, order_id, seller_id, status, items_cents, shipping_cents, fee_cents, card_count, ship_mode, refunded_cents, created_at, updated_at) VALUES (?, ?, 2, ?, 1000, 400, 100, 1, 'manual', ?, 1, 1)", id, `o_${id}`, status, extra.refunded || 0);
}

test('a review is a rating of 1 to 5 stars and a short comment', () => {
  assert.deepEqual(cleanReview({ rating: 5, comment: '  Fast   and well packed ' }).review, { rating: 5, comment: 'Fast and well packed' });
  for (const rating of [0, 6, 3.5, '4', undefined]) assert.match(cleanReview({ rating }).error, /1 to 5/);
  assert.equal(cleanReview({ rating: 4, comment: 'x'.repeat(900) }).review.comment.length, 500);
  assert.equal(ratingOut(4.666, 3).average, 4.7);
  assert.equal(ratingOut(0, 0), null);
});

test('the buyer reviews a delivered order once; others, undelivered orders and ones refunded before shipping cannot', async () => {
  const shop = await createShop();
  fakeWorld();
  shop.makeSeller('bob');
  order(shop, 'g1', 'delivered');
  order(shop, 'g2', 'shipped');
  order(shop, 'g3', 'refunded', { refunded: 1400 });
  const post = (groupId, who = 'julie', rating = 5) => shop.call('POST', '/api/shop/review', { groupId, rating, comment: 'great' }, who);

  assert.equal((await post('g1', null)).status, 401);
  assert.equal((await post('g1', 'carol')).status, 404, 'not their order');
  assert.equal((await post('nope')).status, 404);
  assert.equal((await post('g2')).status, 409, 'not delivered yet');
  assert.equal((await post('g3')).status, 409, 'refunded before it was sent');
  assert.equal((await post('g1', 'julie', 9)).status, 400);
  assert.equal((await post('g1')).status, 201);
  assert.equal((await post('g1')).status, 409, 'only once');

  const orders = (await shop.call('GET', '/api/shop/orders', undefined, 'julie')).data.orders;
  const group = orders.find((o) => o.id === 'o_g1').groups[0];
  assert.deepEqual([group.canReview, group.review], [false, { rating: 5, comment: 'great' }]);
  assert.equal(orders.find((o) => o.id === 'o_g2').groups[0].canReview, false);
});

test('a seller\'s reviews are public without the buyers, and their average rides on their listings', async () => {
  const shop = await createShop();
  fakeWorld();
  shop.makeSeller('bob');
  order(shop, 'g1', 'delivered');
  order(shop, 'g2', 'paid_out');
  await shop.call('POST', '/api/shop/review', { groupId: 'g1', rating: 5, comment: 'great' }, 'julie');
  await shop.call('POST', '/api/shop/review', { groupId: 'g2', rating: 4 }, 'julie');
  const reviews = await shop.call('GET', '/api/shop/seller/reviews?seller=Bob', undefined, null);
  assert.equal(reviews.status, 200);
  assert.deepEqual([reviews.data.seller, reviews.data.average, reviews.data.count], ['bob', 4.5, 2]);
  assert.deepEqual(Object.keys(reviews.data.reviews[0]).sort(), ['comment', 'createdAt', 'id', 'rating']);
  assert.equal((await shop.call('GET', '/api/shop/seller/reviews?seller=julie', undefined, null)).status, 404);

  const made = await shop.call('POST', '/api/shop/listing', LISTING, 'bob');
  assert.equal(made.status, 201, made.text);
  const feedRes = await shop.call('GET', '/api/shop/listings', undefined, null);
  assert.equal(feedRes.status, 200, feedRes.text);
  const feed = feedRes.data.listings;
  assert.deepEqual(feed[0].sellerRating, { average: 4.5, count: 2 });
});
