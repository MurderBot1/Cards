/**
 * ordersView.js
 * The Orders section of Settings: what the signed-in person has bought, with each seller's parcel, its status and its tracking
 * (a link to the carrier's page); and, for a seller, what they have sold, with what to do next (buy a label through Binder, or type
 * in the tracking number of a parcel they posted themselves). Money is held until a parcel is delivered, then paid to the seller.
 */
import { openReviewSheet, starsText } from './reviewsView.js';
import { artHtml, escapeHtml, usd } from './dom.js';
import { openLink } from './links.js';
import { dateText, groupStatusText, orderStatusText, payoutLine, progressSteps, saleStatusText, statusTone, trackingText } from './orderText.js';
import { getSession } from './session.js';
import { openSheet } from './sheet.js';
import { shopApi } from './shopApi.js';
import { showToast } from './ui.js';

let root = null;
let orders = [];
let sales = [];
let state = 'idle';   // 'idle' | 'loading' | 'error'
let errorText = '';

const stepHtml = (s) => `<li class="${s.done ? 'is-done' : ''}${s.linked ? ' is-linked' : ''}${s.hold ? ' is-hold' : ''}">${s.hold ? '<span aria-hidden="true">\u26a0 </span>' : ''}${escapeHtml(s.label)}${s.done ? '<span class="sr-only"> (done)</span>' : ''}</li>`;

const stepsHtml = (group, options) => {
  const steps = progressSteps(group, options);
  return steps.length ? `<ol class="steps" aria-label="Order progress">${steps.map(stepHtml).join('')}</ol>` : '';
};

const linesHtml = (lines) => lines
  .map((l) => `<div class="order-line"><span class="cart-art cart-art--small">${artHtml(l.image, l.name)}</span><span>${l.qty} × ${escapeHtml(l.name)}${l.foil ? ' (Foil)' : ''}<span class="cart-line-meta"> ${escapeHtml(l.condition)}${l.set ? ` · ${escapeHtml(l.set)} ${escapeHtml(l.number)}` : ''}</span></span><span class="order-line-price">${usd(l.qty * l.priceCents)}</span></div>`)
  .join('');

function trackingHtml(g, { seller = false } = {}) {
  if (!g.trackingNumber) return '';
  return `
    <div class="tracking">
      <p class="tracking-status">${escapeHtml(trackingText(g))}</p>
      <p class="tracking-line">${escapeHtml((g.carrier || '').toUpperCase())} <span class="tracking-number">${escapeHtml(g.trackingNumber)}</span>
        ${g.trackingUrl ? `<button class="link-btn" type="button" data-act="track" data-url="${escapeHtml(g.trackingUrl)}">Track</button>` : ''}
        ${seller && g.labelUrl ? `<button class="link-btn" type="button" data-act="label" data-url="${escapeHtml(g.labelUrl)}">Print label</button>` : ''}</p>
    </div>`;
}

// ---- as a buyer -----------------------------------------------------------------------------------------------------------------

function orderHtml(o) {
  const groups = o.groups.map((g) => `
    <section class="order-group" data-gid="${escapeHtml(g.id)}">
      <div class="order-group-head"><span class="order-seller">From <strong>${escapeHtml(g.seller)}</strong></span><span class="pill" data-tone="${statusTone(g)}">${escapeHtml(groupStatusText(g))}</span></div>
      ${stepsHtml(g)}
      ${g.disputed && (g.status === 'shipped' || g.status === 'delivered') ? '<p class="steps-note">Seller\u2019s payment held</p>' : ''}
      ${linesHtml(g.lines)}
      ${trackingHtml(g)}
      <div class="order-actions">
        ${g.canConfirm ? '<button class="btn btn-secondary btn-small" type="button" data-act="received">I received it</button>' : ''}
        ${g.canDispute ? '<button class="btn btn-secondary btn-small" type="button" data-act="dispute">I didn\u2019t get it</button>' : ''}
        ${g.canCancel ? '<button class="btn btn-secondary btn-small" type="button" data-act="cancel">Cancel &amp; refund</button>' : ''}
        ${g.canReview ? '<button class="btn btn-secondary btn-small" type="button" data-act="review">Review the seller</button>' : ''}
        ${g.review ? `<span class="setting-hint">Your review: <span aria-label="${g.review.rating} out of 5">${starsText(g.review.rating)}</span></span>` : ''}
      </div>
    </section>`).join('');
  return `
    <article class="order">
      <header class="order-head"><span class="order-date">${escapeHtml(dateText(o.createdAt))}<span class="order-state">${escapeHtml(orderStatusText(o))}</span></span><strong class="order-total">${usd(o.totalCents)}</strong></header>
      ${groups}
      <p class="order-foot">Ships to ${escapeHtml(o.shipTo.name)}, ${escapeHtml(o.shipTo.city)} ${escapeHtml(o.shipTo.region)} · Items ${usd(o.itemsCents)} + shipping ${usd(o.shippingCents)}</p>
    </article>`;
}

