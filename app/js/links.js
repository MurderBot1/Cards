/**
 * links.js
 * Sending a person to a page outside the app: Stripe's payment page, a shipping label, a carrier's tracking page. The website
 * just goes there (a payment in the same tab, so the browser's back button and the return address both work); the apps hand
 * the page to the system browser, which only opens the shop's own pages (see open_url.cpp / MainActivity.kt / BinderViewController.mm).
 */
import { IS_WEB } from './env.js';
import { openExternal } from './updates.js';

/** Only https addresses are ever opened: these come from the service or a carrier, so a "javascript:" or "data:" one is never right. */
export function isSafeUrl(url) {
  try { return new URL(url).protocol === 'https:'; } catch (e) { return false; }
}

/** Where a payment ends up opening: the same tab on the website, the system browser in the apps. */
export function goToPayment(url) {
  if (!isSafeUrl(url)) throw new Error("The payment page's address isn't a secure link");
  if (IS_WEB) window.location.assign(url);
  else openExternal(url);
}

/** A label or tracking page: a new tab on the website, the system browser in the apps. */
export function openLink(url) {
  if (!isSafeUrl(url)) return;
  if (IS_WEB) window.open(url, '_blank', 'noopener');
  else openExternal(url);
}

/**
 * For a link that has to be fetched first (Stripe's setup page): browsers only allow a new tab straight from a tap, not after
 * waiting for the network. So open an empty tab on the tap (website only; the apps use the system browser), then point it at
 * the page with showInTab() once the address is known, or close it with abandonTab() if that failed.
 */
export function reserveTab() {
  if (!IS_WEB) return null;
  try { return window.open('about:blank', '_blank'); } catch (e) { return null; }
}

/** Sends a reserved tab to `url`; with no usable tab (blocked, or closed by the person) `fallback(url)` is used instead. */
export function showInTab(tab, url, fallback) {
  if (!isSafeUrl(url)) {
    abandonTab(tab);
    return false;
  }
  if (tab && !tab.closed) {
    try { tab.opener = null; } catch (e) { /* not allowed to detach: it still opens */ }
    tab.location.href = url;
    return true;
  }
  fallback(url);
  return false;
}

/** Closes a reserved tab that is no longer needed (the address could not be fetched). */
export function abandonTab(tab) {
  try { if (tab && !tab.closed) tab.close(); } catch (e) { /* already gone */ }
}
