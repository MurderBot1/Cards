/**
 * cartView.js
 * The cart and checkout. The cart lives on the account (so it follows a person between devices); this file keeps a copy for the
 * badge on the market page and draws the cart and checkout sheets. Paying happens on Stripe's own page (or PayPal's): the person
 * is sent there and comes back to "/?checkout=success&order=..." (handleCheckoutReturn). Card numbers are never typed into Binder.
 */
import { addressFormHtml, addressSuggestions, readAddressForm, wireAddressForm } from './addressForm.js';
import { artHtml, escapeHtml, usd } from './dom.js';
import { goToPayment } from './links.js';
import { getSession } from './session.js';
import { openSheet } from './sheet.js';
import { getSellerState } from './shop.js';
import { shopApi } from './shopApi.js';
import { cleanShipTo } from './shopInput.js';
import { showToast } from './ui.js';

let cart = null;   // the last cart the service sent: { items, groups, itemsCents, cardCount }

const badge = () => document.getElementById('header-cart-count');

let shownCount = null;   // (null until the first cart arrives: loading the app with items in the cart is not an "added")

function updateBadge() {
  const el = badge();
  if (!el) return;
  const n = cartCount();
  el.textContent = n > 99 ? '99+' : String(n);
  el.classList.toggle('hidden', n === 0);
  el.setAttribute('aria-hidden', 'true');   // the count is in the button's name instead
  const button = document.getElementById('header-cart');
  if (button) button.setAttribute('aria-label', n > 0 ? `Open your cart, ${n} ${n === 1 ? 'card' : 'cards'}` : 'Open your cart');
  if (shownCount !== null && n > shownCount) {   // something was added: the badge pops and the cart button gives a little bump
    for (const target of [el, document.getElementById('header-cart')]) {
      if (!target) continue;
      const cls = target === el ? 'pop' : 'bump';
      target.classList.remove(cls);
      void target.offsetWidth;
      target.classList.add(cls);
    }
  }
  shownCount = n;
}

/** How many cards are in the cart that can still be bought. */
export function cartCount() {
  return cart ? cart.items.reduce((n, i) => n + (i.unavailable ? 0 : Math.min(i.qty, i.available)), 0) : 0;
}

/** How many of one listing are in the cart. */
export function cartQty(listingId) {
  const item = cart && cart.items.find((i) => i.listingId === listingId);
  return item ? item.qty : 0;
}

async function apply(promise) {
  cart = await promise;
  updateBadge();
  drawCartPage();
  return cart;
}

/** Sets how many of a listing are in the cart (0 takes it out). Throws the service's message when it can't. */
export function changeCart(listingId, qty) {
  return apply(shopApi.setCart(listingId, qty));
}

export async function refreshCart() {
  if (!getSession()) {
    cart = null;
    updateBadge();
    drawCartPage();
    return null;
  }
  try {
    return await apply(shopApi.cart());
  } catch (e) {
    return cart;
  }
}

function goToSettings(section) {
  window.dispatchEvent(new CustomEvent('binder:goto', { detail: { tab: 'settings', section } }));
}

/** True when signed in; otherwise says so and points at the Account section. */
export function requireSignIn(what = 'buy') {
  if (getSession()) return true;
  showToast(`Sign in (Account section) to ${what}`, 3200);
  goToSettings('account');
  return false;
}

export function initCart() {
  const button = document.getElementById('header-cart');
  if (button) button.addEventListener('click', () => openCart());
  const page = document.getElementById('cart-page-root');
  if (page) page.addEventListener('click', onCartPageClick);
  window.addEventListener('binder:session', () => refreshCart());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshCart(); });   // the cart changes after paying
  refreshCart();
}

// ---- the cart page -----------------------------------------------------------------------------------------------------------

