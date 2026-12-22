// Settings > Account > Sign out everywhere: this device is only signed out once the service says the sessions are ended.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const signedIn = (page) => page.evaluate(() => !!localStorage.getItem('binder_session_token'));

async function press(answer) {
  const page = await openPage(app, { path: '/settings/account?web=1', routes: { '**/api/auth/logout-all': (r) => r.fulfill(answer) } });
  await page.click('#signout-all-btn');
  await page.waitForTimeout(500);
  return page;
}

test('signs out here once every session is ended', async () => {
  const page = await press({ json: { ok: true } });
  assert.equal(await signedIn(page), false);
  assert.equal(await page.isVisible('#signout-all-btn'), false);
  assert.deepEqual(page.errors, []);
});

test('stays signed in when the service could not end them', async () => {
  const page = await press({ status: 500, json: { error: 'x' } });
  assert.equal(await signedIn(page), true);
  assert.deepEqual(page.errors, []);
});
