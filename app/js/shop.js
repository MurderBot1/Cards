/**
 * shop.js
 * Registering as a seller, in Settings (the "Selling" section). A signed-in person gives their full legal name, address and phone
 * and says how they want to be paid (bank account or debit card through Stripe, Venmo, or PayPal); the account service keeps that
 * for them alone. Card and bank numbers are never typed into Binder: Stripe's own pages collect the ID check and the payout
 * account, and the app only ever sees whether that is done. Once they can be paid, "My listings" opens (listingsView.js).
 * The market (market.js) asks getSellerState() whether to offer "Sell this card", and hears 'binder:seller' when it changes.
 */
import { askPassword } from './accountSecurity.js';
import { accountRequest } from './api.js';
import { getSession } from './session.js';
import { openSignIn } from './settings.js';
import { IS_WEB } from './env.js';
import { showToast } from './ui.js';
import { shopApi } from './shopApi.js';
import { openExternal } from './updates.js';
import { abandonTab, reserveTab, showInTab } from './links.js';
import { SELLER_COUNTRIES, cleanSeller, countryName, errorField, payoutOff, sellerStatus } from './sellerProfile.js';
import { openMyListings } from './listingsView.js';

const $ = (id) => document.getElementById(id);
const els = {
  card: $('seller-card'), title: $('seller-title'), sub: $('seller-sub'), detail: $('seller-detail'),
  open: $('seller-open'), stripe: $('seller-stripe'), listings: $('seller-listings'),
  modal: $('modal-seller'), sheetTitle: $('seller-sheet-title'),
  name: $('seller-name'), phone: $('seller-phone'), line1: $('seller-line1'), line2: $('seller-line2'),
  city: $('seller-city'), region: $('seller-region'), postal: $('seller-postal'), country: $('seller-country'),
  payout: $('seller-payout'), payoutHint: $('seller-payout-hint'), payoutRef: $('seller-payout-ref'),
  error: $('seller-error'), cancel: $('seller-cancel'), save: $('seller-save'), remove: $('seller-remove'),
};

let seller = null;     // the registered profile, or null
let payments = null;   // what the service can do: { stripe, stripeProblem, ... }
let loaded = false;
let payoutKind = 'stripe';

const regionNames = (() => { try { return new Intl.DisplayNames(undefined, { type: 'region' }); } catch (e) { return null; } })();

/** { seller, payments, loaded, ready }: whether the signed-in person can list cards right now. */
export function getSellerState() {
  return { seller, payments, loaded, ready: !!seller && sellerStatus(seller, payments).ready };
}

function announce() {
  window.dispatchEvent(new CustomEvent('binder:seller', { detail: getSellerState() }));
}

function render() {
  render_();
  announce();
}

function render_() {
  const session = getSession();
  els.listings.classList.add('hidden');
  els.card.classList.remove('is-ready');
  els.detail.classList.add('hidden');
  els.stripe.classList.add('hidden');
  els.open.classList.add('hidden');
  if (!session) {
    els.title.textContent = 'Sell your cards';
    els.sub.textContent = 'Sign in to register as a seller.';
    els.open.textContent = 'Sign in';
    els.open.classList.remove('hidden');
    return;
  }
  if (!loaded) {
    els.title.textContent = 'Sell your cards';
    els.sub.textContent = 'Checking your seller profile…';
    return;
  }
  if (!seller) {
    els.title.textContent = 'Sell your cards';
    els.sub.textContent = 'Register to start selling.';
    els.open.textContent = 'Register to sell';
    els.open.classList.remove('hidden');
    return;
  }
  const status = sellerStatus(seller, payments);
  els.title.textContent = seller.legalName;
  els.sub.textContent = status.headline;
  els.detail.textContent = status.detail;
  els.detail.classList.remove('hidden');
  els.card.classList.toggle('is-ready', status.ready);
  els.stripe.classList.toggle('hidden', !status.needsStripe);
  els.listings.classList.toggle('hidden', !status.ready);
  els.stripe.textContent = seller.stripe && seller.stripe.account ? 'Continue payout setup with Stripe' : 'Set up payouts with Stripe';
  els.open.textContent = 'Edit my details';
  els.open.classList.remove('hidden');
}

