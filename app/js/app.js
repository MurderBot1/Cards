/**
 * app.js
 * Boots the app: wires up the bottom tab bar, keeps the header in
 * sync with whatever is on screen, and initializes the collection
 * and settings modules.
 */
import { initBackup } from './backupView.js';
import { initCollections, refreshCollections, closeCollectionDetail, isInCollectionDetail, openCollection, openListRef } from './collections.js';
import { initSettings } from './settings.js';
import { initNewConditionSetting } from './newCondition.js';
import { initSync } from './sync.js';
import { initUpdates, launchUpdateCheck } from './updates.js';
import { showToast } from './ui.js';
import { initSetupScreen } from './setup.js';
import { IS_WEB } from './env.js';
import { initCurrencySetting } from './currency.js';
import { initShop, refreshShop } from './shop.js';
import { initMarket, refreshMarket } from './market.js';
import { initOffline } from './offline.js';
import { initA11y } from './a11y.js';
import { initShortcuts } from './shortcuts.js';
import { handleCheckoutReturn, renderCartPage } from './cartView.js';
import { initOrders } from './ordersView.js';
import { initReports } from './reportsView.js';
import { initPayment } from './paymentView.js';
import { buildPath, parseRoute } from './router.js';
import { goBack, handleBack, initBackHistory, writeAddress } from './back.js';
import { closeSettingsPage, currentSettingsPage, initSettingsPages, isInSettingsPage, openSettingsSection, showSettingsHome } from './settingsPages.js';

const TAB_TITLES = { shop: 'Shop', collection: 'Collection', settings: 'Settings', cart: 'Your cart' };   // the cart is a page, not a tab

const tabButtons = document.querySelectorAll('.tab-btn');
const views = document.querySelectorAll('.view');
const headerTitle = document.getElementById('header-title');
const headerSubtitle = document.getElementById('header-subtitle');
const headerBackBtn = document.getElementById('header-back-btn');

let activeTab = 'shop';
let lastTab = 'shop';   // the tab to go back to from the cart page
let shopReady = false;  // the Shop tab and the Settings sections that belong to it are set up

const tabBar = document.getElementById('tab-bar');
const viewRoot = document.getElementById('view-root');
const appHeader = document.getElementById('app-header');
const cartButton = document.getElementById('header-cart');
// ---- addresses (router.js): the website keeps the address in step with the page, so a reload or a shared link opens the same place
let urlPending = false;
let routing = false;    // an address is being opened: the address is not rewritten until it has been
let urlMode = 'push';   // the next update replaces the current history entry instead of adding one (the first page, a place that was not found)
function syncUrl() {
  if (!IS_WEB || urlPending || routing) return;
  urlPending = true;
  queueMicrotask(() => {   // wait for the whole move (a tab change closes a list, opens a page...) to settle
    urlPending = false;
    const open = openListRef();
    const path = buildPath({ tab: activeTab, kind: open && open.kind, id: open && open.id, section: activeTab === 'settings' ? currentSettingsPage() : '' });
    if (path === window.location.pathname) { urlMode = 'push'; return; }
    writeAddress(path + window.location.search + window.location.hash, urlMode === 'replace');
    urlMode = 'push';
  });
}
// go to the place an address names (the first page, and the back and forward buttons)
async function applyRoute(route) {
  routing = true;
  try {
    showTab(route.tab);
    if (route.tab === 'collection' && route.id) await openCollection(route.id);
    if (route.tab === 'settings' && route.section) openSettingsSection(route.section);
  } finally {
    routing = false;
    syncUrl();
  }
}

const TAB_ORDER = [...tabButtons].map((b) => b.dataset.tab);

function setHeader(title, subtitle) {
  if (headerTitle.textContent !== title) {   // a new title eases in
    headerTitle.classList.remove('swap');
    void headerTitle.offsetWidth;
    headerTitle.classList.add('swap');
  }
  headerTitle.textContent = title;
  if (subtitle) {
    headerSubtitle.textContent = subtitle;
    headerSubtitle.classList.remove('hidden');
  } else {
    headerSubtitle.classList.add('hidden');
  }
}

