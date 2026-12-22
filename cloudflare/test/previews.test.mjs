// Branch previews run unreviewed code: they must have no way to the production database.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import worker from '../src/worker.js';

test('the previews block binds no production database', async () => {
  const text = await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const config = JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
  const production = config.d1_databases.map((d) => d.database_id);
  assert.ok(config.previews, 'preview builds need the block');
  for (const d of config.previews.d1_databases || []) assert.ok(d.database_id && !production.includes(d.database_id));
});

test('without a database the API and public pages say so', async () => {
  for (const path of ['/api/auth/me', '/s/abc', '/julie/wishlist']) {
    assert.equal((await worker.fetch(new Request(`https://preview.example${path}`), {})).status, 503, path);
  }
});
