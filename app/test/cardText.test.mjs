import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bigImage, lookUpCardText, manaSymbolsHtml, manaSymbolUrl, pokemonText, scryfallText, yugiohText } from '../js/cardText.js';

test('a bigger picture of the card, from the small one the search gives', () => {
  assert.equal(bigImage('https://cards.scryfall.io/small/front/a/b/abc.jpg?1700000000'), 'https://cards.scryfall.io/large/front/a/b/abc.jpg?1700000000');
  assert.equal(bigImage('https://cards.scryfall.io/normal/front/a/b/abc.jpg'), 'https://cards.scryfall.io/large/front/a/b/abc.jpg');
  assert.equal(bigImage('https://images.pokemontcg.io/base1/58.png'), 'https://images.pokemontcg.io/base1/58_hires.png');
  assert.equal(bigImage('https://images.pokemontcg.io/base1/58_hires.png'), 'https://images.pokemontcg.io/base1/58_hires.png', 'already the big one');
  assert.equal(bigImage('https://images.ygoprodeck.com/images/cards_small/46986414.jpg'), 'https://images.ygoprodeck.com/images/cards/46986414.jpg');
  assert.equal(bigImage('https://example.com/a.jpg'), 'https://example.com/a.jpg', 'a site with no pattern keeps its picture');
  assert.equal(bigImage(''), '');
  assert.equal(bigImage('javascript:alert(1)'), '', 'only https pictures');
  assert.equal(bigImage(undefined), '');
});

test('Magic: type line, rules text and power / toughness, each face of a two-sided card', () => {
  assert.equal(scryfallText({ name: 'Lightning Bolt', mana_cost: '{R}', type_line: 'Instant', oracle_text: 'Lightning Bolt deals 3 damage to any target.' }),
    'Lightning Bolt  {R}\nInstant\nLightning Bolt deals 3 damage to any target.');
  assert.equal(scryfallText({ name: 'Grizzly Bears', mana_cost: '{1}{G}', type_line: 'Creature — Bear', oracle_text: '', power: '2', toughness: '2' }), 'Grizzly Bears  {1}{G}\nCreature — Bear\n2/2');
  assert.match(scryfallText({ name: 'Jace', type_line: 'Legendary Planeswalker — Jace', oracle_text: '+1: Look.', loyalty: '3' }), /Loyalty 3$/);
  const flip = scryfallText({ name: 'Delver // Insectile Aberration', card_faces: [
    { name: 'Delver of Secrets', mana_cost: '{U}', type_line: 'Creature — Human Wizard', oracle_text: 'At the beginning of your upkeep, look at the top card.', power: '1', toughness: '1' },
    { name: 'Insectile Aberration', type_line: 'Creature — Human Insect', oracle_text: 'Flying', power: '3', toughness: '2' },
  ] });
  assert.match(flip, /^Delver of Secrets {2}\{U\}\nCreature — Human Wizard\n.*\n1\/1\n\nInsectile Aberration\nCreature — Human Insect\nFlying\n3\/2$/s);
  assert.equal(scryfallText(null), '');
  assert.equal(scryfallText({}), '');
});

test('Pokémon: kind, HP, abilities, attacks, rules and flavour text', () => {
  const text = pokemonText({
    supertype: 'Pokémon', subtypes: ['Basic'], hp: '60', types: ['Lightning'],
    attacks: [{ name: 'Gnaw', cost: ['Colorless'], damage: '10', text: '' }, { name: 'Thunder Jolt', cost: ['Lightning', 'Colorless'], damage: '30', text: 'Flip a coin. If tails, Pikachu does 10 damage to itself.' }],
    flavorText: 'When several of these gather, their electricity could build and cause lightning storms.',
  });
  assert.equal(text.split('\n\n')[0], 'Pokémon — Basic\nHP 60 · Lightning', 'the kind and the HP are one block');
  assert.match(text, /\n\nGnaw \[Colorless\] {2}10\n\nThunder Jolt \[Lightning Colorless\] {2}30\nFlip a coin\. If tails, Pikachu does 10 damage to itself\.\n\nWhen several/);
  assert.match(pokemonText({ supertype: 'Pokémon', subtypes: ['Stage 1'], hp: '90', abilities: [{ name: 'Static', type: 'Pokémon Power', text: 'Paralyze the attacker.' }], evolvesFrom: 'Pikachu' }), /Pokémon Power: Static\nParalyze the attacker\.\n\nEvolves from Pikachu$/);
  assert.equal(pokemonText({ supertype: 'Trainer', subtypes: ['Item'], rules: ['Draw 3 cards.'] }), 'Trainer — Item\n\nDraw 3 cards.');
  assert.equal(pokemonText(null), '');
});

