import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { test } from 'node:test';

// A class named in AndroidManifest.xml that isn't in the app makes Android kill it before the first screen
// ("Unable to instantiate application ..."). That happened once when Chaquopy was removed but its PyApplication stayed named.
const root = new URL('../../android/app/', import.meta.url);
const manifest = readFileSync(new URL('src/main/AndroidManifest.xml', root), 'utf8');
const gradle = readFileSync(new URL('build.gradle.kts', root), 'utf8');
const namespace = /namespace\s*=\s*"([^"]+)"/.exec(gradle)[1];
const libraryGroups = [...gradle.matchAll(/implementation\("([^":]+):/g)].map((m) => m[1]);

function classNames() {
  const names = [];
  for (const tag of manifest.matchAll(/<(application|activity|service|receiver|provider)\b[^>]*>/g)) {
    const m = /android:name="([^"]+)"/.exec(tag[0]);
    if (m) names.push(m[1]);
  }
  return names;
}

test('every class the manifest names is in the app or in a library it depends on', () => {
  const names = classNames();
  assert.ok(names.includes('.MainActivity'), 'found the launcher activity');
  for (const name of names) {
    const full = name.startsWith('.') ? namespace + name : name;
    const source = new URL(`src/main/java/${full.replace(/\./g, '/')}`, root);
    const inApp = existsSync(source.pathname + '.kt') || existsSync(source.pathname + '.java');
    const inLibrary = libraryGroups.some((g) => full.startsWith(g + '.'));
    assert.ok(inApp || inLibrary, `${name} is named in AndroidManifest.xml but is neither in the app sources nor in a dependency`);
  }
});

test('the manifest names no Chaquopy / Python class', () => {
  assert.doesNotMatch(manifest, /chaquo|PyApplication/i);
});