async function load() {
  const session = getSession();
  if (!session) {
    seller = null;
    loaded = false;
    render();
    return;
  }
  try {
    const data = await accountRequest('/seller', { method: 'GET', token: session.token });
    seller = data.seller;
    payments = data.payments;
    loaded = true;
  } catch (err) {
    loaded = false;
    els.sub.textContent = err.offline ? "You're offline" : err.message;
    return;
  }
  render();
}

/** Called when the Shop tab is shown. */
export function refreshShop() {
  return load();
}

// ---- the registration sheet ---------------------------------------------------------------------------------------

function setPayout(wanted) {
  const kind = payoutOff(wanted, payments) ? 'stripe' : wanted;
  payoutKind = kind;
  els.payout.querySelectorAll('button').forEach((b) => {
    const off = payoutOff(b.dataset.value, payments);
    b.disabled = off;
    b.querySelector('.soon-tag')?.remove();
    if (off) b.insertAdjacentHTML('beforeend', ' <span class="soon-tag">Soon</span>');
    b.classList.toggle('is-selected', b.dataset.value === kind);
    b.setAttribute('aria-selected', String(b.dataset.value === kind));
  });
  els.payoutRef.classList.toggle('hidden', kind === 'stripe');
  els.payoutRef.type = kind === 'paypal' ? 'email' : 'tel';
  els.payoutRef.placeholder = kind === 'paypal' ? 'you@example.com' : 'Phone number your Venmo account uses';
  els.payoutHint.textContent =
    kind === 'stripe'
      ? "Paid to your bank or debit card through Stripe."
      : kind === 'venmo'
        ? 'US sellers only. Leave empty to use your phone number.'
        : 'The email address of your PayPal account.';
}

function fillCountries() {
  if (els.country.options.length) return;
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Country';
  els.country.appendChild(placeholder);
  const rows = SELLER_COUNTRIES.map((code) => ({ code, name: countryName(code, regionNames) })).sort((a, b) => a.name.localeCompare(b.name));
  for (const row of rows) {
    const opt = document.createElement('option');
    opt.value = row.code;
    opt.textContent = row.name;
    els.country.appendChild(opt);
  }
}

/** Shows the message under the box it is about, and marks that box; one about no box goes above the buttons. */
function showError(message) {
  els.modal.querySelectorAll('.is-invalid').forEach((el) => {
    el.classList.remove('is-invalid');
    el.removeAttribute('aria-invalid');
    el.removeAttribute('aria-describedby');
  });
  els.error.textContent = message;
  els.error.classList.toggle('hidden', !message);
  const field = message ? $(`seller-${errorField(message)}`) : null;
  if (!field) {
    els.save.parentElement.before(els.error);
    return;
  }
  field.classList.add('is-invalid');
  field.setAttribute('aria-invalid', 'true');
  field.setAttribute('aria-describedby', els.error.id);
  (field.closest('.seller-row') || field).after(els.error);
  if (field.focus) field.focus();
}

function openSheet() {
  if (!getSession()) {
    openSignIn();
    return;
  }
  fillCountries();
  showError('');
  const s = seller;
  els.sheetTitle.textContent = s ? 'Your seller details' : 'Register to sell';
  els.name.value = s ? s.legalName : '';
  els.phone.value = s ? s.phone : '';
  els.line1.value = s ? s.address.line1 : '';
  els.line2.value = s ? s.address.line2 : '';
  els.city.value = s ? s.address.city : '';
  els.region.value = s ? s.address.region : '';
  els.postal.value = s ? s.address.postal : '';
  els.country.value = s ? s.address.country : '';
  els.payoutRef.value = s && s.payout.kind !== 'stripe' ? s.payout.ref : '';
  setPayout(s ? s.payout.kind : 'stripe');
  els.remove.classList.toggle('hidden', !s);
  els.remove.textContent = 'Remove my seller profile';
  els.save.disabled = false;
  els.modal.classList.remove('hidden');
}
function closeSheet() {
  els.modal.classList.add('hidden');
}

function formBody() {
  return {
    legalName: els.name.value,
    phone: els.phone.value,
    address: { line1: els.line1.value, line2: els.line2.value, city: els.city.value, region: els.region.value, postal: els.postal.value, country: els.country.value },
    payout: { kind: payoutKind, ref: els.payoutRef.value },
  };
}

