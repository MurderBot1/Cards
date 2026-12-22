/**
 * reportsView.js
 * Reporting a listing or a seller (a sheet with the reason), and the admin's list of open reports with the actions on each one.
 * Whether the signed-in account is an admin comes from the service (/auth/me); the list is only offered to admins.
 */
import { escapeHtml, usd } from './dom.js';
import { getSession } from './session.js';
import { openSheet } from './sheet.js';
import { shopApi } from './shopApi.js';
import { showToast } from './ui.js';

export const REASONS = [
  ['counterfeit', 'Counterfeit or fake card'],
  ['misleading', 'Misleading listing (condition, photo, price)'],
  ['scam', 'Looks like a scam'],
  ['abuse', 'Abusive or rude'],
  ['other', 'Something else'],
];

export const ACTION_LABELS = { dismiss: 'Dismiss', 'remove-listing': 'Remove the listing', 'remove-review': 'Remove the review', 'suspend-seller': 'Suspend the seller', 'release-payment': 'Pay the seller', 'refund-buyer': 'Refund the buyer' };

// why an order was put in front of an admin (filed by the service, not picked by a person)
const ORDER_REASONS = [
  ['not_received', 'Buyer says it has not arrived'],
  ['tracking_wrong_destination', 'Tracking goes to another address'],
  ['tracking_too_old', 'Tracking is older than the order'],
  ['tracking_unverified', 'Tracking could not be checked'],
  ['seller_suspended', 'Seller suspended'],
  ['reversal_failed', 'Refunded in Stripe, but the seller was not charged back'],
];

/** The actions an admin can take on a report: a listing report can take the listing down; a seller report can't. */
export function actionsFor(report) {
  const list = report.kind === 'listing' && report.listing && report.listing.status !== 'removed' ? ['remove-listing'] : [];
  if (report.order && ['awaiting_shipment', 'shipped', 'delivered'].includes(report.order.status)) {
    if (report.order.status !== 'awaiting_shipment') list.push('release-payment');
    list.push('refund-buyer');
  }
  if (report.review && !report.review.removed) list.push('remove-review');
  if (!report.sellerSuspended && report.kind !== 'review') list.push('suspend-seller');   // a review is about the seller, not by them
  list.push('dismiss');
  return list;
}

let admin = false;
let root = null;

export const isAdminUser = () => admin;

/**
 * The sheet for reporting a listing (`listing`: its id) and/or its seller (`seller`: the username): with both, the person picks
 * which. Or a review (`review`: its id).
 */
export function openReport({ listing, seller, review, label }) {
  const session = getSession();
  if (!session) { showToast('Sign in to report', 2600); return; }
  const sheet = openSheet({ title: 'Report' });
  const what = [listing && ['listing', listing, 'This listing'], seller && ['seller', seller, `The seller (${seller})`], review && ['review', review, 'This review']].filter(Boolean);
  sheet.body.innerHTML = `
    <p class="field-hint">${escapeHtml(label || '')}</p>
    ${what.length > 1 ? `<label class="field-label" for="report-what">Report</label><select class="field-input" id="report-what">${what.map(([k, , t], i) => `<option value="${i}">${escapeHtml(t)}</option>`).join('')}</select>` : ''}
    <label class="field-label" for="report-reason">What's wrong?</label>
    <select class="field-input" id="report-reason">${REASONS.map(([v, t]) => `<option value="${v}">${escapeHtml(t)}</option>`).join('')}</select>
    <label class="field-label" for="report-note">More detail (optional)</label>
    <textarea class="field-input" id="report-note" rows="3" maxlength="500"></textarea>
    <div class="sheet-actions"><button class="btn btn-secondary" type="button" data-role="cancel">Cancel</button><button class="btn btn-primary" type="button" data-role="send">Send report</button></div>`;
  sheet.body.querySelector('[data-role="cancel"]').addEventListener('click', () => sheet.close());
  const send = sheet.body.querySelector('[data-role="send"]');
  send.addEventListener('click', async () => {
    send.disabled = true;
    try {
      const picked = what[Number((sheet.body.querySelector('#report-what') || { value: 0 }).value)];
      await shopApi.report(picked[0], picked[1], sheet.body.querySelector('#report-reason').value, sheet.body.querySelector('#report-note').value);
      sheet.close();
      showToast('Thanks, we will take a look', 3000);
    } catch (err) {
      send.disabled = false;
      showToast(err.offline ? "You're offline" : err.message || "Couldn't send that", 3500);
    }
  });
}