function lineHtml(item) {
  const l = item.listing;
  const buyable = !item.unavailable;
  const note = item.unavailable
    ? '<span class="cart-warn">No longer for sale</span>'
    : item.short
      ? `<span class="cart-warn">Only ${item.available} left</span>`
      : '';
  return `
    <div class="cart-line${buyable ? '' : ' is-gone'}" data-id="${escapeHtml(item.listingId)}">
      <span class="cart-art">${artHtml(l && l.image, l && l.name)}</span>
      <span class="cart-line-main">
        <span class="cart-line-name">${escapeHtml(l ? l.name : 'A card')}</span>
        <span class="cart-line-meta">${l ? `${escapeHtml(l.condition)}${l.foil ? ' · Foil' : ''}${l.set ? ` · ${escapeHtml(l.set)} ${escapeHtml(l.number)}` : ''}` : ''}</span>
        ${note}
      </span>
      <span class="cart-line-side">
        <span class="cart-line-price">${buyable ? usd(item.lineCents) : ''}</span>
        ${buyable
          ? `<span class="stepper"><button type="button" data-act="dec" aria-label="One fewer">&minus;</button><span>${item.qty}</span><button type="button" data-act="inc" aria-label="One more">+</button></span>`
          : '<button type="button" class="link-btn" data-act="remove">Remove</button>'}
      </span>
    </div>`;
}

function cartHtml() {
  if (!cart || !cart.items.length) {
    return `<div class="empty-state"><div class="empty-icon"><svg viewBox="0 0 24 24"><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.4a2 2 0 002 1.6h8.1a2 2 0 002-1.6L21 7H6"/></svg></div>
      <h2>Your cart is empty</h2><p>Cards you add show up here.</p><button class="btn btn-primary btn-small empty-cta" type="button" data-act="shop">Browse the Shop</button></div>`;
  }
  const bySeller = new Map();
  for (const item of cart.items) {
    const key = item.listing ? item.listing.seller : '';
    if (!bySeller.has(key)) bySeller.set(key, []);
    bySeller.get(key).push(item);
  }
  const groups = [...bySeller.entries()].map(([seller, items], i) => `
    <section class="cart-group" style="--i:${Math.min(i, 6)}">
      <p class="cart-seller">${seller ? `From <strong>${escapeHtml(seller)}</strong>` : 'No longer for sale'}</p>
      ${items.map(lineHtml).join('')}
    </section>`).join('');
  const blocked = cart.items.some((i) => i.unavailable || i.short);
  const n = cart.cardCount;
  return `
    <div class="cart-head"><h2 class="cart-title">${n} card${n === 1 ? '' : 's'}</h2><button class="link-btn link-btn--danger" type="button" data-act="clear">Empty cart</button></div>
    ${groups}
    <p class="cart-note">Shipping is added at checkout.</p>
    ${blocked ? '<p class="field-hint field-hint--error">Fix the highlighted lines to check out.</p>' : ''}
    <div class="cart-bar">
      <div class="cart-bar-total"><span>Subtotal</span><strong>${usd(cart.itemsCents)}</strong></div>
      <button class="btn btn-primary" type="button" data-act="checkout" ${blocked || !n ? 'disabled' : ''}>Checkout</button>
    </div>`;
}

/** Goes to the cart page (asks to sign in first). */
export function openCart() {
  if (!requireSignIn('use the cart')) return;
  window.dispatchEvent(new CustomEvent('binder:goto', { detail: { tab: 'cart' } }));
}

let cartEnter = false;

function cartPageRoot() {
  return document.getElementById('cart-page-root');
}

/** Redraws the cart page from the last cart the service sent (does nothing while another page is showing). */
function drawCartPage() {
  const root = cartPageRoot();
  if (!root) return;
  const view = root.closest('.view');
  if (view && !view.classList.contains('is-active')) return;
  root.classList.toggle('is-entering', cartEnter);   // the groups rise in when the page is opened, not on every change
  cartEnter = false;
  root.innerHTML = getSession() ? cartHtml() : '<div class="empty-state"><h2>Sign in to use the cart</h2><p>Open Settings, then Account.</p></div>';
}

/** Called when the cart page is shown: a fresh cart from the service. */
export async function renderCartPage() {
  const root = cartPageRoot();
  if (!root) return;
  root.innerHTML = '<div class="skeleton cart-skel"></div><div class="skeleton cart-skel"></div>';
  cartEnter = true;
  await refreshCart();
  drawCartPage();
}

