// The website (app/_headers), the native server (api.cpp) and the page's own <meta> must send one and the same policy.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = read('../index.html');
const meta = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)[1];
const headers = Object.fromEntries([...read('../_headers').matchAll(/^ {2}([A-Za-z-]+): (.*)$/gm)].map((m) => [m[1], m[2]]));

test('the website sends the page policy and refuses to be framed', () => {
  assert.equal(headers['Content-Security-Policy'], `${meta}; frame-ancestors 'none'`);
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
});

test('the native server sends the same headers', () => {
  const source = read('../../native/binder/src/api.cpp');
  const literals = /kContentSecurityPolicy =\n((?:\s*"[^"]*"\n?)+);/.exec(source)[1];
  const policy = [...literals.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join('');
  assert.equal(policy, headers['Content-Security-Policy']);
  for (const name of ['X-Frame-Options', 'X-Content-Type-Options', 'Referrer-Policy']) {
    assert.ok(source.includes(`{"${name}", "${headers[name]}"}`), name);
  }
});

test('nothing is loaded from a third-party font host', () => {
  assert.doesNotMatch(html + meta + read('../css/fonts.css').replace(/\/\*[\s\S]*?\*\//g, ''), /fonts\.(googleapis|gstatic)/);
  for (const [, file] of read('../css/fonts.css').matchAll(/url\(([^)]+)\)/g)) {
    assert.equal(readFileSync(new URL(`../css/${file}`, import.meta.url)).subarray(0, 4).toString(), 'wOF2', file);
  }
});
