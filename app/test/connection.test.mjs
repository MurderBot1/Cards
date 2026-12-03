import assert from 'node:assert/strict';
import test from 'node:test';
import { createConnection } from '../js/connection.js';

test('offline when the browser says so, or a request could not be made; back when it works again', () => {
  const seen = [];
  const c = createConnection({ onChange: (o) => seen.push(o) });
  assert.equal(c.offline, false);
  c.report(true);
  assert.deepEqual(seen, [], 'no change, nothing said');
  c.report(false);
  assert.equal(c.offline, true);
  c.report(false);
  c.report(true);
  assert.equal(c.offline, false);
  c.setBrowser(false);
  assert.equal(c.offline, true);
  c.setBrowser(true);
  assert.deepEqual(seen, [true, false, true, false]);
});

test('coming back online forgives a failed request', () => {
  const c = createConnection();
  c.report(false);
  c.setBrowser(true);
  assert.equal(c.offline, false);
});
