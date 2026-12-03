import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/worker.js';

// The app's own addresses answer with the app's page (the static assets' "/"), so a reload opens where the address says.
const env = { DB: {}, ASSETS: { fetch: async (request) => new Response(`app page for ${new URL(request.url).pathname}`) } };
const get = (path, method = 'GET') => worker.fetch(new Request(`https://binder.example${path}`, { method }), env);

test('the app addresses open the app page', async () => {
  for (const path of ['/shop', '/collection', '/collection/deck/abc123', '/settings', '/settings/orders', '/cart']) {
    const res = await get(path);
    assert.equal(res.status, 200, path);
    assert.equal(await res.text(), 'app page for /', path);
  }
});

test('other addresses are not the app page', async () => {
  assert.equal((await get('/shopping')).status, 404);
  assert.equal((await get('/collections')).status, 404);
  assert.equal((await get('/shop', 'POST')).status, 404);
});
