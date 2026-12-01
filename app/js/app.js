/**
 * app.js
 * Boots the app: wires up the bottom tab bar, keeps the header in
 * sync with whatever is on screen, and initializes the collection
 * and settings modules.
 */
import { initCollections, closeCollectionDetail, isInCollectionDetail } from './collections.js';
import { initSettings } from './settings.js';
import { initSync } from './sync.js';
import { initUpdates, launchUpdateCheck } from './updates.js';
import { showToast } from './ui.js';
import { initSetupScreen } from './setup.js';
import { IS_WEB } from './env.js';
import { initCurrencySetting } from './currency.js';
import { initShop, refreshShop } from './shop.js';
import { initMarket, refreshMarket } from './market.js';
import { handleCheckoutReturn, renderCartPage } from './cartView.js';
import { initOrders } from './ordersView.js';
import { initPayment } from './paymentView.js';
import { announceVisibleSections, initSettingsAccordion, openSettingsSection } from './settingsAccordion.js';

const TAB_TITLES = { shop: 'Shop', collection: 'Collection', settings: 'Settings', cart: 'Your cart' };   // the cart is a page, not a tab

const tabButtons = document.querySelectorAll('.tab-btn');
const views = document.querySelectorAll('.view');
const headerTitle = document.getElementById('header-title');
const headerSubtitle = document.getElementById('header-subtitle');
const headerBackBtn = document.getElementById('header-back-btn');

let activeTab = 'shop';
let lastTab = 'shop';   // the tab to go back to from the cart page
let shopReady = false;  // the Shop tab and the Settings sections that belong to it are set up

function setHeader(title, subtitle) {
  headerTitle.textContent = title;
  if (subtitle) {
    headerSubtitle.textContent = subtitle;
    headerSubtitle.classList.remove('hidden');
  } else {
    headerSubtitle.classList.add('hidden');
  }
}

function showTab(tab) {
  activeTab = tab;
  if (tab !== 'cart') lastTab = tab;

  views.forEach((v) => v.classList.toggle('is-active', v.dataset.view === tab));
  tabButtons.forEach((b) => b.classList.toggle('is-active', b.dataset.tab === lastTab));

  // leaving the collection tab always resets back to its list sub-view, and so does tapping it while a list is open
  // (the tab is already the active one, so that tap means "back to my lists")
  if (tab !== 'cart' && isInCollectionDetail()) {
    closeCollectionDetail();
  }

  headerBackBtn.classList.toggle('hidden', !((tab === 'collection' && isInCollectionDetail()) || tab === 'cart'));
  setHeader(TAB_TITLES[tab], '');
  if (tab === 'cart') renderCartPage();
  if (shopReady) {
    if (tab === 'shop') refreshMarket();
    if (tab === 'settings') {
      refreshShop();            // the seller card (the Selling section) reads the profile when Settings is shown
      announceVisibleSections();
    }
  }
}

tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => showTab(btn.dataset.tab));
});

// other modules ask to go somewhere: { tab, section } (e.g. back from paying -> Settings, Orders)
window.addEventListener('binder:goto', (e) => {
  const { tab, section } = e.detail || {};
  if (tab) showTab(tab);
  if (section) openSettingsSection(section);
});

headerBackBtn.addEventListener('click', () => {
  if (activeTab === 'cart') { showTab(lastTab); return; }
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
}

async function boot() {
  // The website has nothing to download or update: no first-run setup screen, no update checks
  if (!IS_WEB) {
    launchUpdateCheck();  // not awaited: a "Checking for updates" / "Updating Binder" screen covers the app while it runs
    initSetupScreen();  // not awaited: it polls in the background and covers the app while setup work runs
  }
  await initSettings();
  initCurrencySetting();  // (the exchange rates are read in the background)
  await initCollections(onCollectionNavigate);
  initSync();
  initSettingsAccordion();
  initShop();
  initOrders();
  initPayment();
  initMarket();
  shopReady = true;
  if (!IS_WEB) initUpdates({ onToast: showToast });
  showTab('shop');
  handleCheckoutReturn();  // back from paying? say what happened and show the order
}

boot();