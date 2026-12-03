import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { stringify } from 'yaml';
import { discoverWorkspaces } from '../lib/workspace-discovery.mjs';
import { WORKSPACE_GROUPS } from '../lib/workspace-layers.mjs';
import { checkWorkspace } from '../lib/workspace-policy.mjs';
import { checkPublishedConsumers } from '../lib/published-workspaces.mjs';
import { dependencyFilters } from '../workspace/packages.mjs';
import { planProject } from '../templates/plan.mjs';
import { readAvailablePackages } from '../templates/packages.mjs';

const source = path.resolve(import.meta.dirname, '../..');
function fixture(context) {
  const root = mkdtempSync(path.join(tmpdir(), 'published-workspace-'));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (file, value) => {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, typeof value === 'string' ? value : JSON.stringify(value));
  };
  write('package.json', { name: '@fixture/workspace' });
  write(
    'pnpm-workspace.yaml',
    stringify({
      packages: ['packages/shared/*', 'packages/shared/published/*'],
      linkWorkspacePackages: false,
      preferWorkspacePackages: false,
    })
  );
  const original = JSON.parse(
    readFileSync(path.join(source, 'packages/shared/published/json-resources/package.json'), 'utf8')
  );
  function library(directory, overrides) {
    const manifest = {
      ...original,
      name: '@fixture/library',
      private: true,
      dependencies: {},
      devDependencies: {},
      exports: { '.': { import: './dist/index.js' } },
      workspaceEntrypoints: { '.': 'pure' },
      ...overrides,
    };
    write(directory + '/package.json', manifest);
    for (const file of ['README.md', 'tsconfig.json', 'tsconfig.build.json', 'vitest.config.ts'])
      write(directory + '/' + file, file.endsWith('.json') ? '{}' : '');
    write(directory + '/src/index.ts', 'export {};');
    return manifest;
  }
  const directory = 'packages/shared/published/tool';
  const published = library(directory, { name: '@vendor/tool', private: false });
  const consumer = library('packages/shared/library', {
    dependencies: { '@vendor/tool': '0.1.0' },
  });
  return {
    root,
    write,
    library,
    directory,
    published,
    consumer,
    save: () => {
      write(directory + '/package.json', published);
      write('packages/shared/library/package.json', consumer);
    },
    check: () => checkWorkspace(root, { checkExports: false }),
    workspaces: () => discoverWorkspaces(root, WORKSPACE_GROUPS),
  };
}

test('published sources have explicit discovery and normal consumers do not build their registry dependencies', () => {
  const workspaces = discoverWorkspaces(source, WORKSPACE_GROUPS);
  assert.deepEqual(
    workspaces
      .filter((entry) => entry.category === 'published')
      .map((entry) => entry.manifest.name)
      .sort(),
    ['@ttesjt/json-resources', '@ttesjt/text-catalog']
  );
  const template = workspaces.find(
    (entry) => entry.manifest.name === '@frontend/template-plain-next'
  );
  assert.ok(template);
  assert.ok(!dependencyFilters(source, [template]).some((value) => value.includes('/published/')));
});

test('only the published directory permits public identities, with complete release metadata', (context) => {
  const f = fixture(context);
  assert.deepEqual(f.check(), []);
  f.consumer.private = false;
  f.save();
  assert.match(f.check().join('\n'), /private ESM packages in the root scope/u);
  f.consumer.private = true;
  delete f.published.publishConfig;
  f.save();
  assert.match(f.check().join('\n'), /published sources require/u);
});

test('registry consumption does not validate exports against a different local source version', (context) => {
  const f = fixture(context);
  f.write(
    'packages/shared/library/src/index.ts',
    "export { value } from '@vendor/tool/registry-entry';"
  );
  // Like other external dependencies, installed exports are checked by types/build,
  // rather than substituting the development workspace's export map.
  assert.deepEqual(f.check(), []);
});

