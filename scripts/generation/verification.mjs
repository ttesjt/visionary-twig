import assert from 'node:assert/strict';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { discoverApps } from '../../tooling/workspace-apps.ts';
import { readWorkspaceRecord } from './record.mjs';
import { git } from './git.mjs';
import { checkDeliveredDocumentation } from '../templates/documentation.mjs';

const RESOURCE_PACKAGES = ['@ttesjt/text-catalog', '@ttesjt/json-resources'];

/** Assert actual installed/locked npm ownership, not just dependency spelling. */
function verifyRegistryResources(root, manifest, lock) {
  for (const name of RESOURCE_PACKAGES) {
    const version = manifest.devDependencies[name];
    assert.match(version, /^\d+\.\d+\.\d+$/u);
    const installed = path.join(root, 'node_modules', name);
    assert.equal(
      JSON.parse(readFileSync(path.join(installed, 'package.json'), 'utf8')).version,
      version
    );
    assert.ok(!realpathSync(installed).includes('/packages/shared/published/'));
    assert.ok(lock.packages[name + '@' + version].resolution.integrity);
    for (const importer of Object.values(lock.importers))
      for (const group of ['dependencies', 'devDependencies', 'optionalDependencies']) {
        const entry = importer[group]?.[name];
        if (!entry) continue;
        assert.equal(entry.specifier, version);
        assert.ok(entry.version === version || entry.version.startsWith(version + '('));
      }
  }
  assert.ok(Object.keys(lock.importers).every((id) => !id.includes('/published/')));
  assert.match(
    readFileSync(path.join(root, '.npmrc'), 'utf8'),
    /^@ttesjt:registry=https:\/\/registry.npmjs.org\/$/mu
  );
}

/** Source-only acceptance of the actual public CLI artifact, including each task's Git boundary. */
export function verifyGeneratedWorkspace(root, applications, { adapters = [] } = {}) {
  const read = (file) => readFileSync(path.join(root, file), 'utf8');
  const manifest = JSON.parse(read('package.json'));
  const record = readWorkspaceRecord(root);
  assert.deepEqual(
    discoverApps(root)
      .map((app) => app.id)
      .sort(),
    applications.map(([id]) => id).sort()
  );
  assert.equal(manifest.workspaceDefaultApp, applications[0]?.[0]);
  assert.equal(git(root, ['rev-list', '--count', 'HEAD']).trim(), String(applications.length + 1));
  assert.equal(git(root, ['remote']), '');
  assert.equal(git(root, ['status', '--porcelain=v1']), '');
  const commits = git(root, ['rev-list', '--reverse', 'HEAD']).trim().split('\n');
  assert.equal(
    git(root, ['show', '-s', '--format=%s', commits[0]]).trim(),
    'chore(workspace): initialize frontend monorepo'
  );
  for (const [index, [id, template]] of applications.entries()) {
    const commit = commits[index + 1];
    assert.equal(
      git(root, ['show', '-s', '--format=%s', commit]).trim(),
      'feat(' + id + '): initialize from ' + template
    );
    const files = git(root, ['diff-tree', '--no-commit-id', '--name-only', '-r', commit])
      .trim()
      .split('\n');
    assert.ok(
      files.every(
        (file) =>
          file.startsWith('apps/' + id + '/') ||
          file.startsWith('packages/site/') ||
          file.startsWith('packages/adapters/') ||
          file.startsWith('packages/shared/') ||
          [
            'package.json',
            'pnpm-workspace.yaml',
            'pnpm-lock.yaml',
            '.workspace-template.json',
            '.npmrc',
          ].includes(file)
      )
    );
    assert.equal(JSON.parse(read('apps/' + id + '/package.json')).name, record.scope + '/' + id);
  }
  for (const absent of [
    'packages/templates',
    'scaffolds',
    'scripts/templates',
    'scripts/generation',
    'scripts/clone-template.mjs',
    'docs/template-repository',
    'packages/shared/published',
    'packages/shared/text-catalog',
    'packages/shared/json-resources',
    'scripts/releases',
    'scripts/release-text-catalog.mjs',
    'scripts/release-json-resources.mjs',
  ])
    assert.equal(existsSync(path.join(root, absent)), false, absent);
  assert.deepEqual(parse(read('pnpm-workspace.yaml')).packages, [
    'apps/*',
    'packages/shared/*',
    'packages/site/*',
    'packages/adapters/*',
  ]);
  const lock = parse(read('pnpm-lock.yaml'));
  assert.deepEqual(
    Object.keys(lock.importers)
      .filter((id) => id.startsWith('packages/adapters/'))
      .sort(),
    adapters.map((id) => 'packages/adapters/' + id).sort()
  );
  if (!adapters.length) assert.doesNotMatch(read('pnpm-lock.yaml'), /wrangler@|@cloudflare\//);
  assert.doesNotMatch(read('.npmrc'), /NODE_AUTH_TOKEN|npm.pkg.github.com/);
  verifyRegistryResources(root, manifest, lock);
  assert.equal(read('README.md'), git(root, ['show', commits[0] + ':README.md']));
  checkDeliveredDocumentation(root);
}
