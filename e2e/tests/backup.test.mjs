import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { openPage, startApp } from '../harness.mjs';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

test('a backup file can be saved and restored next to what is there', async () => {
  const page = await openPage(app, { signedIn: false });
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const d = await api.createCollection('Burn', 'deck', { game: 'mtg', format: 'modern' });
    const full = await api.addCardsToCollection(d.id, [{ name: 'Smash', game: 'mtg', set: 'M11', rarity: 'Common', image: '', condition: 'Near Mint', quantity: 2 }]);
    await api.setCardBoard(d.id, full.cards[0].id, 'side');
  });
  await page.reload({ waitUntil: 'load' });
  await page.click('.tab-btn[data-tab="settings"]');
  await page.click('.settings-row[data-section="backup"]');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#backup-save')]);
  const saved = fs.readFileSync(await download.path(), 'utf8');
  assert.equal(JSON.parse(saved).lists[0].cards[0].board, 'side');

  await page.setInputFiles('#backup-file', { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(saved) });
  await page.waitForFunction(async () => {
    const { api } = await import('/js/api.js');
    return (await api.getCollections()).length === 2;
  });
  const lists = await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    return (await api.getCollections()).map((l) => [l.name, l.kind, l.format, l.cards.map((c) => [c.name, c.quantity, c.board])]);
  });
  assert.deepEqual(lists, [['Burn', 'deck', 'modern', [['Smash', 2, 'side']]], ['Burn (restored)', 'deck', 'modern', [['Smash', 2, 'side']]]]);
  assert.deepEqual(page.errors, []);
});
