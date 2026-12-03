/**
 * offline.js — the "You're offline" banner with a Retry button.
 * api.js tells it (`binder:network`) whether each request to the service got through; views listen for `binder:retry` to load again.
 */
import { createConnection } from './connection.js';

export function initOffline() {
  const banner = document.createElement('div');
  banner.className = 'offline-banner hidden';
  banner.setAttribute('role', 'status');
  banner.innerHTML = `<span>You&rsquo;re offline &mdash; some things may be out of date.</span>
    <button type="button" class="offline-retry">Retry</button>`;
  document.body.prepend(banner);

  const conn = createConnection({
    browserOnline: navigator.onLine !== false,
    onChange: (offline) => {
      banner.classList.toggle('hidden', !offline);
      document.body.classList.toggle('is-offline', offline);
      if (!offline) window.dispatchEvent(new Event('binder:retry'));   // back online: whatever failed loads again
    },
  });
  window.addEventListener('offline', () => conn.setBrowser(false));
  window.addEventListener('online', () => conn.setBrowser(true));
  window.addEventListener('binder:network', (e) => conn.report(!!(e.detail && e.detail.ok)));
  banner.querySelector('.offline-retry').addEventListener('click', () => {
    window.dispatchEvent(new Event('binder:retry'));
  });
  if (navigator.onLine === false) conn.setBrowser(false);
}