test('published tools retain shared dependency restrictions across every manifest group', (context) => {
  for (const group of [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ]) {
    const f = fixture(context);
    f.library('packages/site/domain', { name: '@fixture/domain' });
    f.library('packages/adapters/provider', { name: '@fixture/provider' });
    f.published[group] = {
      '@fixture/domain': 'workspace:*',
      '@fixture/provider': 'workspace:*',
      wrangler: '1.0.0',
    };
    f.save();
    const errors = f.check().join('\n');
    assert.match(errors, /shared packages cannot depend on site packages/u);
    assert.match(errors, /core and templates cannot depend on adapters/u);
    assert.match(errors, /forbidden adapter dependency chain/u);
  }
});

test('published consumers reject workspace and local protocols and unsafe linking preferences', (context) => {
  const f = fixture(context);
  for (const version of [
    'workspace:*',
    'link:../published/tool',
    'file:../published/tool',
    'catalog:',
  ]) {
    f.consumer.dependencies['@vendor/tool'] = version;
    f.save();
    assert.match(f.check().join('\n'), /must use an exact npm version/u);
  }
  f.consumer.dependencies['@vendor/tool'] = '0.1.0';
  f.save();
  f.write('pnpm-workspace.yaml', 'linkWorkspacePackages: true\n');
  assert.match(f.check().join('\n'), /linkWorkspacePackages: false/u);
  assert.match(f.check().join('\n'), /must be included in pnpm/u);
});

test('built checks reject local lock resolutions and installed links back to published source', (context) => {
  const f = fixture(context);
  f.write('packages/shared/library/node_modules/@vendor/tool/package.json', {
    name: '@vendor/tool',
    version: '0.1.0',
  });
  const lock = {
    importers: {
      'packages/shared/library': {
        dependencies: { '@vendor/tool': { specifier: '0.1.0', version: '0.1.0' } },
      },
    },
    packages: { '@vendor/tool@0.1.0': { resolution: { integrity: 'sha512-fixture' } } },
  };
  const check = () => {
    const errors = [];
    checkPublishedConsumers(f.root, f.workspaces(), errors, { checkInstalled: true });
    return errors.join('\n');
  };
  f.write('pnpm-lock.yaml', stringify(lock));
  assert.equal(check(), '');
  f.write('packages/shared/library/node_modules/@vendor/tool/package.json', {
    name: '@vendor/unrelated',
    version: '0.1.0',
  });
  assert.match(check(), /declared registry version/u);
  f.write('packages/shared/library/node_modules/@vendor/tool/package.json', {
    name: '@vendor/tool',
    version: '0.1.0',
  });
  lock.importers['packages/shared/library'].dependencies['@vendor/tool'].version =
    'link:../published/tool';
  f.write('pnpm-lock.yaml', stringify(lock));
  assert.match(check(), /locked registry resolution/u);
  lock.importers['packages/shared/library'].dependencies['@vendor/tool'].version = '0.1.0';
  f.write('pnpm-lock.yaml', stringify(lock));
  const installed = path.join(f.root, 'packages/shared/library/node_modules/@vendor/tool');
  rmSync(installed, { recursive: true });
  symlinkSync(path.join(f.root, f.directory), installed);
  assert.match(check(), /not published workspace source/u);
});

test('bare and selected clone plans never deliver or rename published sources', async (context) => {
  for (const options of [
    { templates: [], allShared: true },
    { templates: ['plain-next', 'studio', 'portfolio'] },
  ]) {
    const plan = await planProject(source, { ...options, name: '@other/project' });
    assert.ok(plan.packages.every((entry) => !entry.source.includes('/shared/published/')));
    assert.ok(!Object.keys(plan.mapping.packages).some((name) => name.startsWith('@ttesjt/')));
  }
  const f = fixture(context);
  f.write('packages/shared/published/package.json', f.consumer);
  assert.ok(
    ![...readAvailablePackages(f.root, '@target').values()].some(
      (entry) => entry.destination === 'packages/shared/published'
    )
  );
  assert.match(f.check().join('\n'), /source category, not a workspace/u);
});
