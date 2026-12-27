import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

for (const [name, viewport] of [['phone', { width: 390, height: 780 }], ['desktop', { width: 1200, height: 800 }]]) {
  test(`${name}: the offline banner leaves the whole app, tab bar included, on screen`, async () => {
    const page = await openPage(app, { signedIn: false, viewport });
    await page.click('.tab-btn[data-tab="settings"]');
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.waitForSelector('.offline-banner:not(.hidden)');
    const box = await page.evaluate(() => {
      const of = (s) => document.querySelector(s).getBoundingClientRect();
      return { banner: of('.offline-banner'), frame: of('#app'), tabs: of('.tab-bar'), height: innerHeight, width: innerWidth };
    });
    assert.ok(Math.abs(box.frame.top - box.banner.bottom) < 1, 'the app starts under the banner');
    assert.ok(box.frame.bottom <= box.height + 0.5, 'the app ends inside the window');
    assert.ok(box.tabs.bottom <= box.height + 0.5, 'the tab bar is on screen');
    assert.ok(box.banner.width >= Math.min(box.width, box.frame.width) - 1, 'the banner spans the app');
    assert.deepEqual(page.errors, []);
  });
}
