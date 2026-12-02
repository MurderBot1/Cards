import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commanderKind, CARD_TYPES, createCardInfo, infoFromScryfall, infoKey, magicTypeOf } from '../js/cardInfo.js';

test('what a deck wants out of a Scryfall card', () => {
  assert.deepEqual(
    infoFromScryfall({ cmc: 1, colors: ['R'], type_line: 'Instant', legalities: { modern: 'legal', standard: 'not_legal', vintage: 'restricted', legacy: 'banned', weird: 'surprise' } }),
    { mv: 1, colors: 'R', identity: '', cmdr: '', land: false, type: 'Instant', legal: { modern: 'l', standard: 'n', vintage: 'r', legacy: 'b' } });
  assert.deepEqual(infoFromScryfall({ cmc: 0, colors: [], type_line: 'Basic Land — Island', legalities: {} }), { mv: 0, colors: '', identity: '', cmdr: '', land: true, type: 'Land', legal: {} });
  assert.equal(infoFromScryfall({ cmc: 3, colors: ['W', 'U'], type_line: 'Instant' }).colors, 'WU');
  // a two-faced card: the colors and type of its front
  const mdfc = infoFromScryfall({ cmc: 2, type_line: 'Sorcery // Land', card_faces: [{ colors: ['G'], type_line: 'Sorcery' }, { colors: [], type_line: 'Land' }] });
  assert.deepEqual([mdfc.colors, mdfc.land], ['G', false]);
  assert.equal(infoFromScryfall({ cmc: 0, type_line: 'Land // Sorcery', card_faces: [{ type_line: 'Land' }, { type_line: 'Sorcery' }] }).land, true);
  assert.equal(infoFromScryfall({}).mv, 0);
  assert.equal(infoFromScryfall({ colors: ['X'], cmc: 2 }).colors, '', 'unknown colors are dropped');
});

test('a card is remembered by its catalog id, else game, name and set', () => {
  assert.equal(infoKey({ uid: 'mtg-abc', game: 'mtg', name: 'Bolt' }), 'mtg-abc');
  assert.equal(infoKey({ game: 'mtg', name: 'Lightning Bolt', set: 'M11' }), 'mtg|lightning bolt|M11');
});

const DB = [
  { id: '11111111-1111-1111-1111-111111111111', name: 'Lightning Bolt', set: 'm11', collector_number: '146', cmc: 1, colors: ['R'], type_line: 'Instant', legalities: { modern: 'legal' } },
  { id: '22222222-2222-2222-2222-222222222222', name: 'Island', set: 'm11', collector_number: '234', cmc: 0, colors: [], type_line: 'Basic Land — Island', legalities: {} },
  { id: '33333333-3333-3333-3333-333333333333', name: 'Sol Ring', set: 'cmr', collector_number: '472', cmc: 1, colors: [], type_line: 'Artifact', legalities: { commander: 'legal' } },
];

function make({ store = new Map(), clock = { now: 1_000_000 }, offline = false } = {}) {
  const requests = [];
  let changes = 0;
  const service = createCardInfo({
    storage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) },
    fetchFn: async (url, init) => {
      requests.push(JSON.parse(init.body).identifiers);
      if (offline) throw new Error('offline');
      const data = DB.filter((c) => JSON.parse(init.body).identifiers.some((q) => (q.id && q.id === c.id) || (!q.id && q.set === c.set && (q.collector_number ? q.collector_number === c.collector_number : q.name.toLowerCase() === c.name.toLowerCase())) || (!q.id && !q.set && q.name.toLowerCase() === c.name.toLowerCase())));
      return { ok: true, status: 200, json: async () => ({ data, not_found: [] }) };
    },
    nowMs: () => clock.now,
    onChange: () => { changes += 1; },
  });
  return { service, requests, store, clock, changes: () => changes };
}

const cards = [
  { game: 'mtg', name: 'Lightning Bolt', set: 'M11', uid: 'mtg-11111111-1111-1111-1111-111111111111' },
  { game: 'mtg', name: 'Island', set: 'M11', number: '234' },
  { game: 'mtg', name: 'Sol Ring', set: 'CMR' },
  { game: 'pokemon', name: 'Charizard', set: 'BS' },
  { game: 'mtg', name: 'Totally Made Up', set: 'ZZZ' },
];

test('Magic cards are looked up by id, else set and number, else name and set; other games are left out', async () => {
  const { service, requests, changes } = make();
  assert.equal(service.get(cards[0]), null, 'not known yet');
  assert.equal(service.needed(cards).length, 4, 'not the Pokémon card');
  assert.equal(await service.load(cards), true);
  assert.equal(changes(), 1);
  assert.equal(requests.length >= 1, true);
  assert.deepEqual([service.get(cards[0]).mv, service.get(cards[0]).colors, service.get(cards[0]).legal.modern], [1, 'R', 'l']);
  assert.equal(service.get(cards[1]).land, true);
  assert.equal(service.get(cards[2]).colors, '');
  assert.equal(service.get(cards[3]), null, 'other games have none');
  assert.equal(service.get(cards[4]), null, 'not found');
  assert.equal(service.needed(cards).length, 0, 'the one that was not found is not asked for again today');
  assert.equal(await service.load(cards), false);
});

