// Double-faced cards (transform, modal, reversible): the catalog keeps the front as the card and the back as a hidden
// second picture. The card sheet asks the local backend for that picture by the card's catalog id and, when there is
// one, offers a "Flip card" button. The website has no catalog of its own, so there it just finds nothing.

const cache = new Map();   // catalog id -> back picture ('' = single-faced)

// The back picture's URL for `card`, or ''. `fetchBack(uid)` resolves to { image }. A failed lookup is not remembered
// (the next look may work); only an answer is.
export async function backImageFor(card, fetchBack) {
  if (!card || card.game !== 'mtg' || typeof card.uid !== 'string' || !card.uid) return '';
  if (cache.has(card.uid)) return cache.get(card.uid);
  let url = '';
  try {
    const reply = await fetchBack(card.uid);
    url = reply && typeof reply.image === 'string' && /^https:\/\//.test(reply.image) ? reply.image : '';
  } catch (e) {
    return '';
  }
  cache.set(card.uid, url);
  return url;
}

export const flipLabel = (showingBack) => (showingBack ? 'Show front' : 'Flip card');

// The picture to show: the back when asked for and there is one, else the front.
export const faceImage = (card, backImage, showingBack) => (showingBack && backImage ? backImage : (card && card.image) || '');

export function forgetBackImages() { cache.clear(); }
