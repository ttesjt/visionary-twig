import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { emitReleaseModules, moduleSpecifiers } from '../releases/text-catalog/modules.mjs';
import { readReleaseConfiguration } from '../releases/text-catalog/manifest.mjs';
import { buildTextCatalogRelease } from '../releases/text-catalog/build.mjs';

const root = path.resolve(import.meta.dirname, '../..');

test('release dependencies and all five entry identities are independent of workspace protocols', () => {
  const { source, manifest } = readReleaseConfiguration(root);
  assert.equal(manifest.name, '@ttesjt/text-catalog');
  assert.equal(manifest.private, undefined);
  assert.equal(manifest.license, 'MIT');
  assert.deepEqual(manifest.exports, source.exports);
  assert.equal(Object.keys(manifest.exports).length, 5);
  assert.deepEqual(Object.keys(manifest.dependencies), ['zod']);
  assert.ok(manifest.peerDependencies.react);
  assert.doesNotMatch(JSON.stringify(manifest), /workspace:|catalog:|@frontend\//u);
});

test('module relocation recognizes declaration imports, ESM exports and client directives', () => {
  const source = `'use client';
import type { Value } from '@frontend/json-resources';
export type V = import('@frontend/json-resources/resource').Value;
export { value } from './value.js';
const load = () => import('./lazy.js');`;
  assert.deepEqual(
    moduleSpecifiers('entry.d.ts', source).map((reference) => reference.value),
    ['@frontend/json-resources', '@frontend/json-resources/resource', './value.js', './lazy.js']
  );
  assert.throws(
    () => moduleSpecifiers('entry.js', 'const value = import(computed);'),
    /literal module specifiers/u
  );
});

test('release construction refuses an existing destination before compiling or changing files', async (context) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'text-release-existing-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const existing = path.join(directory, 'README.md');
  writeFileSync(existing, 'user owned');
  await assert.rejects(buildTextCatalogRelease(root, directory), /destination already exists/u);
  assert.equal(readFileSync(existing, 'utf8'), 'user owned');
});

test('a shared embedded graph relocates JavaScript and declaration imports without copying tests', (context) => {
  const fixture = mkdtempSync(path.join(tmpdir(), 'text-release-modules-'));
  context.after(() => rmSync(fixture, { recursive: true, force: true }));
  const owners = ['text', 'prepared'].map((name) => {
    const directory = path.join(fixture, name);
    mkdirSync(path.join(directory, 'dist'), { recursive: true });
    return {
      name: '@source/' + name,
      directory,
      dist: path.join(directory, 'dist'),
      output: name === 'text' ? 'dist' : 'dist/internal/prepared',
      exports: { '.': { import: './dist/index.js', types: './dist/index.d.ts' } },
    };
  });
  const [text, prepared] = owners;
  const write = (owner, file, content) => writeFileSync(path.join(owner.dist, file), content);
  write(
    text,
    'index.js',
    "'use client';\nexport { value } from '@source/prepared';\n//# sourceMappingURL=index.js.map\n"
  );
  write(text, 'index.d.ts', "export type Value = import('@source/prepared').Value;\n");
  write(prepared, 'index.js', 'export const value = 1;\n');
  write(prepared, 'index.d.ts', 'export type Value = number;\n');
  write(prepared, 'unused.test.js', "throw new Error('test must not ship');");
  const destination = path.join(fixture, 'release');
  emitReleaseModules(
    destination,
    owners,
    [path.join(text.dist, 'index.js'), path.join(text.dist, 'index.d.ts')],
    new Set()
  );
  const runtime = readFileSync(path.join(destination, 'dist/index.js'), 'utf8');
  assert.ok(runtime.startsWith("'use client';"));
  assert.match(runtime, /\.\/internal\/prepared\/index\.js/u);
  assert.doesNotMatch(runtime, /@source|sourceMappingURL/u);
  assert.match(
    readFileSync(path.join(destination, 'dist/index.d.ts'), 'utf8'),
    /import\("\.\/internal\/prepared\/index\.js"\)/u
  );
  assert.ok(existsSync(path.join(destination, 'dist/internal/prepared/index.d.ts')));
  assert.equal(existsSync(path.join(destination, 'dist/internal/prepared/unused.test.js')), false);
  write(text, 'index.js', "export { secret } from '@private/missing';\n");
  assert.throws(
    () => emitReleaseModules(destination, owners, [path.join(text.dist, 'index.js')], new Set()),
    /Undeclared release dependency/u
  );
  write(text, 'index.js', "export { missing } from './missing.js';\n");
  assert.throws(
    () => emitReleaseModules(destination, owners, [path.join(text.dist, 'index.js')], new Set()),
    /ENOENT/u
  );
});
