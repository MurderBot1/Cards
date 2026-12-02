import assert from 'node:assert/strict';
import test from 'node:test';
import { lookUpPokemonTypes, lookUpYugiohTypes, pokemonId, pokemonTypeOf, yugiohTypeOf } from '../js/cardTypeSources.js';

test('a Pokémon card is a Pokémon, a Trainer or an Energy by its supertype', () => {
  assert.equal(pokemonTypeOf({ supertype: 'Pokémon' }), 'Pokémon');
  assert.equal(pokemonTypeOf({ supertype: 'Pokemon' }), 'Pokémon', 'with or without the accent');
  assert.equal(pokemonTypeOf({ supertype: 'Trainer' }), 'Trainer');
  assert.equal(pokemonTypeOf({ supertype: 'energy' }), 'Energy');
  assert.equal(pokemonTypeOf({ supertype: 'Something' }), null);
  assert.equal(pokemonTypeOf({}), null);
  assert.equal(pokemonTypeOf(null), null);
});

test('a Yu-Gi-Oh! card is a Monster, Spell, Trap or Extra Deck card by its type', () => {
  const t = (type) => yugiohTypeOf({ type });
  for (const m of ['Normal Monster', 'Effect Monster', 'Flip Effect Monster', 'Tuner Monster', 'Ritual Effect Monster', 'Pendulum Effect Monster', 'Pendulum Normal Monster', 'Union Effect Monster', 'Toon Monster']) {
    assert.equal(t(m), 'Monster', m);
  }
  for (const m of ['Fusion Monster', 'Synchro Monster', 'Synchro Tuner Monster', 'XYZ Monster', 'Link Monster', 'XYZ Pendulum Effect Monster', 'Synchro Pendulum Effect Monster', 'Fusion Pendulum Effect Monster']) {
    assert.equal(t(m), 'Extra Deck', m);
  }
  assert.equal(t('Spell Card'), 'Spell');
  assert.equal(t('Trap Card'), 'Trap');
  assert.equal(t('Skill Card'), null);
  assert.equal(t('Token'), null);
  assert.equal(yugiohTypeOf({}), null);
});

test('a Pokémon card is found by its catalog id, nothing odd gets into the query', () => {
  assert.equal(pokemonId('pkm-base1-4'), 'base1-4');
  assert.equal(pokemonId('pkm-sv3pt5-151'), 'sv3pt5-151');
  for (const bad of ['mtg-abc', 'pkm-', 'pkm-a"b', 'pkm-a b', 'pkm-a)OR(b', undefined, null, 7, 'base1-4']) assert.equal(pokemonId(bad), null, String(bad));
});

const ok = (body) => ({ ok: true, status: 200, json: async () => body });

test('Pokémon types: one request per 25 cards, by id, asking only for the supertype', async () => {
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(url);
    const q = decodeURIComponent(new URL(url).searchParams.get('q'));
    const ids = [...q.matchAll(/id:"([^"]+)"/g)].map((m) => m[1]);
    return ok({ data: ids.filter((id) => id !== 'gone-1').map((id) => ({ id, supertype: id.startsWith('en') ? 'Energy' : id.startsWith('tr') ? 'Trainer' : 'Pokémon' })) });
  };
  const cards = [
    { key: 'a', uid: 'pkm-base1-4' }, { key: 'b', uid: 'pkm-tr-1' }, { key: 'c', uid: 'pkm-en-1' }, { key: 'd', uid: 'pkm-gone-1' },
    { key: 'e' }, { key: 'f', uid: 'ygo-123' },
  ];
  const found = await lookUpPokemonTypes(fetchFn, cards);
  assert.deepEqual([...found.entries()], [['a', { type: 'Pokémon' }], ['b', { type: 'Trainer' }], ['c', { type: 'Energy' }]], 'unknown and id-less cards are left out');
  assert.equal(urls.length, 1);
  const u = new URL(urls[0]);
  assert.equal(u.host, 'api.pokemontcg.io');
  assert.equal(u.searchParams.get('select'), 'id,supertype');
  assert.equal(u.searchParams.get('pageSize'), '4');
  assert.equal(decodeURIComponent(u.searchParams.get('q')), 'id:"base1-4" OR id:"tr-1" OR id:"en-1" OR id:"gone-1"');

  urls.length = 0;
  const many = Array.from({ length: 60 }, (_, i) => ({ key: `k${i}`, uid: `pkm-set-${i}` }));
  assert.equal((await lookUpPokemonTypes(fetchFn, many)).size, 60);
  assert.equal(urls.length, 3, '25 + 25 + 10');
});

test('Yu-Gi-Oh! types: by passcode, a 400 means none of them exist, other errors are an outage', async () => {
  const DB = { 46986414: 'Normal Monster', 5318639: 'Spell Card', 44095762: 'Trap Card', 2403771: 'Synchro Monster' };
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(url);
    const ids = new URL(url).searchParams.get('id').split(',');
    const data = ids.filter((id) => DB[id]).map((id) => ({ id: Number(id), type: DB[id] }));
    return data.length ? ok({ data }) : { ok: false, status: 400, json: async () => ({ error: 'No card matching' }) };
  };
  const cards = [
    { key: 'dm', uid: 'ygo-46986414' }, { key: 'mst', uid: 'ygo-5318639-LOB' }, { key: 'trap', uid: 'ygo-44095762' }, { key: 'syn', uid: 'ygo-2403771' },
    { key: 'none', uid: 'ygo-999999999' }, { key: 'noid' }, { key: 'bad', uid: 'ygo-12x' },
  ];
  const found = await lookUpYugiohTypes(fetchFn, cards);
  assert.deepEqual(Object.fromEntries(found), { dm: { type: 'Monster' }, mst: { type: 'Spell' }, trap: { type: 'Trap' }, syn: { type: 'Extra Deck' } });
  assert.equal(new URL(urls[0]).host, 'db.ygoprodeck.com');
  assert.equal(new URL(urls[0]).searchParams.get('id'), '46986414,5318639,44095762,2403771,999999999');
  assert.equal((await lookUpYugiohTypes(fetchFn, [{ key: 'x', uid: 'ygo-999999999' }])).size, 0, 'a 400 is "none exist"');
  await assert.rejects(lookUpYugiohTypes(async () => ({ ok: false, status: 503, json: async () => ({}) }), [{ key: 'x', uid: 'ygo-1' }]), /503/);
  await assert.rejects(lookUpPokemonTypes(async () => { throw new Error('offline'); }, [{ key: 'x', uid: 'pkm-a-1' }]), /offline/);
});