function showTab(tab) {
  const before = activeTab;
  activeTab = tab;
  if (tab !== 'cart') lastTab = tab;

  // the cart is a page you go into: it slides in from the right and fades back out. Between tabs, the new page slides in
  // from the side its tab is on.
  const step = TAB_ORDER.indexOf(tab) - TAB_ORDER.indexOf(before);
  const side = TAB_ORDER.includes(before) && TAB_ORDER.includes(tab) && step ? (step > 0 ? 'right' : 'left') : '';
  views.forEach((v) => {
    v.dataset.enter = v.dataset.view === 'cart' ? 'push' : before === 'cart' ? 'pop' : side;
    v.classList.toggle('is-active', v.dataset.view === tab);
  });
  tabButtons.forEach((b) => {
    const current = b.dataset.tab === lastTab;
    b.classList.toggle('is-active', current);
    if (current) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  tabBar.style.setProperty('--tab-active', String(Math.max(0, TAB_ORDER.indexOf(lastTab))));
  if (cartButton) { if (tab === 'cart') cartButton.setAttribute('aria-current', 'page'); else cartButton.removeAttribute('aria-current'); }
  viewRoot.scrollTop = 0;
  appHeader.classList.remove('is-scrolled');
  window.dispatchEvent(new CustomEvent('binder:tab', { detail: tab }));   // (a screen may want to play its entrance now that it is on show)

  // leaving the collection tab always resets back to its list sub-view, and so does tapping it while a list is open
  // (the tab is already the active one, so that tap means "back to my lists")
  if (tab !== 'cart' && isInCollectionDetail()) {
    closeCollectionDetail();
  }

  headerBackBtn.classList.toggle('hidden', !((tab === 'collection' && isInCollectionDetail()) || tab === 'cart'));
  setHeader(TAB_TITLES[tab], '');
  if (tab === 'cart') renderCartPage();
  syncUrl();
  if (shopReady) {
    if (tab === 'shop') refreshMarket();
    if (tab === 'settings') {
      refreshShop();            // the seller card (the Selling page) reads the profile when Settings is shown
      showSettingsHome();       // the list of settings (and, on a wide window, its first page)
    }
  }
}

tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => showTab(btn.dataset.tab));
});
// the header's bottom line shows once the page has scrolled under it
viewRoot.addEventListener('scroll', () => appHeader.classList.toggle('is-scrolled', viewRoot.scrollTop > 2), { passive: true });

// other modules ask to go somewhere: { tab, section } (e.g. back from paying -> Settings, Orders)
window.addEventListener('binder:goto', (e) => {
  const { tab, section } = e.detail || {};
  if (tab) showTab(tab);
  if (section) openSettingsSection(section);
});

headerBackBtn.addEventListener('click', () => {
  if (activeTab === 'cart') { showTab(lastTab); return; }
  if (activeTab === 'settings' && isInSettingsPage()) { closeSettingsPage(); return; }
  if (activeTab === 'collection' && isInCollectionDetail()) {
    closeCollectionDetail();
    headerBackBtn.classList.add('hidden');
    setHeader(TAB_TITLES.collection, '');
  }
});

// collections.js calls this when it enters/leaves a collection's detail view
function onCollectionNavigate({ inDetail, title, subtitle }) {
  headerBackBtn.classList.toggle('hidden', !inDetail);
  setHeader(title, subtitle);
  syncUrl();
}

async function boot() {
  // The website has nothing to download or update: no first-run setup screen, no update checks
  if (!IS_WEB) {
    launchUpdateCheck();  // not awaited: a "Checking for updates" / "Updating Binder" screen covers the app while it runs
    initSetupScreen();  // not awaited: it polls in the background and covers the app while setup work runs
  }
  await initSettings();
  initNewConditionSetting();
  initCurrencySetting();  // (the exchange rates are read in the background)
  await initCollections(onCollectionNavigate);
  initSync();
  initSettingsPages({
    // a page of Settings on a phone has the back arrow and its own title; the list is plain "Settings"
    onNavigate: ({ inPage, title }) => {
      if (activeTab !== 'settings') return;
      headerBackBtn.classList.toggle('hidden', !inPage);
      setHeader(title, '');
      syncUrl();
    },
  });
  initBackup(refreshCollections);
  initOffline();
  initA11y();
  initShortcuts();
  window.binderBack = () => goBack();   // Android's Back button (MainActivity.kt)
  initShop();
  initOrders();
  initReports();
  initPayment();
  initMarket();
  shopReady = true;
  if (!IS_WEB) initUpdates({ onToast: showToast });
  if (IS_WEB) {
    window.addEventListener('popstate', (e) => {
      if (handleBack(e)) return;
      urlMode = 'replace';
      applyRoute(parseRoute(window.location.pathname));
    });
    urlMode = 'replace';   // opening the page is not a step to go back to
    await applyRoute(parseRoute(window.location.pathname));   // (an address that names nothing, or a list that is gone, is tidied to where the app ended up)
    initBackHistory();
  } else {
    showTab('shop');
  }
  handleCheckoutReturn();  // back from paying? say what happened and show the order
}

boot();