async function onCartPageClick(e) {
  const button = e.target.closest('[data-act]');
  if (!button) return;
  const act = button.dataset.act;
  const row = button.closest('.cart-line');
  try {
    if (act === 'checkout') { openCheckout(null); return; }
    if (act === 'clear') { await apply(shopApi.clearCart()); return; }
    if (act === 'shop') { window.dispatchEvent(new CustomEvent('binder:goto', { detail: { tab: 'shop' } })); return; }
    const id = row && row.dataset.id;
    const item = cart && cart.items.find((i) => i.listingId === id);
    if (!item) return;
    if (act === 'remove') await changeCart(id, 0);
    if (act === 'dec') await changeCart(id, item.qty - 1);
    if (act === 'inc') {
      if (item.qty >= item.available) { showToast("That's all they have", 2200); return; }
      await changeCart(id, item.qty + 1);
    }
  } catch (err) {
    showToast(err.message || "Couldn't change the cart", 3200);
  }
}

// ---- checkout ---------------------------------------------------------------------------------------------------------------

function quoteHtml(quote) {
  const groups = quote.groups.map((g) => `
    <section class="cart-group">
      <p class="cart-seller">From <strong>${escapeHtml(g.seller)}</strong></p>
      ${g.lines.map((l) => `<div class="quote-row"><span>${l.qty} × ${escapeHtml(l.name)}</span><span>${usd(l.qty * l.priceCents)}</span></div>`).join('')}
      <div class="quote-row quote-row--ship"><span>Shipping${g.shippingService ? ` · ${escapeHtml(g.shippingService)}` : ''}${g.shippingMode === 'shippo' ? ' (estimate)' : ''}</span><span>${usd(g.shippingCents)}</span></div>
    </section>`).join('');
  const problems = quote.problems.map((p) => `<p class="field-hint field-hint--error">${escapeHtml(p)}</p>`).join('');
  return `
    ${groups}
    <div class="cart-total"><span>Total</span><strong>${usd(quote.totalCents)}</strong></div>
    ${problems}`;
}

const LOCK_ICON = '<svg class="mini-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>';
const EXTERNAL_ICON = '<svg class="mini-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/></svg>';

/** The two-step header of the checkout sheet: step 1 is the address, step 2 the review and payment. */
const stepsHeader = (current) => `
  <ol class="checkout-steps" aria-label="Checkout steps">
    <li class="${current === 1 ? 'is-current' : 'is-done'}"><span>${current === 1 ? '1' : '✓'}</span>Address</li>
    <li class="${current === 2 ? 'is-current' : ''}"><span>2</span>Review &amp; pay</li>
  </ol>`;

