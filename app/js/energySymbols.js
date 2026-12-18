/**
 * energySymbols.js
 * Pokémon attack costs come from the card site as words ("[Lightning Colorless Colorless]"). Each energy type is drawn as a small
 * round symbol instead: a coloured disc with a simple mark. They are the app's own drawings (nothing is fetched), each with the type's
 * name as its label so it is still read out and can be found.
 */
const TYPES = {
  Colorless: { fill: '#C9C6BC', ink: '#FFFFFF', d: 'M12 5l1.8 5.2L19 12l-5.2 1.8L12 19l-1.8-5.2L5 12l5.2-1.8z' },
  Darkness: { fill: '#2F3B52', ink: '#FFFFFF', d: 'M15 5a7 7 0 1 0 4 9 6 6 0 0 1-4-9z' },
  Dragon: { fill: '#B9862A', ink: '#FFFFFF', d: 'M12 4l6 8-6 8-6-8z' },
  Fairy: { fill: '#E56FA6', ink: '#FFFFFF', d: 'M12 18s-6-3.8-6-8a3.3 3.3 0 0 1 6-1.8A3.3 3.3 0 0 1 18 10c0 4.2-6 8-6 8z' },
  Fighting: { fill: '#BE5A2E', ink: '#FFFFFF', d: 'M6 14l2-6 4-2 5 3 1 5-4 3z' },
  Fire: { fill: '#E8542B', ink: '#FFFFFF', d: 'M12 4c1 3 4 4.5 4 8.2a4 4 0 0 1-8 0c0-1.6.8-2.6 1.6-3.6.2 1 .7 1.6 1.2 1.9C10.9 8 11.2 6 12 4z' },
  Grass: { fill: '#4BA449', ink: '#FFFFFF', d: 'M6 18c0-7 4-11 12-11 0 8-4 12-10 12 0-2 1.5-4.5 4-6-3 1.2-5 3.2-6 5z' },
  Lightning: { fill: '#F5C518', ink: '#1A1A2E', d: 'M13 4L7 13h4l-1 7 7-10h-4z' },
  Metal: { fill: '#8A95A5', ink: '#FFFFFF', d: 'M12 5l5.2 3v6L12 17l-5.2-3V8z' },
  Psychic: { fill: '#A55EC8', ink: '#FFFFFF', d: 'M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm0 3a3 3 0 1 1 0 6 3 3 0 0 1 0-6z', rule: 'evenodd' },
  Water: { fill: '#3B8FE0', ink: '#FFFFFF', d: 'M12 4.5c3 3.7 5 6.1 5 8.5a5 5 0 0 1-10 0c0-2.4 2-4.8 5-8.5z' },
};

const NAMES = Object.keys(TYPES).join('|');
const COST = new RegExp(`\\[((?:${NAMES})(?: (?:${NAMES}))*)\\]`, 'g');

/** The symbol for one energy type, as HTML ('' for a name that is not an energy type). */
export function energySymbolHtml(type) {
  const t = TYPES[type];
  if (!t) return '';
  return `<span class="energy" role="img" aria-label="${type}" title="${type}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="${t.fill}"/><path d="${t.d}" fill="${t.ink}"${t.rule ? ` fill-rule="${t.rule}"` : ''}/></svg></span>`;
}

/** Text that has already been HTML-escaped, with each "[Fire Fire Colorless]" cost turned into its symbols. */
export function energyCostsHtml(escaped) {
  return String(escaped).replace(COST, (all, types) => `<span class="energy-cost">${types.split(' ').map(energySymbolHtml).join('')}</span>`);
}
