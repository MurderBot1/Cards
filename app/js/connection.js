/**
 * connection.js
 * Whether the app can reach the internet, as far as it can tell. The browser says when the device goes offline or online, and every
 * request to the service says whether it got through. Offline means the browser says so, or the latest request could not be made.
 * Pure: `onChange(offline)` is called whenever the answer changes.
 */
export function createConnection({ browserOnline = true, onChange = () => {} } = {}) {
  let browser = browserOnline;
  let requestOk = true;
  let offline = false;
  const update = () => {
    const now = !browser || !requestOk;
    if (now === offline) return;
    offline = now;
    onChange(offline);
  };
  return {
    /** The browser's online / offline event. Coming back online forgives an earlier failed request. */
    setBrowser(online) { browser = !!online; if (browser) requestOk = true; update(); },
    /** A request reached the service (true) or could not be made (false). */
    report(ok) { requestOk = !!ok; if (ok) browser = true; update(); },
    get offline() { return offline; },
  };
}
