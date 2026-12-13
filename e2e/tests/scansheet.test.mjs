import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

// The camera isn't available here, so open the scan screen and fill its list the way collections.js does (rows
// inside #scan-session-list); the sheet follows the list on its own.
async function scanScreenWith(page, names) {
  await page.evaluate((cards) => {
    document.getElementById('modal-scan').classList.remove('hidden');
    const list = document.getElementById('scan-session-list');
    list.innerHTML = '';
    for (const name of cards) {
      const row = document.createElement('div');
      row.className = 'scan-session-row';
      row.innerHTML = `<div class="card-info"><p class="card-name">${name}</p></div><button class="icon-btn" aria-label="Remove ${name}">x</button>`;
      list.appendChild(row);
    }
  }, names);
}
// the sheet slides when the first card arrives; wait until it has stopped before measuring or dragging
const settled = (page) => page.evaluate(() => new Promise((resolve) => {
  let last = -1;
  const tick = () => {
    const top = document.getElementById('scan-session').getBoundingClientRect().top;
    if (top === last) resolve(); else { last = top; setTimeout(tick, 120); }
  };
  tick();
}));
// where a row is, against the bottom edge of the scan screen (the sheet is clipped there)
const place = (page, index) => page.evaluate((i) => {
  const root = document.getElementById('scan-sheet-root').getBoundingClientRect();
  const el = document.getElementById('scan-session-list').children[i];
  const row = el.getBoundingClientRect();
  return { top: row.top, bottom: row.bottom, rootBottom: root.bottom, rootTop: root.top, inert: el.inert, visibility: getComputedStyle(el).visibility };
}, index);
const expanded = (page) => page.getAttribute('#scan-session-handle', 'aria-expanded');

test('the scan screen shows the newest card, and the rest open by tapping the handle', async () => {
  const page = await openPage(app, { signedIn: false });
  await scanScreenWith(page, ['Newest', 'Second', 'Third']);
  await page.waitForFunction(() => !document.getElementById('scan-session-more').classList.contains('hidden'));
  await settled(page);
  assert.equal(await expanded(page), 'false');
  const first = await place(page, 0);
  assert.ok(first.bottom <= first.rootBottom, 'the newest card is on screen');
  assert.equal(first.inert, false);
  const second = await place(page, 1);
  assert.equal(second.visibility, 'hidden', 'the second card is not shown under the newest');
  assert.equal(second.inert, true, 'and can not be tabbed to');
  assert.match(await page.textContent('#scan-session-title'), /Scanned cards appear here|scanned|Latest/);

  await page.click('#scan-session-handle');
  await page.waitForFunction(() => document.getElementById('scan-session-handle').getAttribute('aria-expanded') === 'true');
  await page.waitForFunction(() => {
    const root = document.getElementById('scan-sheet-root').getBoundingClientRect();
    return document.getElementById('scan-session-list').children[2].getBoundingClientRect().bottom <= root.bottom;
  });
  const reached = await place(page, 1);
  assert.equal(reached.inert, false, 'all the cards can be reached once it is open');
  assert.equal(reached.visibility, 'visible');
  assert.equal(await page.isVisible('#scan-session-backdrop'), true);
  assert.equal(await page.textContent('#scan-session-more'), 'Pull down to close');

  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('scan-session-handle').getAttribute('aria-expanded') === 'false');
  assert.equal(await page.isVisible('#modal-scan'), true, 'the first Escape only closes the list');
  assert.deepEqual(page.errors, []);
});

test('the handle can be pulled up and dragged back down', async () => {
  const page = await openPage(app, { signedIn: false });
  await scanScreenWith(page, ['One', 'Two', 'Three', 'Four']);
  await page.waitForFunction(() => !document.getElementById('scan-session-more').classList.contains('hidden'));
  await settled(page);
  const handle = await page.locator('#scan-session-handle').boundingBox();
  const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 80, { steps: 4 });
  await page.mouse.move(x, y - 260, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => document.getElementById('scan-session-handle').getAttribute('aria-expanded') === 'true');

  await settled(page);
  const open = await page.locator('#scan-session-handle').boundingBox();
  await page.mouse.move(open.x + open.width / 2, open.y + open.height / 2);
  await page.mouse.down();
  await page.mouse.move(open.x + open.width / 2, open.y + 120, { steps: 5 });
  await page.mouse.move(open.x + open.width / 2, open.y + 420, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => document.getElementById('scan-session-handle').getAttribute('aria-expanded') === 'false');
  assert.deepEqual(page.errors, []);
});

test('tapping outside the open list closes it, and one card has nothing to pull up', async () => {
  const page = await openPage(app, { signedIn: false });
  await scanScreenWith(page, ['A', 'B']);
  await page.waitForFunction(() => !document.getElementById('scan-session-more').classList.contains('hidden'));
  await settled(page);
  await page.click('#scan-session-handle');
  await page.waitForFunction(() => document.getElementById('scan-session-handle').getAttribute('aria-expanded') === 'true');
  await settled(page);
  await page.mouse.click(210, 120);   // the dimmed camera area above the list
  await page.waitForFunction(() => document.getElementById('scan-session-handle').getAttribute('aria-expanded') === 'false');

  await scanScreenWith(page, ['Only']);
  await page.waitForFunction(() => document.getElementById('scan-session-more').classList.contains('hidden'));
  await page.click('#scan-session-handle');
  assert.equal(await expanded(page), 'false', 'with one card there is nothing more to show');
  assert.deepEqual(page.errors, []);
});
