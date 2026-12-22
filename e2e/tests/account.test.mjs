import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const seller = { legalName: 'Test Person', phone: '5551234567', address: { line1: '1 Road', line2: '', city: 'Austin', region: 'TX', postal: '78701', country: 'US' }, payout: { kind: 'venmo', ref: '5551234567' }, stripe: null, ready: true };

test('account: change password from Settings', async () => {
  const sent = [];
  const page = await openPage(app, {
    routes: { '**/api/auth/password': (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { username: 'Test-Account', token: 'n'.repeat(43) } }); } },
    path: '/settings/account?web=1',
  });
  await page.click('#account-password-btn');
  await page.fill('#confirm-password-0', 'old-password');
  await page.fill('#confirm-password-1', 'new-password');
  await page.click('[data-role="confirm"]');
  await page.waitForSelector('#confirm-password-0', { state: 'detached' });
  assert.deepEqual(sent, [{ password: 'old-password', newPassword: 'new-password' }]);
  assert.equal(await page.evaluate(() => localStorage.getItem('binder_session_token')), 'n'.repeat(43));
  assert.deepEqual(page.errors, []);
});

test('selling: a refused password stays on the sheet, the right one removes the profile', async () => {
  const sent = [];
  const page = await openPage(app, {
    routes: {
      '**/api/seller': { seller, payments: { stripe: true, paypal: true } },
      '**/api/seller/delete': (r) => {
        const { password } = r.request().postDataJSON();
        sent.push(password);
        return password === 'right-password' ? r.fulfill({ json: { ok: true } }) : r.fulfill({ status: 403, json: { error: 'That password is not right', needsPassword: true } });
      },
    },
    path: '/settings/selling?web=1',
  });
  await page.click('#seller-open');
  await page.click('#seller-remove');
  await page.fill('#confirm-password-0', 'wrong');
  await page.click('[data-role="confirm"]');
  await page.waitForSelector('text=That password is not right');
  await page.fill('#confirm-password-0', 'right-password');
  await page.click('[data-role="confirm"]');
  await page.waitForSelector('#confirm-password-0', { state: 'detached' });
  assert.deepEqual(sent, ['wrong', 'right-password']);
  assert.deepEqual(page.errors, []);
});
