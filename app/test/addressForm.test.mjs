import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPhone, formatZip, addressFormHtml } from '../js/addressForm.js';

test('phone numbers are shown as (555) 123-4567 while typing', () => {
  assert.equal(formatPhone(''), '');
  assert.equal(formatPhone('5'), '(5');
  assert.equal(formatPhone('5551'), '(555) 1');
  assert.equal(formatPhone('5551234567'), '(555) 123-4567');
  assert.equal(formatPhone('(555) 123-4567 ext 9'), '(555) 123-4567');
  assert.equal(formatPhone('+44 20 7946 0958'), '+442079460958');
});

test('ZIP codes keep digits and a dash after the fifth', () => {
  assert.equal(formatZip('78701'), '78701');
  assert.equal(formatZip('787011234'), '78701-1234');
  assert.equal(formatZip('78a701'), '78701');
});

test('a saved address fills the form, already formatted', () => {
  const html = addressFormHtml({ name: 'A', phone: '5551234567', postal: '787011234', line1: '9 Lane', line2: '', city: 'Austin', region: 'TX' });
  assert.match(html, /value="\(555\) 123-4567"/);
  assert.match(html, /value="78701-1234"/);
  assert.match(html, /class="address-form"/);
});

test('saved and seller addresses are offered once each, and only when they start with what was typed', async () => {
  const { addressSuggestions, matchSuggestions } = await import('../js/addressForm.js');
  const saved = { name: 'Julie Buyer', phone: '5551230000', line1: '9 Buyer Lane', line2: '', city: 'Austin', region: 'TX', postal: '78701', country: 'US' };
  const seller = { legalName: 'Julie Buyer', phone: '5551230000', address: { line1: '9 Buyer Lane', line2: '', city: 'Austin', region: 'TX', postal: '78701', country: 'US' } };
  assert.equal(addressSuggestions(saved, seller).length, 1, 'the same address is not repeated');
  assert.equal(addressSuggestions(null, null).length, 0);
  const other = { ...seller, legalName: 'Bob Seller', address: { ...seller.address, line1: '1 Bob Road' } };
  const both = addressSuggestions(saved, other);
  assert.equal(both.length, 2);
  assert.deepEqual(matchSuggestions(both, 'name', 'ju').map((a) => a.line1), ['9 Buyer Lane']);
  assert.deepEqual(matchSuggestions(both, 'line1', '1 b').map((a) => a.name), ['Bob Seller']);
  assert.deepEqual(matchSuggestions(both, 'name', ''), [], 'nothing typed, nothing offered');
  assert.deepEqual(matchSuggestions(both, 'name', 'julie buyer'), [], 'already fully typed');
  assert.equal(addressSuggestions(saved, { ...seller, address: { ...seller.address, country: 'CA' } }).length, 1, 'only US seller addresses');
});

test('the dropdown rows: saved addresses first, then what the lookup found, and words when there is nothing to pick', async () => {
  const { suggestionRows } = await import('../js/addressForm.js');
  const saved = [{ name: 'Julie', line1: '9 Buyer Lane', city: 'Austin', region: 'TX', postal: '78701' }];
  const found = { results: [{ line1: '1600 Pennsylvania Avenue Northwest', city: 'Washington', region: 'DC', postal: '20500', place: 'The White House' }] };
  assert.deepEqual(suggestionRows(saved, found).rows.map((r) => r.line1), ['9 Buyer Lane', '1600 Pennsylvania Avenue Northwest']);
  assert.equal(suggestionRows(saved, found).note, '');
  assert.deepEqual(suggestionRows(saved, null), { rows: saved, note: '' }, 'nothing asked yet: just the saved ones, no words');
  assert.equal(suggestionRows([], { results: [], unavailable: true }).note, "Address suggestions aren't available right now: type the address in.", 'down is not the same as no match');
  assert.equal(suggestionRows([], { results: [], unavailable: true }).down, true);
  assert.equal(suggestionRows([], { results: [] }).note, 'No matching address found: type it in.');
  assert.equal(suggestionRows(saved, { results: [], unavailable: true }).note, '', 'a saved address is still something to pick');
  const many = { results: Array.from({ length: 10 }, (_, i) => ({ line1: `${i} Road`, city: 'X', region: 'TX', postal: '1' })) };
  assert.equal(suggestionRows([], many).rows.length, 6, 'at most six rows');
});
