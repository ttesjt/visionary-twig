import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { parse, stringify } from 'yaml';
import { cloneRepository } from '../generation/create.mjs';
import { git } from '../generation/git.mjs';
import { addPackage, packageOptions } from '../packages/add.mjs';
import { readJson, writeJson, copySource } from '../templates/files.mjs';
import { checkDeliveredDocumentation } from '../templates/documentation.mjs';

const source = path.resolve(import.meta.dirname, '../..');
const noop = async () => {};
async function fixture(context, node = true) {
  const scratch = mkdtempSync(path.join(tmpdir(), 'package-add-test-'));
  context.after(() => rmSync(scratch, { recursive: true, force: true }));
  const target = path.join(scratch, 'project');
  await cloneRepository(source, target, node ? { preset: 'node' } : { bare: true }, { run: noop });
  return target;
}

test('package CLI accepts one ID and one explicit layer and rejects arbitrary paths/templates', () => {
  assert.deepEqual(packageOptions(['alpha', '--layer', 'shared', '--offline']), {
    name: 'alpha',
    layer: 'shared',
    offline: true,
  });
  for (const args of [
    ['../escape'],
    ['@scope/name'],
    ['UPPER'],
    ['a/b'],
    ['a\\b'],
    ['--template', '/tmp/source'],
    ['name', '--layer', 'other'],
    ['one', 'two'],
    ['one', '--layer', 'site', '--layer', 'shared'],
    ['--unknown'],
  ])
    assert.throws(() => packageOptions(args));
});

test('Node additions survive removed example and preserve dirty source, staged index, metadata and history', async (context) => {
  const root = await fixture(context);
  rmSync(path.join(root, 'packages/example-library'), { recursive: true });
  writeFileSync(path.join(root, 'README.md'), 'User-owned guide\n');
  git(root, ['add', 'README.md']);
  const index = git(root, ['diff', '--cached']);
  const head = git(root, ['rev-parse', 'HEAD']);
  const record = readFileSync(path.join(root, '.workspace-template.json'));
  for (const name of ['alpha', 'beta']) {
    const result = await addPackage(root, { name }, { run: noop });
    assert.equal(result.destination, 'packages/' + name);
    const manifest = readJson(path.join(root, result.destination, 'package.json'));
    assert.equal(manifest.name, '@workspace/' + name);
    assert.equal(manifest.workspaceKind, 'node-library');
    assert.equal(manifest.private, true);
    assert.equal(manifest.type, 'module');
    assert.match(
      readFileSync(path.join(root, result.destination, 'vitest.config.ts'), 'utf8'),
      /\.\.\/\.\.\/vitest.config.base.js/u
    );
    assert.match(
      readFileSync(path.join(root, result.destination, 'test/greet.test.ts'), 'utf8'),
      new RegExp('@workspace/' + name)
    );
  }
  assert.equal(git(root, ['rev-parse', 'HEAD']), head);
  assert.equal(git(root, ['diff', '--cached']), index);
  assert.equal(readFileSync(path.join(root, 'README.md'), 'utf8'), 'User-owned guide\n');
  assert.deepEqual(readFileSync(path.join(root, '.workspace-template.json')), record);
  checkDeliveredDocumentation(
    root,
    ['alpha', 'beta'].map((name) => path.join(root, 'packages', name, 'README.md'))
  );
  await assert.rejects(addPackage(root, { name: 'alpha' }, { run: noop }), /already exists/u);
  await assert.rejects(addPackage(root, { name: 'dist' }, { run: noop }), /ignored by Git/u);
  await assert.rejects(
    addPackage(root, { name: 'other', layer: 'shared' }, { run: noop }),
    /do not accept --layer/u
  );
});

test('frontend requires a layer, supports all layers and refuses duplicate names across layers', async (context) => {
  const root = await fixture(context, false);
  await assert.rejects(addPackage(root, { name: 'alpha' }, { run: noop }), /require --layer/u);
  for (const layer of ['shared', 'site', 'adapters']) {
    const name = layer + '-example';
    await addPackage(root, { name, layer }, { run: noop });
    assert.equal(
      readJson(path.join(root, 'packages', layer, name, 'tsconfig.json')).extends,
      '../../../tsconfig.node.json'
    );
  }
  await assert.rejects(
    addPackage(root, { name: 'site-example', layer: 'shared' }, { run: noop }),
    /already exists/u
  );
  checkDeliveredDocumentation(root);
});

