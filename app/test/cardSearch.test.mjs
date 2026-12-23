import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copiesInList, pokemonResult, scryfallBackImage, scryfallResult, searchCardsWeb, yugiohResult } from '../js/cardSearch.js';
import { isWebHost } from '../js/env.js';

test('the website is told from the app by the address it is served from', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]']) assert.equal(isWebHost(host, ''), false);
  assert.equal(isWebHost('binder.trentcridland.workers.dev', ''), true);
  assert.equal(isWebHost('example.com', '?x=1'), true);
  assert.equal(isWebHost('127.0.0.1', '?web=1'), true, 'a preview of the website on localhost');
  assert.equal(isWebHost('127.0.0.1', '?other=1'), false);
  assert.equal(isWebHost('', ''), false);
});

test("results look like the local backend's", () => {
  assert.deepEqual(scryfallResult({ id: 'abc', name: 'Bolt', set: 'm11', collector_number: '146', rarity: 'common', image_uris: { small: 's.jpg', normal: 'n.jpg' } }),
    { id: 'mtg-abc', name: 'Bolt', set: 'M11', number: '146', rarity: 'Common', image: 's.jpg', game: 'mtg' });
  assert.equal(scryfallResult({ id: 'x', name: 'Two-faced', set: 'isd', rarity: 'rare', card_faces: [{ image_uris: { normal: 'front.jpg' } }, {}] }).image, 'front.jpg');
  assert.deepEqual(pokemonResult({ id: 'base1-4', name: 'Charizard', number: '4', set: { id: 'base1', ptcgoCode: 'BS' }, rarity: 'Rare Holo', images: { small: 'c.png' } }),
    { id: 'pkm-base1-4', name: 'Charizard', set: 'BS', number: '4', rarity: 'Rare Holo', image: 'c.png', game: 'pokemon' });
  assert.deepEqual(yugiohResult({ id: 46986414, name: 'Dark Magician', card_sets: [{ set_code: 'LOB-EN005', set_rarity: 'Ultra Rare' }], card_images: [{ image_url_small: 'd.jpg' }] }),
    { id: 'ygo-46986414', name: 'Dark Magician', set: 'LOB', number: '', rarity: 'Ultra Rare', image: 'd.jpg', game: 'yugioh' });
  assert.equal(yugiohResult({ id: 1, name: 'No Sets' }).set, '');
});

test('the back of a double-faced Magic card comes from its second face', async () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const urls = [];
  const dfc = { id, card_faces: [{ image_uris: { normal: 'https://x/front.jpg' } }, { image_uris: { normal: 'https://x/back.jpg', small: 's.jpg' } }] };
  const fetchFn = async (url) => { urls.push(url); return reply(dfc); };
  assert.equal(await scryfallBackImage(`mtg-${id}`, fetchFn), 'https://x/back.jpg');
  assert.deepEqual(urls, [`https://api.scryfall.com/cards/${id}`]);
  // one picture for the whole card (or a missing card) is single-faced; other games' ids are never looked up
  assert.equal(await scryfallBackImage(`mtg-${id}`, async () => reply({ id, image_uris: { normal: 'n.jpg' } })), '');
  assert.equal(await scryfallBackImage(`mtg-${id}`, async () => reply({ id, card_faces: [{}, {}] })), '');
  assert.equal(await scryfallBackImage(`mtg-${id}`, async () => reply({}, 404)), '');
  assert.equal(await scryfallBackImage('pkm-base1-4', fetchFn), '');
  assert.equal(await scryfallBackImage('mtg-not-a-uuid', fetchFn), '');
  assert.equal(urls.length, 1);
  await assert.rejects(scryfallBackImage(`mtg-${id}`, async () => reply({}, 500)));
});

const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

