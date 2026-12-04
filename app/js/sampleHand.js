/**
 * sampleHand.js
 * "Sample hand": shuffle a deck and draw an opening hand, to see how it plays before it is built. Pure (the shuffle takes a random
 * function, so a test can fix it). Commanders are not in the library (they wait in the command zone), and the sideboard and the
 * maybeboard are not part of the deck.
 */
export const HAND_SIZE = 7;

/** One entry per copy: the cards of the main deck (and not the commander) as a flat list. */
export function libraryOf(cards) {
  const out = [];
  for (const card of cards || []) {
    if (card.board === 'side' || card.board === 'maybe' || card.commander === true) continue;
    const copies = Math.max(0, Math.floor(Number(card.quantity) || 0));
    for (let i = 0; i < copies; i += 1) out.push(card);
  }
  return out;
}

/** A shuffled copy (Fisher–Yates). */
export function shuffle(list, random = Math.random) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * A new game from a deck: { library, hand, mulligans }. Each mulligan draws a fresh seven and (London mulligan) the player then puts
 * that many cards on the bottom; this simply draws `HAND_SIZE - mulligans` cards from the shuffle, which is the hand they end up keeping.
 */
export function deal(cards, mulligans = 0, random = Math.random) {
  const library = shuffle(libraryOf(cards), random);
  const size = Math.max(1, HAND_SIZE - Math.max(0, mulligans));
  return { library: library.slice(size), hand: library.slice(0, size), mulligans };
}

/** The next card of the library into the hand (nothing when the library is empty). */
export function drawOne(game) {
  if (!game.library.length) return game;
  return { ...game, hand: [...game.hand, game.library[0]], library: game.library.slice(1) };
}

/** How many of the hand are lands (the card's type line says "Land"). `typeOf(card)` is its type or ''. */
export function landCount(hand, typeOf) {
  return hand.filter((c) => /\bland\b/i.test(String(typeOf(c) || ''))).length;
}
