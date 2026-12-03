import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ensureResourceRegistry } from '../generation/registry.mjs';

test('registry requirements preserve user settings and reject conflicting scope routing', (context) => {
  const root = mkdtempSync(path.join(tmpdir(), 'resource-registry-'));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, '.npmrc');
  const settings = '# user settings\n@other:registry=https://example.invalid';
  writeFileSync(file, settings);
  ensureResourceRegistry(root);
  const expected = settings + '\n@ttesjt:registry=https://registry.npmjs.org/\n';
  assert.equal(readFileSync(file, 'utf8'), expected);
  ensureResourceRegistry(root);
  assert.equal(readFileSync(file, 'utf8'), expected);
  writeFileSync(file, expected + '@ttesjt:registry=https://npm.pkg.github.com/\n');
  const conflict = readFileSync(file, 'utf8');
  assert.throws(() => ensureResourceRegistry(root), /Conflicting target registry for @ttesjt/u);
  assert.equal(readFileSync(file, 'utf8'), conflict);
});