test('each game is searched at its own site, a window at a time', async () => {
  const urls = [];
  const scry = (n, from) => Array.from({ length: n }, (_, i) => ({ id: `s${from + i}`, name: `Card ${from + i}`, set: 'tst', rarity: 'common', image_uris: {} }));
  const fetchFn = async (url) => {
    urls.push(String(url));
    const u = new URL(url);
    if (u.host === 'api.scryfall.com') {
      const page = Number(u.searchParams.get('page'));
      return reply({ data: scry(page === 1 ? 175 : 20, page === 1 ? 0 : 175) });
    }
    if (u.host === 'api.pokemontcg.io') return reply({ data: [{ id: 'base1-4', name: 'Charizard', set: { id: 'base1' }, images: {} }] });
    return reply({ data: [{ id: 1, name: 'Dark Magician' }] });
  };
  // Scryfall: 175 per page, so windows are cut out of pages (and one that straddles two pages reads both)
  const first = await searchCardsWeb('mtg', 'card', { limit: 40, offset: 0 }, fetchFn);
  assert.deepEqual([first.length, first[0].name, first[39].name], [40, 'Card 0', 'Card 39']);
  assert.match(urls[0], /cards\/search\?q=card&unique=prints&order=name&page=1$/);
  const straddle = await searchCardsWeb('mtg', 'card', { limit: 40, offset: 160 }, fetchFn);
  assert.deepEqual([straddle.length, straddle[0].name, straddle.at(-1).name], [35, 'Card 160', 'Card 194']);
  assert.equal(urls.length, 2, 'page 1 was remembered; only page 2 was fetched for the second window (which ends where the results do)');
  assert.equal((await searchCardsWeb('mtg', 'card', { limit: 40, offset: 400 }, fetchFn)).length, 0, 'past the end');

  urls.length = 0;
  await searchCardsWeb('pokemon', 'char zard', { limit: 40, offset: 80 }, fetchFn);
  assert.match(decodeURIComponent(urls[0]), /q=name:char\* name:zard\*&orderBy=name&pageSize=40&page=3/);
  await searchCardsWeb('yugioh', 'dark mag', { limit: 40, offset: 40 }, fetchFn);
  assert.match(urls[1], /cardinfo\.php\?fname=dark%20mag&num=40&offset=40/);
});

test('nothing to search for, nothing found, a site that is down', async () => {
  const never = async () => { throw new Error('should not be asked'); };
  assert.deepEqual(await searchCardsWeb('mtg', '   ', {}, never), []);
  assert.deepEqual(await searchCardsWeb('digimon', 'x', {}, never), []);
  assert.deepEqual(await searchCardsWeb('pokemon', '*:()', {}, never), [], 'a query with nothing searchable in it');
  assert.deepEqual(await searchCardsWeb('mtg', 'zzzz', {}, async () => reply({}, 404)), [], 'Scryfall answers 404 for no matches');
  assert.deepEqual(await searchCardsWeb('yugioh', 'zzzz', {}, async () => reply({}, 400)), [], 'YGOPRODeck answers 400 for no matches');
  await assert.rejects(searchCardsWeb('pokemon', 'x', {}, async () => reply({}, 503)), /503/);
});

test('the same search asked twice is answered from memory', async () => {
  let asked = 0;
  const fetchFn = async () => { asked += 1; return { ok: true, status: 200, json: async () => ({ data: [{ id: 1, name: 'Dark Magician', card_sets: [], card_images: [] }] }) }; };
  const one = await searchCardsWeb('yugioh', 'cache me please', { limit: 12, offset: 0 }, fetchFn);
  const two = await searchCardsWeb('yugioh', 'Cache Me Please', { limit: 12, offset: 0 }, fetchFn);
  assert.equal(asked, 1);
  assert.deepEqual(two, one);
});

// ---- Pokémon search: the names people actually type -------------------------------------------------------------

const pokemonUrl = async (query, window = { limit: 12, offset: 0 }) => {
  const urls = [];
  await searchCardsWeb('pokemon', query, window, async (url) => { urls.push(decodeURIComponent(String(url))); return reply({ data: [] }); });
  return urls[0];
};

test('Pokémon: a name is searched as a prefix, whatever its case or spacing', async () => {
  assert.match(await pokemonUrl('pikachu'), /q=name:pikachu\*&orderBy=name&pageSize=12&page=1/);
  assert.match(await pokemonUrl('RAICHU'), /q=name:RAICHU\*/, 'the site ignores case; the term is passed through as typed');
  assert.match(await pokemonUrl('  pika   chu  '), /q=name:pika\* name:chu\*&/, 'extra spaces do not make empty terms');
  assert.match(await pokemonUrl('pi'), /q=name:pi\*&/, 'two letters is enough');
  assert.match(await pokemonUrl('p'), /q=name:p\*&/, 'one letter is searched too');
});