test('answers are kept on the device for two weeks; "not found" for a day', async () => {
  const first = make();
  await first.service.load(cards);
  const second = make({ store: first.store, clock: first.clock });
  assert.equal(second.service.get(cards[0]).mv, 1, 'known straight away on the next visit');
  assert.equal(second.service.needed(cards).length, 0);
  assert.equal(await second.service.load(cards), false);
  assert.equal(second.requests.length, 0);

  first.clock.now += 25 * 3600 * 1000;  // a day and an hour: the made-up card is asked about again
  assert.deepEqual(second.service.needed(cards).map(([, c]) => c.name), ['Totally Made Up']);
  first.clock.now += 14 * 24 * 3600 * 1000;  // two weeks on: everything is asked again
  assert.equal(second.service.needed(cards).length, 4);
});

test('offline learns nothing and marks nothing as not found; damaged storage starts over', async () => {
  const off = make({ offline: true });
  assert.equal(await off.service.load(cards), false);
  assert.equal(off.service.needed(cards).length, 4, 'still to be asked');
  assert.equal(off.changes(), 0);
  const broken = make({ store: new Map([['binder_cardinfo_v1', 'not json{']]) });
  assert.equal(broken.service.needed(cards).length, 4);
  assert.equal(await broken.service.load([]), false, 'nothing to ask');
});

test('a card goes in one section by its type line', () => {
  const t = (line) => magicTypeOf(line);
  assert.equal(t('Legendary Creature — Human Wizard'), 'Creature');
  assert.equal(t('Artifact Creature — Golem'), 'Creature', 'a creature first');
  assert.equal(t('Enchantment Creature — Nymph'), 'Creature');
  assert.equal(t('Land Creature — Forest Dryad'), 'Creature');
  assert.equal(t('Artifact Land'), 'Land', 'a land before an artifact');
  assert.equal(t('Basic Land — Island'), 'Land');
  assert.equal(t('Legendary Planeswalker — Jace'), 'Planeswalker');
  assert.equal(t('Instant'), 'Instant');
  assert.equal(t('Kindred Instant — Goblin'), 'Instant');
  assert.equal(t('Sorcery'), 'Sorcery');
  assert.equal(t('Legendary Artifact — Equipment'), 'Artifact');
  assert.equal(t('Enchantment — Aura'), 'Enchantment');
  assert.equal(t('Battle — Siege'), 'Battle');
  assert.equal(t('Sorcery // Land'), 'Sorcery', 'the front face decides');
  assert.equal(t('Land // Sorcery'), 'Land');
  assert.equal(t('Token Creature'), 'Creature');
  assert.equal(t('Conspiracy'), 'Other');
  assert.equal(t(''), 'Other');
  assert.equal(t(undefined), 'Other');
  assert.deepEqual(CARD_TYPES, ['Creature', 'Planeswalker', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Battle', 'Land']);
});

// ---- Pokémon and Yu-Gi-Oh! cards: just their card type, found by catalog id ------------------------------------------------------

function makeOther({ store = new Map(), clock = { now: 1_000_000 }, down = false } = {}) {
  const requests = [];
  const service = createCardInfo({
    storage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) },
    fetchFn: async (url) => {
      requests.push(String(url));
      if (down) throw new Error('offline');
      const u = new URL(url);
      if (u.host === 'api.pokemontcg.io') {
        const ids = [...decodeURIComponent(u.searchParams.get('q')).matchAll(/id:"([^"]+)"/g)].map((m) => m[1]);
        const types = { 'base1-4': 'Pokémon', 'base1-91': 'Trainer', 'base1-96': 'Energy' };
        return { ok: true, status: 200, json: async () => ({ data: ids.filter((id) => types[id]).map((id) => ({ id, supertype: types[id] })) }) };
      }
      const types = { 46986414: 'Normal Monster', 5318639: 'Spell Card' };
      const data = u.searchParams.get('id').split(',').filter((id) => types[id]).map((id) => ({ id: Number(id), type: types[id] }));
      return data.length ? { ok: true, status: 200, json: async () => ({ data }) } : { ok: false, status: 400, json: async () => ({}) };
    },
    nowMs: () => clock.now,
  });
  return { service, requests, store, clock };
}