/** The checkout sheet: where it goes, what shipping costs, then off to Stripe (or PayPal) to pay. */
export async function openCheckout(cartSheet) {
  const sheet = openSheet({ title: 'Checkout' });
  sheet.body.innerHTML = '<div class="skeleton cart-skel"></div>';
  let buyer;
  try {
    buyer = await shopApi.buyer();
  } catch (err) {
    sheet.body.innerHTML = `<p class="field-hint field-hint--error">${escapeHtml(err.message || "Couldn't load checkout")}</p>`;
    return;
  }
  let address = buyer.address;
  const payments = buyer.payments || {};

  const drawAddress = (error = '') => {
    sheet.body.innerHTML = `
      ${stepsHeader(1)}
      <div id="checkout-address">${addressFormHtml(address)}</div>
      <p class="field-hint field-hint--error ${error ? '' : 'hidden'}" id="checkout-error">${escapeHtml(error)}</p>
      <div class="sheet-actions"><button class="btn btn-primary" type="button" id="checkout-review">Continue</button></div>`;
    wireAddressForm(sheet.body.querySelector('#checkout-address'), addressSuggestions(buyer.address, getSellerState().seller), shopApi.suggestAddress);
    sheet.body.querySelector('#checkout-review').addEventListener('click', review);
  };

  async function review() {
    const typed = readAddressForm(sheet.body.querySelector('#checkout-address'));
    const checked = cleanShipTo(typed);
    if (checked.error) { drawAddressKeep(typed, checked.error); return; }
    address = checked.address;
    sheet.body.querySelector('#checkout-review').disabled = true;
    try {
      const quote = await shopApi.quote(address);
      drawReview(quote);
    } catch (err) {
      drawAddressKeep(typed, err.message || "Couldn't work out the shipping");
    }
  }
  const drawAddressKeep = (typed, error) => {
    address = typed;
    drawAddress(error);
  };

  function drawReview(quote) {
    const blocked = quote.problems.length > 0;
    sheet.body.innerHTML = `
      ${stepsHeader(2)}
      <div class="ship-card">
        <div><p class="ship-card-title">Ship to</p><p class="ship-card-name">${escapeHtml(address.name)}</p><p class="ship-card-line">${escapeHtml(address.line1)}${address.line2 ? `, ${escapeHtml(address.line2)}` : ''}, ${escapeHtml(address.city)} ${escapeHtml(address.region)} ${escapeHtml(address.postal)}</p></div>
        <button class="link-btn" type="button" id="checkout-edit">Change</button>
      </div>
      ${quoteHtml(quote)}
      <div class="sheet-actions sheet-actions--stack">
        <button class="btn btn-primary pay-btn" type="button" data-pay="stripe" title="Opens Stripe\u2019s secure payment page" ${blocked || !payments.stripe ? 'disabled' : ''}>${LOCK_ICON}<span>Pay ${usd(quote.totalCents)} on Stripe</span>${EXTERNAL_ICON}</button>
        ${payments.paypal ? `<button class="btn btn-secondary" type="button" data-pay="paypal" ${blocked ? 'disabled' : ''}>PayPal or Venmo</button>` : ''}
      </div>
      ${!payments.stripe ? `<p class="field-hint field-hint--error">${escapeHtml(payments.stripeProblem || "Payments aren't switched on yet")}</p>` : ''}`;
    sheet.body.querySelector('#checkout-edit').addEventListener('click', () => drawAddress());
    sheet.body.querySelectorAll('[data-pay]').forEach((button) => button.addEventListener('click', () => pay(button.dataset.pay, button)));
  }

  async function pay(provider, button) {
    sheet.body.querySelectorAll('[data-pay]').forEach((b) => { b.disabled = true; });
    button.textContent = 'Opening the payment page…';
    try {
      const { url } = await shopApi.checkout(address, provider);
      goToPayment(url);
      showToast('Finish paying on the page that opened, then come back', 4500);
      sheet.close();
      if (cartSheet) cartSheet.close();
    } catch (err) {
      showToast(err.message || "Couldn't start the payment", 4500);
      try { drawReview(await shopApi.quote(address)); } catch (e) { drawAddress(err.message || ''); }
    }
  }

  drawAddress();
}

// ---- coming back from the payment page ---------------------------------------------------------------------------------------

/**
 * Called once when the app starts: if the address says the person just came back from paying ("/?checkout=success&order=...",
 * or "...=cancel"), checks on the order and says what happened. Returns true when it handled a return.
 */