// ---- as a seller ----------------------------------------------------------------------------------------------------------------

function saleHtml(s) {
  const to = s.shipTo;
  const actions = [];
  if (s.canShip) {
    actions.push('<button class="btn btn-primary btn-small" type="button" data-act="buy-label">Buy shipping label</button>');
    actions.push('<button class="btn btn-secondary btn-small" type="button" data-act="add-tracking">I have a tracking number</button>');
  }
  if (s.canRefund) actions.push('<button class="btn btn-secondary btn-small" type="button" data-act="refund">Refund buyer</button>');
  return `
    <article class="order sale" data-gid="${escapeHtml(s.id)}">
      <header class="order-head"><span class="order-date">${escapeHtml(dateText(s.paidAt))}<span class="order-state">to ${escapeHtml(s.buyer)}</span></span><span class="pill" data-tone="${statusTone(s)}">${escapeHtml(saleStatusText(s))}</span></header>
      ${stepsHtml(s, { seller: true })}
      ${linesHtml(s.lines)}
      <div class="ship-to"><p class="ship-to-title">Ship to</p>
        <p>${escapeHtml(to.name)}<br>${escapeHtml(to.line1)}${to.line2 ? `<br>${escapeHtml(to.line2)}` : ''}<br>${escapeHtml(to.city)} ${escapeHtml(to.region)} ${escapeHtml(to.postal)}${to.phone ? `<br>${escapeHtml(to.phone)}` : ''}</p></div>
      ${trackingHtml(s, { seller: true })}
      <p class="order-foot">${s.status === 'refunded' ? '' : `You receive <strong>${usd(s.payoutCents)}</strong>${s.trackingMode === 'manual' && s.shippingCents ? ' incl. shipping' : ''} · `}<span class="payout-when">${escapeHtml(payoutLine(s))}</span></p>
      <div class="order-actions">${actions.join('')}</div>
    </article>`;
}

// ---- drawing and acting ---------------------------------------------------------------------------------------------------------

function draw() {
  if (!root) return;
  if (!getSession()) { root.innerHTML = '<p class="setting-hint">Sign in to see your orders.</p>'; return; }
  if (state === 'loading' && !orders.length && !sales.length) { root.innerHTML = '<div class="skeleton cart-skel"></div><div class="skeleton cart-skel"></div>'; return; }
  if (state === 'error') { root.innerHTML = `<p class="field-hint field-hint--error">${escapeHtml(errorText)}</p><button class="btn btn-secondary" type="button" data-act="retry">Try again</button>`; return; }
  const bought = orders.length
    ? orders.map(orderHtml).join('')
    : '<p class="setting-hint">No orders yet.</p>';
  root.innerHTML = `
    <h4 class="orders-title">Your orders</h4>
    ${bought}
    ${sales.length ? `<h4 class="orders-title">Your sales</h4>${sales.map(saleHtml).join('')}` : ''}`;
}

/** Fetches orders and sales and draws them. */
export async function refreshOrders() {
  if (!root) return;
  if (!getSession()) { orders = []; sales = []; draw(); return; }
  state = 'loading';
  draw();
  try {
    const [bought, sold] = await Promise.all([shopApi.orders(), shopApi.sales().catch(() => ({ sales: [] }))]);
    orders = bought.orders;
    sales = sold.sales;
    state = 'idle';
  } catch (err) {
    state = 'error';
    errorText = err.offline ? "You're offline" : err.message || "Couldn't load your orders";
  }
  draw();
}

