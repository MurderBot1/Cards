import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupBySet } from '../js/setGroups.js';

const c = (name, set, quantity = 1) => ({ name, set, quantity });

test('groups by set, sets A to Z, copies counted, order inside a set kept', () => {
  const groups = groupBySet([c('z', 'Zendikar', 2), c('b', 'Alpha'), c('a', 'Alpha', 3), c('y', 'zendikar')]);
  assert.deepEqual(groups.map((g) => [g.title, g.count]), [['Alpha', 4], ['Zendikar', 2], ['zendikar', 1]]);
  assert.deepEqual(groups[0].cards.map((x) => x.name), ['b', 'a']);
});

test('cards with no set come last as "No set"', () => {
  const groups = groupBySet([c('a', ''), c('b', 'Beta'), { name: 'c', quantity: 1 }]);
  assert.deepEqual(groups.map((g) => g.title), ['Beta', 'No set']);
  assert.equal(groups[1].cards.length, 2);
});

test('nothing gives no groups', () => assert.deepEqual(groupBySet([]), []));
