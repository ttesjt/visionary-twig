import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readReleaseConfiguration } from '../releases/lib/manifest.mjs';
import { JSON_PACKAGE_DIRECTORY } from '../releases/json-resources/build.mjs';

test('JSON Resources publishes all four entries with public dependencies and MIT metadata', () => {
  const root = path.resolve(import.meta.dirname, '../..');
  const { source, manifest } = readReleaseConfiguration(root, JSON_PACKAGE_DIRECTORY);
  assert.equal(manifest.name, '@ttesjt/json-resources');
  assert.equal(manifest.license, 'MIT');
  assert.deepEqual(manifest.exports, source.exports);
  assert.equal(Object.keys(manifest.exports).length, 4);
  assert.deepEqual(Object.keys(manifest.dependencies), ['zod']);
  assert.equal(manifest.peerDependencies, undefined);
  assert.doesNotMatch(JSON.stringify(manifest), /@frontend\/|workspace:|catalog:/u);
});