test('qualification and final install failures roll back new files and lockfile without touching user edits', async (context) => {
  const root = await fixture(context);
  const before = readFileSync(path.join(root, 'pnpm-lock.yaml'));
  writeFileSync(path.join(root, 'user.txt'), 'preserve\n');
  for (const failAt of [1, 3]) {
    let calls = 0;
    await assert.rejects(
      addPackage(
        root,
        { name: 'failed' },
        {
          run: async () => {
            if (++calls === failAt) throw new Error('injected failure');
          },
        }
      ),
      /injected failure/u
    );
    assert.equal(existsSync(path.join(root, 'packages/failed')), false);
    assert.deepEqual(readFileSync(path.join(root, 'pnpm-lock.yaml')), before);
    assert.equal(readFileSync(path.join(root, 'user.txt'), 'utf8'), 'preserve\n');
  }
  await assert.rejects(
    addPackage(
      root,
      { name: 'pin-drift' },
      {
        run: async (directory) => {
          const file = path.join(directory, 'pnpm-lock.yaml');
          const lock = parse(readFileSync(file, 'utf8'));
          lock.importers['.'].devDependencies.typescript.version = '999.0.0';
          writeFileSync(file, stringify(lock));
        },
      }
    ),
    /existing dependency resolutions/u
  );
  assert.deepEqual(readFileSync(path.join(root, 'pnpm-lock.yaml')), before);
  assert.equal(existsSync(path.join(root, 'packages/pin-drift')), false);
  await addPackage(root, { name: 'retry' }, { run: noop });
  const afterRetry = readFileSync(path.join(root, 'pnpm-lock.yaml'));
  let calls = 0;
  await assert.rejects(
    addPackage(
      root,
      { name: 'edited' },
      {
        run: async (directory) => {
          if (++calls === 3) {
            writeFileSync(
              path.join(directory, 'packages/edited/README.md'),
              'concurrent user text\n'
            );
            throw new Error('install failed after user edit');
          }
        },
      }
    ),
    /concurrent edits/u
  );
  assert.equal(
    readFileSync(path.join(root, 'packages/edited/README.md'), 'utf8'),
    'concurrent user text\n'
  );
  assert.deepEqual(readFileSync(path.join(root, 'pnpm-lock.yaml')), afterRetry);
});

test('symlinks, concurrent root changes and generator locks fail safely', async (context) => {
  const root = await fixture(context);
  symlinkSync('/nonexistent', path.join(root, 'packages/broken'));
  await assert.rejects(addPackage(root, { name: 'broken' }, { run: noop }), /symlinks/u);
  rmSync(path.join(root, 'packages/broken'));
  let calls = 0;
  await assert.rejects(
    addPackage(
      root,
      { name: 'racing' },
      {
        run: async () => {
          if (++calls === 1)
            writeFileSync(path.join(root, 'pnpm-lock.yaml'), '# concurrent edit\n');
        },
      }
    ),
    /Target changed/u
  );
  assert.equal(readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8'), '# concurrent edit\n');
  assert.equal(existsSync(path.join(root, 'packages/racing')), false);
  const lock = git(root, [
    'rev-parse',
    '--path-format=absolute',
    '--git-path',
    'workspace-template.lock',
  ]).trim();
  writeFileSync(lock, 'other task');
  await assert.rejects(addPackage(root, { name: 'locked' }, { run: noop }), /Another generation/u);
  assert.equal(readFileSync(lock, 'utf8'), 'other task');
});

test('unbundled Twig uses the registered source and applies layer policy', async (context) => {
  const root = await fixture(context, false);
  rmSync(path.join(root, '.twig'), { recursive: true });
  copySource(
    path.join(source, 'packages/templates/node-library'),
    path.join(root, 'packages/templates/node-library')
  );
  copySource(
    path.join(source, 'packages/templates/catalog.json'),
    path.join(root, 'packages/templates/catalog.json')
  );
  const catalog = readJson(path.join(root, 'packages/templates/catalog.json'));
  catalog.templates = catalog.templates.filter(({ id }) => id === 'node-library');
  writeJson(path.join(root, 'packages/templates/catalog.json'), catalog);
  // Source repository documentation coordinates.
  copySource(
    path.join(source, 'docs/template-repository'),
    path.join(root, 'docs/template-repository')
  );
  await addPackage(root, { name: 'twig-example', layer: 'shared' }, { run: noop });
  assert.equal(
    readJson(path.join(root, 'packages/shared/twig-example/package.json')).name,
    '@frontend/twig-example'
  );
});

test('existing report-named Node packages survive snapshots while actual reports stay local', async (context) => {
  const root = await fixture(context);
  await addPackage(root, { name: 'test-results' }, { run: noop });
  await addPackage(root, { name: 'playwright-report' }, { run: noop });
  const existing = readFileSync(path.join(root, 'packages/test-results/src/index.ts'));
  const before = parse(readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8'));
  for (const relative of [
    'test-results',
    'playwright-report',
    'packages/test-results/test-results',
    'packages/playwright-report/playwright-report',
  ]) {
    mkdirSync(path.join(root, relative), { recursive: true });
    writeFileSync(path.join(root, relative, 'artifact.json'), '{}\n');
  }
  await addPackage(
    root,
    { name: 'next-normal' },
    {
      run: async (directory) => {
        if (existsSync(path.join(directory, '.git'))) return;
        assert.deepEqual(
          readFileSync(path.join(directory, 'packages/test-results/src/index.ts')),
          existing
        );
        assert.equal(
          existsSync(path.join(directory, 'packages/playwright-report/package.json')),
          true
        );
        for (const relative of [
          'test-results',
          'playwright-report',
          'packages/test-results/test-results',
          'packages/playwright-report/playwright-report',
        ])
          assert.equal(existsSync(path.join(directory, relative)), false, relative);
      },
    }
  );
  const after = parse(readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8'));
  for (const name of ['test-results', 'playwright-report'])
    assert.deepEqual(after.importers['packages/' + name], before.importers['packages/' + name]);
  assert.deepEqual(readFileSync(path.join(root, 'packages/test-results/src/index.ts')), existing);
  const lock = readFileSync(path.join(root, 'pnpm-lock.yaml'));
  await assert.rejects(
    addPackage(
      root,
      { name: 'lost-candidate' },
      {
        run: async (directory) => {
          rmSync(path.join(directory, 'packages/test-results/package.json'), { force: true });
        },
      }
    ),
    /Existing workspace manifest is missing/u
  );
  assert.deepEqual(readFileSync(path.join(root, 'pnpm-lock.yaml')), lock);
  assert.equal(existsSync(path.join(root, 'packages/lost-candidate')), false);
});
