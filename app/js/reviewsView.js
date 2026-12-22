/**
 * reviewsView.js
 * Seller ratings: the stars shown on offers and orders, the sheet where a buyer rates a delivered order, and the sheet listing a seller's reviews.
 */
import { escapeHtml } from './dom.js';
import { dateText } from './orderText.js';
import { openSheet } from './sheet.js';
import { openReport } from './reportsView.js';
import { shopApi } from './shopApi.js';
import { showToast } from './ui.js';

/** "★★★★☆" for a rating from 0 to 5 (rounded to the nearest star). */
export function starsText(rating) {
  const n = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}

/** The small "★ 4.5 (12)" label for a seller's rating ({ average, count }) or '' when nobody has reviewed them. */
export function ratingLabel(rating) {
  if (!rating || !rating.count) return '';
  return `★ ${rating.average.toFixed(1)} (${rating.count})`;
}

/** The sheet where a buyer rates the seller of a delivered order. `onDone()` runs after the review is saved. */
export function openReviewSheet({ groupId, seller, onDone }) {
  const sheet = openSheet({ title: `Review ${seller}` });
  sheet.body.innerHTML = `
    <p class="field-hint">How was your order from ${escapeHtml(seller)}?</p>
    <div class="star-pick" role="radiogroup" aria-label="Rating">${[1, 2, 3, 4, 5].map((n) => `<button class="star-btn" type="button" role="radio" aria-checked="false" aria-label="${n} star${n === 1 ? '' : 's'}" data-n="${n}">☆</button>`).join('')}</div>
    <label class="field-label" for="review-comment">Comment (optional)</label>
    <textarea class="field-input" id="review-comment" rows="3" maxlength="500" placeholder="Condition as described? Packed well? Shipped fast?"></textarea>
    <div class="sheet-actions"><button class="btn btn-secondary" type="button" data-role="cancel">Cancel</button><button class="btn btn-primary" type="button" data-role="send" disabled>Send review</button></div>`;
  let rating = 0;
  const stars = [...sheet.body.querySelectorAll('.star-btn')];
  const send = sheet.body.querySelector('[data-role="send"]');
  const paint = () => {
    stars.forEach((b) => {
      const on = Number(b.dataset.n) <= rating;
      b.textContent = on ? '★' : '☆';
      b.setAttribute('aria-checked', String(Number(b.dataset.n) === rating));
    });
    send.disabled = rating === 0;
  };
  stars.forEach((b) => b.addEventListener('click', () => { rating = Number(b.dataset.n); paint(); }));
  sheet.body.querySelector('[data-role="cancel"]').addEventListener('click', () => sheet.close());
  send.addEventListener('click', async () => {
    send.disabled = true;
    try {
      await shopApi.review(groupId, rating, sheet.body.querySelector('#review-comment').value);
      sheet.close();
      showToast('Thanks for the review', 2600);
      if (onDone) onDone();
    } catch (err) {
      send.disabled = false;
      showToast(err.offline ? "You're offline" : err.message || "Couldn't send that", 3500);
    }
  });
}

/** The sheet listing a seller's reviews. */
export async function openSellerReviews(seller) {
  const sheet = openSheet({ title: seller });
  sheet.body.innerHTML = '<div class="skeleton cart-skel"></div>';
  try {
    const data = await shopApi.sellerReviews(seller);
    sheet.body.innerHTML = data.count
      ? `<p class="reviews-summary"><strong>${data.average.toFixed(1)}</strong> <span aria-hidden="true">${starsText(data.average)}</span> · ${data.count} review${data.count === 1 ? '' : 's'}</p>
         ${data.reviews.map((r) => `<div class="review"><p class="review-stars" aria-label="${r.rating} out of 5">${starsText(r.rating)} <span class="review-date">${escapeHtml(dateText(r.createdAt))}</span></p>${r.comment ? `<p class="review-comment">${escapeHtml(r.comment)}</p><button class="link-btn offer-report" type="button" data-report="${escapeHtml(r.id)}">Report</button>` : ''}</div>`).join('')}`
      : '<p class="setting-hint">No reviews yet.</p>';
    sheet.body.querySelectorAll('[data-report]').forEach((b) => b.addEventListener('click', () => openReport({ review: b.dataset.report, label: `A review of ${seller}` })));
  } catch (err) {
    sheet.body.innerHTML = `<p class="field-hint field-hint--error">${escapeHtml(err.offline ? "You're offline" : err.message || "Couldn't load the reviews")}</p>`;
  }
}