async function save() {
  const checked = cleanSeller(formBody());
  if (checked.error) {
    showError(checked.error);
    return;
  }
  showError('');
  els.save.disabled = true;
  const send = async (password) => {
    const data = await accountRequest('/seller', { token: getSession().token, body: password ? { ...checked.seller, password } : checked.seller });
    seller = data.seller;
    payments = data.payments;
    loaded = true;
    closeSheet();
    render();
    showToast(sellerStatus(seller, payments).ready ? "You're set up to sell" : 'Seller details saved', 3000);
  };
  try {
    await send();
  } catch (err) {
    // changing where the money goes takes the password
    if (err.needsPassword) askPassword({ title: 'Confirm your password', text: 'This changes where your money is paid.', confirmLabel: 'Save', onConfirm: send });
    else showError(err.message || "Couldn't save that");
  } finally {
    els.save.disabled = false;
  }
}

async function remove() {
  els.remove.disabled = true;
  let live = null;   // how many listings are for sale now, when the service can say
  try {
    const { listings } = await shopApi.myListings();
    live = listings.filter((l) => l.status === 'active' && l.quantity > 0).length;
  } catch (e) { /* the words below do without the number */ }
  els.remove.disabled = false;
  const listings = `${live} listing${live === 1 ? '' : 's'}`;
  askPassword({
    title: 'Remove your seller profile',
    text: live === null ? 'Listings come down. Seller details are deleted.' : `${live ? `${listings} for sale now. ` : 'Nothing is for sale now. '}Seller details are deleted.`,
    confirmLabel: live ? `Remove ${listings}` : 'Remove profile',
    onConfirm: async (password) => {
      await accountRequest('/seller/delete', { token: getSession().token, body: { password } });
      seller = null;
      closeSheet();
      render();
      showToast('Your seller profile was removed', 3000);
    },
  });
}

// ---- Stripe's own page for the ID check and the payout account -----------------------------------------------------

function openPage(url, tab) {
  // the website: Stripe opens in a new tab (reserved on the tap), so the app stays where it is; the apps use the system browser
  if (IS_WEB) showInTab(tab, url, (u) => window.location.assign(u));
  else openExternal(url);
}

function startStripe() {
  askPassword({
    title: 'Confirm your password',
    text: "Stripe's pages are where your bank or debit card is set.",
    confirmLabel: 'Continue to Stripe',
    onConfirm: async (password) => {
      const tab = reserveTab();   // must happen right here, on the tap, or the browser blocks it
      try {
        const { url } = await accountRequest('/seller/stripe', { token: getSession().token, body: { password } });
        openPage(url, tab);
      } catch (err) {
        abandonTab(tab);
        throw err;
      }
    },
  });
}

export function initShop() {
  els.open.addEventListener('click', openSheet);
  els.stripe.addEventListener('click', startStripe);
  els.listings.addEventListener('click', () => openMyListings());
  els.cancel.addEventListener('click', closeSheet);
  els.modal.addEventListener('click', (e) => { if (e.target === els.modal) closeSheet(); });
  els.save.addEventListener('click', save);
  els.remove.addEventListener('click', remove);
  els.payout.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => setPayout(b.dataset.value)));
  window.addEventListener('binder:session', () => { seller = null; loaded = false; render(); load(); });
  // back from Stripe's tab: look at the account again, so finishing the setup shows here without a reload
  document.addEventListener('visibilitychange', () => { if (!document.hidden && getSession()) load(); });
  render();
  load();
  // coming back from Stripe's page (the website opens it in a new tab, which returns here): "/?seller=return" or "/?seller=refresh"
  try {
    const url = new URL(window.location.href);
    const back = url.searchParams.get('seller');
    if (back) {
      url.searchParams.delete('seller');
      window.history.replaceState(null, '', url.pathname + (url.search ? url.search : '') + url.hash);
      showToast(back === 'return' ? 'Welcome back from Stripe' : 'Stripe asked to start that page again: tap the button to continue', 3500);
      setTimeout(() => window.dispatchEvent(new CustomEvent('binder:goto', { detail: { tab: 'settings', section: 'selling' } })), 0);
    }
  } catch (e) { /* the address stays as it was */ }
}