test('Pokémon: names with a suffix, a hyphen, an apostrophe or an accent are searched whole', async () => {
  assert.match(await pokemonUrl('pikachu v'), /q=name:pikachu\* name:v\*&/);
  assert.match(await pokemonUrl('Pikachu-GX'), /q=name:Pikachu-GX\*&/);
  assert.match(await pokemonUrl("Farfetch'd"), /q=name:Farfetch'd\*&/);
  assert.match(await pokemonUrl('Flabébé'), /q=name:Flabébé\*&/);
  assert.match(await pokemonUrl('Mr. Mime'), /q=name:Mr\.\* name:Mime\*&/);
});

test('Pokémon: characters that mean something in a query are left out, never sent', async () => {
  const url = await pokemonUrl('pika"chu* (v) a:b \\x');
  assert.doesNotMatch(url.split('&')[0], /[()"\\]/, 'no quotes, parentheses or backslashes in the query');
  assert.match(url, /q=name:pikachu\* name:v\* name:ab\* name:x\*&/);
});

test('Pokémon: windows page from the right place', async () => {
  assert.match(await pokemonUrl('pikachu', { limit: 12, offset: 24 }), /pageSize=12&page=3/);
  const odd = await pokemonUrl('pikachu', { limit: 12, offset: 5 });
  assert.match(odd, /pageSize=17&page=1/, 'a window that does not start on a page reads from the top and cuts');
  assert.match(await pokemonUrl('pikachu', { limit: 40, offset: 1000 }), /pageSize=40&page=26/);
});

test('Pokémon: a Pikachu in the answer comes back as a result', async () => {
  const card = { id: 'base1-58', name: 'Pikachu', number: '58', set: { id: 'base1', ptcgoCode: 'BS' }, rarity: 'Common', images: { small: 'p.png' } };
  const found = await searchCardsWeb('pokemon', 'pikachu', { limit: 12, offset: 0 }, async () => reply({ data: [card, { ...card, id: 'xy12-35', name: 'Pikachu EX', set: { id: 'xy12' } }] }));
  assert.deepEqual(found.map((c) => [c.id, c.name, c.set, c.game]), [['pkm-base1-58', 'Pikachu', 'BS', 'pokemon'], ['pkm-xy12-35', 'Pikachu EX', 'XY12', 'pokemon']]);
  assert.deepEqual(await searchCardsWeb('pokemon', 'pikachu', { limit: 12, offset: 5 }, async () => reply({ data: [card] })), [], 'a window past the end of the answer is empty');
});

test('Pokémon: one failed try is retried, two are an error, and "nothing found" is not an error', async () => {
  const card = { id: 'base1-58', name: 'Pikachu', set: { id: 'base1' }, images: {} };
  let asked = 0;
  const flaky = async () => { asked += 1; return asked === 1 ? reply({}, 504) : reply({ data: [card] }); };
  assert.equal((await searchCardsWeb('pokemon', 'retry pikachu one', {}, flaky)).length, 1, 'a 504 once, then the answer');
  assert.equal(asked, 2);
  let failed = 0;
  await assert.rejects(searchCardsWeb('pokemon', 'retry pikachu two', {}, async () => { failed += 1; return reply({}, 504); }), /504/);
  assert.equal(failed, 2, 'tried twice, then gave up');
  let dropped = 0;
  const timesOut = async () => { dropped += 1; if (dropped === 1) throw new Error('The operation was aborted'); return reply({ data: [card] }); };
  assert.equal((await searchCardsWeb('pokemon', 'retry pikachu three', {}, timesOut)).length, 1, 'a timeout once, then the answer');
  assert.deepEqual(await searchCardsWeb('pokemon', 'retry nothing here', {}, async () => reply({ data: [] })), []);
});

test('Magic and Yu-Gi-Oh!: names are sent whole and escaped', async () => {
  const urls = [];
  const fetchFn = async (url) => { urls.push(String(url)); return reply({ data: [] }); };
  await searchCardsWeb('mtg', "Jace's Ruse & more", { limit: 12, offset: 0 }, fetchFn);
  assert.match(urls[0], /q=Jace's%20Ruse%20%26%20more&/);
  await searchCardsWeb('yugioh', 'Blue-Eyes White Dragon', { limit: 12, offset: 0 }, fetchFn);
  assert.match(urls[1], /fname=Blue-Eyes%20White%20Dragon&num=12&offset=0/);
  await searchCardsWeb('mtg', 'pikachu', { limit: 12, offset: 0 }, async () => reply({ data: [{ id: 'z', name: 'Pikachu Plush', set: 'xyz', rarity: 'rare', image_uris: {} }] })).then((r) => assert.equal(r[0].name, 'Pikachu Plush'));
});

test('an empty answer is not remembered, so asking again can find the cards', async () => {
  let n = 0;
  const hiccup = async () => { n += 1; return reply({ data: n === 1 ? [] : [{ id: 'base1-58', name: 'Pikachu', set: { id: 'base1' }, images: {} }] }); };
  assert.deepEqual(await searchCardsWeb('pokemon', 'pikachu hiccup', { limit: 12, offset: 0 }, hiccup), []);
  assert.equal((await searchCardsWeb('pokemon', 'pikachu hiccup', { limit: 12, offset: 0 }, hiccup)).length, 1);
});

test('copies of a search result already in a list', () => {
  const result = { id: 'mtg-1', name: 'Bolt', game: 'mtg', set: 'M11', number: '146' };
  const cards = [{ uid: 'mtg-1', quantity: 2 }, { uid: 'mtg-2', name: 'Bolt', game: 'mtg', set: 'M11', quantity: 5 }, { name: 'Bolt', game: 'mtg', set: 'M11', quantity: 1 }];
  assert.equal(copiesInList(cards, result), 3);
  assert.equal(copiesInList([], result), 0);
});
