// Things that are shown rather than written: the account switch, the address lookup being down, the mana curve offline.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('signing in as someone else shows which lists would move where', async () => {
  const page = await openPage(app, { signedIn: false, viewport: { width: 320, height: 640 } });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    await api.createCollection('Box', 'collection');
    localStorage.setItem('binder_sync_owner', 'Old-Account');
    localStorage.setItem('binder_signed_in_user', 'Test-Account');
    localStorage.setItem('binder_session_token', 't');
  });
  await page.route('**/auth/me', (r) => r.fulfill({ json: { username: 'Test-Account' } }));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#modal-sync-owner:not(.hidden)');
  const text = await page.textContent('#sync-owner-graphic');
  assert.match(text, /Old-Account.*1 list.*Test-Account/s);
  assert.equal(await page.textContent('#sync-owner-merge'), 'Add to this account');
  await page.click('#sync-owner-cancel');
  await page.waitForSelector('#modal-sync-owner', { state: 'hidden' });
  assert.equal(await page.evaluate(() => localStorage.getItem('binder_session_token')), null);
  assert.deepEqual(page.errors, []);
});

test('a lookup that is down tags the street field and lists nothing', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { addressFormHtml, wireAddressForm } = await import('/js/addressForm.js');
    const box = document.createElement('div');
    box.id = 'probe';
    box.style.cssText = 'position:fixed;inset:0;z-index:999;background:#000';
    box.innerHTML = addressFormHtml(null);
    document.body.appendChild(box);
    wireAddressForm(box, [], async () => ({ results: [], unavailable: true }));
  });
  await page.fill('#probe [data-f="line1"]', '12 Main');
  await page.waitForSelector('#probe [data-role="manual"]', { state: 'visible' });
  assert.equal(await page.isVisible('#probe .address-suggest'), false);
  assert.deepEqual(page.errors, []);
});

test('a mana curve that could not be fetched offers Retry', async () => {
  const page = await openPage(app, { signedIn: false });
  let tries = 0;
  await page.route('https://api.scryfall.com/**', (r) => { tries += 1; return r.abort(); });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const deck = await api.createCollection('Curve', 'deck', { game: 'mtg', format: 'modern' });
    await api.addCardToCollection(deck.id, { id: 'b1', name: 'Lightning Bolt', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 4 });
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="collection"]');
  if (!(await page.isVisible('.collection-card:has-text("Curve")'))) await page.click('#list-section-deck');
  await page.click('.collection-card:has-text("Curve")');
  await page.click('#deck-curve-toggle');
  await page.waitForSelector('[data-curve-retry]');
  const before = tries;
  const asked = page.waitForRequest('https://api.scryfall.com/**');
  await page.click('[data-curve-retry]');
  await asked;
  await page.waitForSelector('[data-curve-retry]');
  assert.ok(tries >= before);
  assert.deepEqual(page.errors, []);
});
