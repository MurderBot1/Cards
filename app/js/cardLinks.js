/**
 * cardLinks.js
 * Where to read more about a card on the web: a search on a site that knows the game. Pure.
 */
const SITES = {
  mtg: { site: 'Scryfall', url: (name) => `https://scryfall.com/search?q=${encodeURIComponent(`!"${name}"`)}` },
  yugioh: { site: 'YGOPRODeck', url: (name) => `https://ygoprodeck.com/search/?&name=${encodeURIComponent(name)}` },
  pokemon: { site: 'Pokémon TCG', url: (name) => `https://www.pokemon.com/us/pokemon-tcg/pokemon-cards/?cardName=${encodeURIComponent(name)}` },
};

/** { site, url } for a card, or null for a game that has no site known. */
export function cardLink(card) {
  const entry = card && card.name ? SITES[card.game] : null;
  return entry ? { site: entry.site, url: entry.url(String(card.name)) } : null;
}