const others = [
  { game: 'pokemon', name: 'Charizard', uid: 'pkm-base1-4' },
  { game: 'pokemon', name: 'Bill', uid: 'pkm-base1-91' },
  { game: 'pokemon', name: 'Fire Energy', uid: 'pkm-base1-96' },
  { game: 'pokemon', name: 'Mystery', uid: 'pkm-nope-1' },
  { game: 'pokemon', name: 'Old Import' },
  { game: 'yugioh', name: 'Dark Magician', uid: 'ygo-46986414-LOB' },
  { game: 'yugioh', name: 'Mystical Space Typhoon', uid: 'ygo-5318639' },
  { game: 'yugioh', name: 'Old Import' },
];

test('a Pokémon or Yu-Gi-Oh! card with a catalog id gets its card type; one without is left alone', async () => {
  const { service, requests } = makeOther();
  assert.equal(service.needed(others).length, 6, 'the two cards with no catalog id are not asked about');
  assert.equal(service.get(others[0]), null, 'not known yet');
  assert.equal(await service.load(others), true);
  assert.deepEqual(others.slice(0, 3).map((c) => service.get(c).type), ['Pokémon', 'Trainer', 'Energy']);
  assert.equal(service.get(others[3]), null, 'the site does not know it');
  assert.equal(service.get(others[4]), null, 'no catalog id');
  assert.deepEqual([service.get(others[5]).type, service.get(others[6]).type], ['Monster', 'Spell']);
  assert.equal(service.get(others[7]), null);
  assert.equal(requests.length, 2, 'one request per site');
  assert.equal(service.needed(others).length, 0, 'the unknown one is not asked about again today');
});

test('card types are kept on the device, and an unreachable site marks nothing as not found', async () => {
  const first = makeOther();
  await first.service.load(others);
  const second = makeOther({ store: first.store, clock: first.clock });
  assert.equal(second.service.get(others[0]).type, 'Pokémon', 'known straight away on the next visit');
  assert.equal(await second.service.load(others), false);
  assert.equal(second.requests.length, 0);

  const offline = makeOther({ down: true });
  assert.equal(await offline.service.load(others), false);
  assert.equal(offline.service.needed(others).length, 6, 'still to be asked about');
});

test('Magic and the other games are looked up together without disturbing each other', async () => {
  const mixed = [cards[0], others[0], others[5]];
  const requests = [];
  const service = createCardInfo({
    storage: { getItem: () => null, setItem: () => {} },
    fetchFn: async (url, init) => {
      requests.push(new URL(url).host);
      const u = new URL(url);
      if (u.host === 'api.scryfall.com') return { ok: true, status: 200, json: async () => ({ data: [DB[0]], not_found: [] }) };
      if (u.host === 'api.pokemontcg.io') return { ok: true, status: 200, json: async () => ({ data: [{ id: 'base1-4', supertype: 'Pokémon' }] }) };
      return { ok: true, status: 200, json: async () => ({ data: [{ id: 46986414, type: 'Effect Monster' }] }) };
    },
  });
  assert.equal(await service.load(mixed), true);
  assert.deepEqual([service.get(mixed[0]).type, service.get(mixed[1]).type, service.get(mixed[2]).type], ['Instant', 'Pokémon', 'Monster']);
  assert.equal(service.get(mixed[0]).mv, 1, 'a Magic card keeps its mana value and legality');
  assert.deepEqual([...new Set(requests)].sort(), ['api.pokemontcg.io', 'api.scryfall.com', 'db.ygoprodeck.com']);
});

test('color identity and who may lead a deck come from Scryfall', () => {
  const atraxa = infoFromScryfall({ cmc: 4, colors: ['W', 'U', 'B', 'G'], color_identity: ['W', 'U', 'B', 'G'], type_line: 'Legendary Creature — Phyrexian Angel Horror', oracle_text: 'Flying' });
  assert.equal(atraxa.identity, 'WUBG');
  assert.equal(atraxa.cmdr, 'both');
  assert.equal(commanderKind('Legendary Planeswalker — Jace'), 'brawl');
  assert.equal(commanderKind('Creature — Bear'), '');
  assert.equal(commanderKind('Legendary Enchantment — Background'), 'both');
  assert.equal(commanderKind('Legendary Planeswalker — Teferi', 'Teferi can be your commander.'), 'both');
  assert.equal(commanderKind('Legendary Artifact — Vehicle', '', true), 'both');
  assert.equal(commanderKind('Legendary Artifact', ''), '');
  // a card with another card on its back is judged by its front face
  const mdfc = infoFromScryfall({ cmc: 2, color_identity: ['G'], type_line: 'Legendary Creature — Elf // Land', card_faces: [{ colors: ['G'], type_line: 'Legendary Creature — Elf' }, { type_line: 'Land' }] });
  assert.equal(mdfc.cmdr, 'both');
});
