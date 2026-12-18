import test from 'node:test';
import assert from 'node:assert/strict';
import { energyCostsHtml, energySymbolHtml } from '../js/energySymbols.js';
import { cardTextHtml } from '../js/cardText.js';

test('an energy cost in brackets becomes one symbol per energy, labelled with its type', () => {
  const html = energyCostsHtml('Thunder Jolt [Lightning Colorless Colorless]  30');
  assert.equal((html.match(/class="energy"/g) || []).length, 3);
  assert.ok(html.includes('aria-label="Lightning"') && html.includes('aria-label="Colorless"'));
  assert.ok(html.startsWith('Thunder Jolt <span class="energy-cost">') && html.endsWith('</span>  30'));
  assert.ok(!html.includes('['), 'the brackets go');
});

test('every energy type has a symbol; anything else in brackets is left alone', () => {
  for (const t of ['Colorless', 'Darkness', 'Dragon', 'Fairy', 'Fighting', 'Fire', 'Grass', 'Lightning', 'Metal', 'Psychic', 'Water']) {
    assert.ok(energySymbolHtml(t).includes(`aria-label="${t}"`), t);
  }
  assert.equal(energySymbolHtml('Plasma'), '');
  assert.equal(energyCostsHtml('[Plasma] [Fire Plasma] [] [fire]'), '[Plasma] [Fire Plasma] [] [fire]');
});

test('card text gets both Magic symbols and Pokémon costs, and stays escaped', () => {
  const html = cardTextHtml('Add {B}. <x> [Fire Water]');
  assert.ok(html.includes('alt="{B}"') && html.includes('aria-label="Fire"') && html.includes('aria-label="Water"'));
  assert.ok(html.includes('&lt;x&gt;') && !html.includes('<x>'));
});
