import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchTrades } from '../js/tradeMatch.js';

const c = (name, quantity = 1, game = 'mtg', set = '') => ({ name, quantity, game, set });

test('matches by game and name, with as many copies as can change hands', () => {
  const found = matchTrades(
    { wishlist: [c('Lightning Bolt', 4)], tradelist: [c('Opt', 1), c('Opt', 2, 'mtg', 'XLN'), c('Pikachu', 1, 'pokemon')] },
    { tradelist: [c('lightning bolt', 2, 'mtg', 'M11'), c('Shock')], wishlist: [c('Opt', 2), c('Pikachu', 1, 'yugioh')] },
  );
  assert.deepEqual(found.theyHave, [{ name: 'lightning bolt', game: 'mtg', set: 'M11', copies: 2 }]);
  assert.deepEqual(found.youHave, [{ name: 'Opt', game: 'mtg', set: '', copies: 2 }]);
});

test('missing lists match nothing', () => {
  assert.deepEqual(matchTrades({}, {}), { theyHave: [], youHave: [] });
});