function openTrackingSheet(groupId) {
  const sheet = openSheet({ title: 'Add tracking' });
  sheet.body.innerHTML = `
    <p class="field-hint">Post it, then add the tracking number. You&rsquo;re paid on delivery.</p>
    <label class="field-label">Carrier</label>
    <select class="field-input" data-f="carrier"><option>USPS</option><option>UPS</option><option>FedEx</option><option>DHL</option><option value="">Other…</option></select>
    <input class="field-input hidden" data-f="other" type="text" maxlength="40" placeholder="Carrier name">
    <label class="field-label">Tracking number</label>
    <input class="field-input" data-f="number" type="text" maxlength="40" autocomplete="off" placeholder="e.g. 9400 1118 9922 4567">
    <p class="field-hint field-hint--error hidden" data-role="error"></p>
    <div class="sheet-actions"><button class="btn btn-secondary" type="button" data-role="cancel">Cancel</button><button class="btn btn-primary" type="button" data-role="save">Mark as shipped</button></div>`;
  const f = (name) => sheet.body.querySelector(`[data-f="${name}"]`);
  const error = sheet.body.querySelector('[data-role="error"]');
  f('carrier').addEventListener('change', () => f('other').classList.toggle('hidden', f('carrier').value !== ''));
  sheet.body.querySelector('[data-role="cancel"]').addEventListener('click', () => sheet.close());
  const save = sheet.body.querySelector('[data-role="save"]');
  save.addEventListener('click', async () => {
    const carrier = f('carrier').value || f('other').value;
    save.disabled = true;
    try {
      await shopApi.ship(groupId, carrier, f('number').value);
      sheet.close();
      showToast('Marked as shipped', 2600);
      refreshOrders();
    } catch (err) {
      error.textContent = err.message || "Couldn't save that";
      error.classList.remove('hidden');
      save.disabled = false;
    }
  });
}

const armed = new Map();   // a destructive button needs a second tap within a few seconds

async function onClick(e) {
  const button = e.target.closest('[data-act]');
  if (!button) return;
  const act = button.dataset.act;
  const groupId = (button.closest('[data-gid]') || {}).dataset && button.closest('[data-gid]').dataset.gid;
  if (act === 'retry') { refreshOrders(); return; }
  if (act === 'review') {
    const seller = (button.closest('.order-group').querySelector('.order-seller strong') || {}).textContent || 'the seller';
    openReviewSheet({ groupId, seller, onDone: refreshOrders });
    return;
  }
  if (act === 'track' || act === 'label') { openLink(button.dataset.url); return; }
  if (act === 'add-tracking') { openTrackingSheet(groupId); return; }
  const confirm = { cancel: 'Tap again to cancel & refund', refund: 'Tap again to refund the buyer', dispute: 'Tap again to report it missing' }[act];
  if (confirm && armed.get(groupId + act) !== true) {
    armed.set(groupId + act, true);
    const label = button.innerHTML;
    button.textContent = confirm;
    setTimeout(() => { armed.delete(groupId + act); if (button.isConnected) button.innerHTML = label; }, 3500);
    return;
  }
  armed.delete(groupId + act);
  button.disabled = true;
  try {
    if (act === 'received') await shopApi.received(groupId);
    if (act === 'dispute') await shopApi.notReceived(groupId);
    if (act === 'cancel') await shopApi.cancelGroup(groupId);
    if (act === 'refund') await shopApi.refund(groupId);
    if (act === 'buy-label') {
      await shopApi.buyLabel(groupId);
      showToast('Label bought: print it and send the parcel', 3500);
    }
    if (act === 'received') showToast('Thanks for confirming', 3000);
    if (act === 'dispute') showToast('Reported', 3000);
    if (act === 'cancel') showToast('Order cancelled: the money is on its way back', 3500);
    if (act === 'refund') showToast('Refunded', 3000);
  } catch (err) {
    showToast(err.message || 'That did not work', 4500);
    if (act === 'buy-label') showToast((err.message || '') + ' You can enter a tracking number instead.', 5000);
  }
  refreshOrders();
}

export function initOrders() {
  root = document.getElementById('orders-root');
  if (!root) return;
  root.addEventListener('click', onClick);
  window.addEventListener('binder:retry', () => { if (state === 'error') refreshOrders(); });
  window.addEventListener('binder:session', () => { orders = []; sales = []; draw(); });
  window.addEventListener('binder:settings-open', (e) => { if (e.detail === 'orders') refreshOrders(); });
  // coming back to the app (from the browser, after paying or shipping) while the orders are on screen
  document.addEventListener('visibilitychange', () => { if (!document.hidden && root && root.offsetParent !== null && getSession()) refreshOrders(); });
  draw();
}
