import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeBackup, makeBackup, readBackup, restoredName } from '../js/backup.js';

const lists = [
  { id: 'a', name: 'Binder', cards: [{ id: 'c1', name: 'Bolt', game: 'mtg', set: 'M11', quantity: 4, condition: 'Near Mint' }] },
  { id: 'b', name: 'Burn', kind: 'deck', game: 'mtg', format: 'modern', cards: [{ id: 'c2', name: 'Smash', game: 'mtg', quantity: 2, board: 'side', owned: 1, commander: true }] },
];

test('a backup has every list and card, without ids, and reads back the same', () => {
  const backup = makeBackup(lists, new Date('2026-01-02T03:04:05Z'));
  assert.equal(backup.exported, '2026-01-02T03:04:05.000Z');
  assert.deepEqual(backup.lists.map((l) => [l.name, l.kind]), [['Binder', 'collection'], ['Burn', 'deck']]);
  assert.ok(!('id' in backup.lists[0].cards[0]));
  const back = readBackup(JSON.stringify(backup));
  assert.deepEqual(back.lists, backup.lists);
  assert.equal(back.lists[1].format, 'modern');
});

test('files that are not backups are refused with a reason', () => {
  assert.match(readBackup('nope').error, /not a Binder backup/);
  assert.match(readBackup('{"lists":[]}').error, /not a Binder backup/);
  assert.match(readBackup(JSON.stringify({ format: 'binder-backup', version: 99, lists: [] })).error, /newer version/);
});

test('rows that cannot be cards are dropped and counts are whole numbers', () => {
  const text = JSON.stringify({ format: 'binder-backup', version: 1, lists: [
    { name: 'X', kind: 'collection', cards: [{ name: 'Ok', game: 'mtg', quantity: 2.9 }, { name: '', game: 'mtg', quantity: 1 }, { name: 'BadGame', game: 'go', quantity: 1 }, { name: 'Zero', game: 'mtg', quantity: 0 }, 5] },
    { name: 'Odd', kind: 'nonsense', cards: [] },
  ] });
  const { lists: out } = readBackup(text);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].cards.map((c) => [c.name, c.quantity]), [['Ok', 2]]);
});

test('a restored list gets a free name, and the file is described in words', () => {
  assert.equal(restoredName('Burn', ['Other']), 'Burn');
  assert.equal(restoredName('Burn', ['burn']), 'Burn (restored)');
  assert.equal(restoredName('Burn', ['Burn', 'Burn (restored)']), 'Burn (restored 2)');
  assert.equal(describeBackup([{ cards: [{ quantity: 3 }] }, { cards: [] }]), '2 lists, 3 cards');
});
