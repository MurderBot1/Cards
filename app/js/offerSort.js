/**
 * offerSort.js
 * The orders the offers for one card can be shown in. Pure: returns a new sorted array.
 */
const CONDITION_RANK = { 'Near Mint': 0, 'Lightly Played': 1, 'Moderately Played': 2, 'Heavily Played': 3, Damaged: 4 };

export const OFFER_SORTS = [
  { value: 'price', label: 'Price: low to high' },
  { value: 'condition', label: 'Condition: best first' },
  { value: 'rating', label: 'Seller rating' },
];

const rankOf = (l) => (l.condition in CONDITION_RANK ? CONDITION_RANK[l.condition] : 9);
const ratingOf = (l) => (l.sellerRating && Number(l.sellerRating.average)) || 0;

/** `offers` ordered by `key`; ties fall back to the lowest price, so the order is always predictable. */
export function sortOffers(offers, key) {
  const byPrice = (a, b) => a.priceCents - b.priceCents;
  const compare = key === 'condition' ? (a, b) => rankOf(a) - rankOf(b) || byPrice(a, b)
    : key === 'rating' ? (a, b) => ratingOf(b) - ratingOf(a) || byPrice(a, b)
      : byPrice;
  return [...offers].sort(compare);
}
