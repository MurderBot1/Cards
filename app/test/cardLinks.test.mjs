import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardLink } from '../js/cardLinks.js';

test('each game has a site with the card name in the address', () => {
  assert.deepEqual(cardLink({ game: 'mtg', name: 'Sol Ring' }), { site: 'Scryfall', url: 'https://scryfall.com/search?q=!%22Sol%20Ring%22' });
  assert.equal(cardLink({ game: 'yugioh', name: 'Dark Magician' }).url, 'https://ygoprodeck.com/search/?&name=Dark%20Magician');
  assert.match(cardLink({ game: 'pokemon', name: 'Charizard' }).url, /cardName=Charizard$/);
});
test('names are encoded so they cannot break out of the address', () => {
  assert.ok(!cardLink({ game: 'mtg', name: 'A & B #1' }).url.includes('&B'));
  assert.ok(cardLink({ game: 'mtg', name: 'A & B #1' }).url.includes('%26'));
});
test('an unknown game or a nameless card has no link', () => {
  assert.equal(cardLink({ game: 'lorcana', name: 'X' }), null);
  assert.equal(cardLink({ game: 'mtg' }), null);
  assert.equal(cardLink(null), null);
});
