/**
 * wakeLock.js — keeps the screen on while the scanner is open (a phone held over a pile of cards is not being touched).
 * Where the browser has no wake lock, nothing happens.
 */
let wanted = false;
let lock = null;
let listening = false;

async function acquire() {
  if (!wanted || lock || document.visibilityState !== 'visible') return;
  try {
    const got = await navigator.wakeLock.request('screen');
    if (!wanted || lock) { got.release().catch(() => {}); return; }  // closed (or already held) while waiting
    lock = got;
    got.addEventListener('release', () => { if (lock === got) lock = null; });
  } catch (e) { /* refused (low battery, say): the screen just behaves as usual */ }
}

export function keepAwake(on) {
  wanted = !!on;
  if (!navigator.wakeLock) return;
  if (!listening) { document.addEventListener('visibilitychange', acquire); listening = true; }  // the lock drops when the app is hidden
  if (wanted) { acquire(); return; }
  if (lock) { const held = lock; lock = null; held.release().catch(() => {}); }
}
