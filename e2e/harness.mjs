// A tiny static server for app/ and a browser page whose network is stubbed: nothing here talks to a real service.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

export async function startApp() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/' || (!path.extname(p) && !fs.existsSync(path.join(root, p)))) p = '/index.html';   // (the app's own addresses open the same page)
    const file = path.join(root, p);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  return { base, browser, async stop() { await browser.close(); server.close(); } };
}

/**
 * A page for the web app signed in as a test user, with the account service stubbed. `routes` maps a path pattern (e.g. '**\/api/shop/cart') to
 * a JSON answer or a function (route) => ...; anything not listed answers {}. Page errors are collected in `page.errors`.
 */
export async function openPage(app, { routes = {}, signedIn = true, viewport = { width: 420, height: 800 }, path: startPath = '/?web=1' } = {}) {
  const context = await app.browser.newContext({ viewport });
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  // outside the app itself (fonts, card art, the real service) nothing is reachable
  await page.route('https://**', (r) => r.abort());
  await page.route((url) => url.pathname.startsWith('/api/') || url.host.endsWith('workers.dev'), (r) => r.fulfill({ json: {} }));
  for (const [pattern, answer] of Object.entries(routes)) {
    await page.route(pattern, typeof answer === 'function' ? answer : (r) => r.fulfill({ json: answer }));
  }
  if (signedIn) {
    await page.route('**/auth/me', (r) => r.fulfill({ json: { username: 'Test-Account' } }));
    await page.addInitScript(() => { localStorage.setItem('binder_signed_in_user', 'Test-Account'); localStorage.setItem('binder_session_token', 't'); });
  }
  await page.goto(app.base + startPath, { waitUntil: 'load' });
  return page;
}