function reportHtml(r) {
  const what = r.kind === 'review'
    ? `Review of ${escapeHtml(r.seller)}: ${r.review ? `${r.review.rating}/5 “${escapeHtml(r.review.comment)}”${r.review.removed ? ' (removed)' : ''}` : '(gone)'}`
    : r.kind === 'listing'
    ? `Listing: ${escapeHtml(r.listing ? r.listing.name : '(gone)')}${r.listing && r.listing.status === 'removed' ? ' (removed)' : ''} by ${escapeHtml(r.seller)}`
    : r.kind === 'order'
      ? `Order ${escapeHtml(r.order ? `${r.order.groupId} (${usd(r.order.totalCents)}, ${r.order.status.replace('_', ' ')})` : '(gone)')} from ${escapeHtml(r.seller)}`
      : `Seller: ${escapeHtml(r.seller)}${r.sellerSuspended ? ' (suspended)' : ''}`;
  const reason = (r.reasons || [r.reason]).map((code) => ([...REASONS, ...ORDER_REASONS].find(([v]) => v === code) || [code, code])[1]).join(', ');
  const buttons = r.status === 'open'
    ? actionsFor(r).map((a) => `<button class="btn btn-small ${a === 'dismiss' ? 'btn-secondary' : 'btn-primary'}" type="button" data-act="${a}">${ACTION_LABELS[a]}</button>`).join('')
    : `<span class="setting-hint">${escapeHtml(r.status)}${r.action ? ` · ${escapeHtml(r.action)}` : ''}</span>`;
  return `<div class="report-card" data-id="${escapeHtml(r.id)}">
    <p class="report-what">${what}</p>
    <p class="report-why">${escapeHtml(reason)} · from ${escapeHtml(r.reporter)}${r.count > 1 ? ` · ${r.count} reports` : ''}</p>
    ${r.note ? `<p class="report-note">“${escapeHtml(r.note)}”</p>` : ''}
    <div class="report-actions">${buttons}</div>
  </div>`;
}

// how many pages of the queue are shown ("Show more" adds one)
let pages = 1;

async function drawReports() {
  if (!root) return;
  if (!admin) { root.innerHTML = '<p class="setting-hint">Only admins see reports.</p>'; return; }
  root.innerHTML = '<div class="skeleton cart-skel"></div>';
  try {
    const reports = [];
    let more = false;
    for (let page = 0; page < pages; page++) {
      const got = await shopApi.adminReports('open', reports.length);
      reports.push(...got.reports);
      more = !!got.hasMore;
      if (!more) break;
    }
    root.innerHTML = reports.length
      ? reports.map(reportHtml).join('') + (more ? '<button class="btn btn-secondary btn-small" type="button" data-role="more">Show more</button>' : '')
      : '<p class="setting-hint">No open reports.</p>';
  } catch (err) {
    root.innerHTML = `<p class="field-hint field-hint--error">${escapeHtml(err.offline ? "You're offline" : err.message || "Couldn't load the reports")}</p>`;
  }
}

async function checkAdmin() {
  const session = getSession();
  let now = false;
  if (session) {
    try { now = !!(await shopApi.me()).admin; } catch (e) { now = false; }
  }
  if (now !== admin) {
    admin = now;
    window.dispatchEvent(new CustomEvent('binder:admin', { detail: admin }));
  }
}

export function initReports() {
  root = document.getElementById('reports-root');
  if (!root) return;
  root.addEventListener('click', async (e) => {
    if (e.target.closest('[data-role="more"]')) { pages++; drawReports(); return; }
    const button = e.target.closest('[data-act]');
    const card = button && button.closest('.report-card');
    if (!card) return;
    button.disabled = true;
    try {
      await shopApi.adminAction(card.dataset.id, button.dataset.act);
      showToast('Done', 1800);
    } catch (err) {
      showToast(err.message || "Couldn't do that", 3200);
    }
    drawReports();
  });
  window.addEventListener('binder:session', () => { checkAdmin(); });
  window.addEventListener('binder:settings-open', (e) => { if (e.detail === 'reports') drawReports(); });
  window.addEventListener('binder:retry', () => { if (root.offsetParent !== null) drawReports(); });
  checkAdmin();
}