export async function handleCheckoutReturn() {
  let params;
  try {
    params = new URL(window.location.href).searchParams;
  } catch (e) {
    return false;
  }
  const result = params.get('checkout');
  const order = params.get('order');
  // only the two returns the service makes, naming something shaped like an order id: anyone can write a link to this page
  if (!order || (result !== 'success' && result !== 'cancel') || !/^ord_[A-Za-z0-9]{1,64}$/.test(order)) return false;
  try {
    const url = new URL(window.location.href);
    ['checkout', 'order', 'session_id', 'token', 'PayerID'].forEach((k) => url.searchParams.delete(k));
    window.history.replaceState(null, '', url.pathname + (url.search || '') + url.hash);
  } catch (e) { /* the address stays as it was */ }
  if (!getSession()) return true;
  let placed = null;
  let confirming = false;
  const paypalApproved = !!(params.get('PayerID') || params.get('token'));
  try {
    if (result === 'success') {
      const { order: synced } = await shopApi.syncOrder(order, paypalApproved);
      if (synced.status === 'paid') placed = synced;
      else if (synced.status === 'pending') confirming = true;
      else showToast('Order cancelled. Any payment is refunded.', 5000);
    } else {
      // Look the order up first: the service only answers for this account's own orders, and only one still waiting to be
      // paid is abandoned. A stale or made-up link changes nothing.
      const { order: found } = await shopApi.syncOrder(order, false);
      if (found.status !== 'pending') return true;
      const { order: after } = await shopApi.abandonOrder(order);
      if (after && after.status === 'paid') placed = after;
      else showToast('Payment cancelled. You were not charged.', 4000);
    }
  } catch (err) {
    showToast(err.message || "Couldn't check on that payment", 4500);
  }
  await refreshCart();
  if (placed) { showOrderPlaced(placed); return true; }
  if (confirming) { showConfirming(order, paypalApproved); return true; }
  // cancelled: the cart still holds everything, so go back to it; otherwise look at the orders
  window.dispatchEvent(new CustomEvent('binder:goto', { detail: result === 'success' ? { tab: 'settings', section: 'orders' } : { tab: 'cart' } }));
  return true;
}

const CONFIRM_TRIES = 5;
const CONFIRM_WAIT_MS = 4000;

/** Paid, but the provider has not said so yet: a spinner that asks again a few times while it stays open. */
function showConfirming(orderId, paypalApproved) {
  let timer = null;
  let open = true;
  let tries = 0;
  const sheet = openSheet({ title: '', onClose: () => { open = false; clearTimeout(timer); } });
  sheet.body.innerHTML = `
    <div class="placed" role="status">
      <div class="setup-spinner confirm-spinner" aria-hidden="true"></div>
      <h2>Payment</h2>
      <p class="placed-sub"><span class="chip chip--accent">Confirming</span></p>
      <div class="sheet-actions sheet-actions--stack"><button class="btn btn-primary" type="button" data-act="orders">View orders</button></div>
    </div>`;
  sheet.body.querySelector('[data-act="orders"]').addEventListener('click', () => {
    sheet.close();
    window.dispatchEvent(new CustomEvent('binder:goto', { detail: { tab: 'settings', section: 'orders' } }));
  });
  const ask = async () => {
    let order = null;
    try { ({ order } = await shopApi.syncOrder(orderId, paypalApproved)); } catch (e) { /* asked again below */ }
    if (!open) return;
    if (order && order.status !== 'pending') {
      sheet.close();
      await refreshCart();
      if (order.status === 'paid') showOrderPlaced(order);
      else showToast('Order cancelled. Any payment is refunded.', 5000);
    } else if (++tries < CONFIRM_TRIES) {
      timer = setTimeout(ask, CONFIRM_WAIT_MS);
    } else {
      sheet.body.querySelector('.confirm-spinner').remove();   // no longer asking: don't look as if it is
    }
  };
  timer = setTimeout(ask, CONFIRM_WAIT_MS);
}

/** The moment after paying: an animated tick, what was bought, and where to go next. */
function showOrderPlaced(order) {
  const cards = (order.groups || []).reduce((n, g) => n + (g.cardCount || 0), 0);
  const sheet = openSheet({ title: '' });
  sheet.body.innerHTML = `
    <div class="placed">
      <svg class="success-check" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="23"/><path d="M15 27l8 8 14-16"/></svg>
      <h2>Order placed</h2>
      <p class="placed-sub">${usd(order.totalCents)}${cards ? ` · ${cards} card${cards === 1 ? '' : 's'}` : ''}. The seller has been told.</p>
      <div class="sheet-actions sheet-actions--stack">
        <button class="btn btn-primary" type="button" data-act="orders">View my order</button>
        <button class="btn btn-secondary" type="button" data-act="shop">Keep shopping</button>
      </div>
    </div>`;
  sheet.body.addEventListener('click', (e) => {
    const button = e.target.closest('[data-act]');
    if (!button) return;
    sheet.close();
    window.dispatchEvent(new CustomEvent('binder:goto', { detail: button.dataset.act === 'orders' ? { tab: 'settings', section: 'orders' } : { tab: 'shop' } }));
  });
}