test('Yu-Gi-Oh!: type, attribute, level, ATK / DEF and the card text', () => {
  assert.equal(yugiohText({ type: 'Normal Monster', race: 'Spellcaster', attribute: 'DARK', level: 7, atk: 2500, def: 2100, desc: 'The ultimate wizard in terms of attack and defense.' }),
    'Normal Monster — Spellcaster\nDARK · Level 7 · ATK 2500 · DEF 2100\n\nThe ultimate wizard in terms of attack and defense.');
  assert.equal(yugiohText({ type: 'Spell Card', race: 'Quick-Play', desc: 'Draw 2 cards.' }), 'Spell Card — Quick-Play\n\nDraw 2 cards.');
  assert.match(yugiohText({ type: 'XYZ Monster', race: 'Dragon', attribute: 'LIGHT', rank: 4, atk: 0, def: 0, desc: 'x' }), /Rank 4 · ATK 0 · DEF 0/, 'an ATK of 0 is still shown');
  assert.equal(yugiohText(null), '');
});

const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

test('each card is looked up at its own site, by its catalog id, and remembered', async () => {
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(String(url));
    if (String(url).includes('scryfall')) return reply({ name: 'Bolt', type_line: 'Instant', oracle_text: 'Zap.' });
    if (String(url).includes('pokemontcg')) return reply({ data: { supertype: 'Pokémon', subtypes: ['Basic'], hp: '60' } });
    return reply({ data: [{ type: 'Normal Monster', race: 'Dragon', desc: 'Big.' }] });
  };
  const mtg = { id: 'mtg-11111111-2222-4333-8444-555555555555', game: 'mtg' };
  assert.equal(await lookUpCardText(mtg, fetchFn), 'Bolt\nInstant\nZap.');
  assert.equal(urls[0], 'https://api.scryfall.com/cards/11111111-2222-4333-8444-555555555555');
  assert.equal(await lookUpCardText({ id: 'pkm-base1-58', game: 'pokemon' }, fetchFn), 'Pokémon — Basic\nHP 60');
  assert.match(urls[1], /^https:\/\/api\.pokemontcg\.io\/v2\/cards\/base1-58\?select=/);
  assert.equal(await lookUpCardText({ id: 'ygo-89631139', game: 'yugioh' }, fetchFn), 'Normal Monster — Dragon\n\nBig.');
  assert.match(urls[2], /cardinfo\.php\?id=89631139&misc=no$/);
  await lookUpCardText(mtg, fetchFn);
  assert.equal(urls.length, 3, 'the second look-up of a card asks nothing');
});

test('a card with no usable id is not looked up, and a site that is down throws without being remembered', async () => {
  const never = async () => { throw new Error('should not be asked'); };
  assert.equal(await lookUpCardText({ id: '', game: 'mtg' }, never), '');
  assert.equal(await lookUpCardText(null, never), '');
  assert.equal(await lookUpCardText({ id: 'mtg-not-a-uuid', game: 'mtg' }, never), '');
  assert.equal(await lookUpCardText({ id: 'ygo-abc', game: 'yugioh' }, never), '');
  assert.equal(await lookUpCardText({ id: 'xyz-1', game: 'digimon' }, never), '');
  const id = 'mtg-aaaaaaaa-2222-4333-8444-555555555555';
  await assert.rejects(lookUpCardText({ id, game: 'mtg' }, async () => reply({}, 503)), /503/);
  assert.equal(await lookUpCardText({ id, game: 'mtg' }, async () => reply({ name: 'Back', type_line: 'Land', oracle_text: '' })), 'Back\nLand', 'asked again after the failure');
});

test("Magic's {symbols} become pictures, and everything else is escaped", () => {
  assert.equal(manaSymbolUrl('T'), 'https://svgs.scryfall.io/card-symbols/T.svg');
  assert.equal(manaSymbolUrl('W/U'), 'https://svgs.scryfall.io/card-symbols/WU.svg');
  assert.equal(manaSymbolUrl('B/P'), 'https://svgs.scryfall.io/card-symbols/BP.svg');
  const html = manaSymbolsHtml('{2}{B}, {T}: Add {B}.\nGets +1/+1 <b>');
  assert.equal((html.match(/<img class="mana"/g) || []).length, 4);
  assert.ok(html.includes('src="https://svgs.scryfall.io/card-symbols/2.svg" alt="{2}"'));
  assert.ok(html.includes('alt="{T}"'));
  assert.ok(html.includes('.\nGets +1/+1 &lt;b&gt;'), 'text and line breaks are kept, markup is escaped');
  assert.equal(manaSymbolsHtml('{W/U/P} {foo} {} <script>'), '<img class="mana" src="https://svgs.scryfall.io/card-symbols/WUP.svg" alt="{W/U/P}" loading="lazy"> {foo} {} &lt;script&gt;');
  assert.equal(manaSymbolsHtml(''), '');
});
