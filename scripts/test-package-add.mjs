import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';
import { git } from './generation/git.mjs';
import { pnpmCommand, runProcesses } from './lib/processes.mjs';
import { copySource, readJson, writeJson } from './templates/files.mjs';

const source = path.resolve(import.meta.dirname, '..');
const scratch = mkdtempSync(path.join(tmpdir(), 'package-cli-verification-'));
console.log('Package CLI verification artifacts:', scratch);
const env = {
  ...process.env,
  CI: 'true',
  GIT_AUTHOR_NAME: 'CLI verification',
  GIT_AUTHOR_EMAIL: 'verification@example.test',
  GIT_COMMITTER_NAME: 'CLI verification',
  GIT_COMMITTER_EMAIL: 'verification@example.test',
};
delete env.NODE_PATH;
env.PATH = env.PATH?.split(path.delimiter)
  .filter((entry) => !entry.startsWith(source + path.sep))
  .join(path.delimiter);
async function run(root, args) {
  assert.equal(
    await runProcesses([pnpmCommand(args)], { cwd: root, env }),
    0,
    'pnpm ' + args.join(' ') + ' at ' + root
  );
}
function rejects(root, args, pattern) {
  const [command, cli] = pnpmCommand(args);
  const result = spawnSync(command, cli, { cwd: root, env, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr + result.stdout, pattern);
}
async function verifyReportNamedPackages(root) {
  await run(root, ['package:add', 'test-results']);
  const packageDirectory = path.join(root, 'packages/test-results');
  writeFileSync(path.join(packageDirectory, 'owned.txt'), 'user-owned package source\n');
  const files = new Map(
    ['package.json', 'src/index.ts', 'test/greet.test.ts', 'owned.txt'].map((file) => [
      file,
      readFileSync(path.join(packageDirectory, file)),
    ])
  );
  const before = parse(readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8'));
  const reports = [
    'test-results',
    'playwright-report',
    'packages/test-results/test-results',
    'packages/test-results/playwright-report',
  ];
  for (const relative of reports) {
    mkdirSync(path.join(root, relative), { recursive: true });
    writeFileSync(path.join(root, relative, 'artifact.json'), '{}\n');
  }
  await run(root, ['package:add', 'next-normal']);
  for (const [file, contents] of files)
    assert.deepEqual(readFileSync(path.join(packageDirectory, file)), contents);
  const next = parse(readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8'));
  assert.deepEqual(
    next.importers['packages/test-results'],
    before.importers['packages/test-results']
  );
  assert.equal(Object.keys(next.importers['packages/test-results'].devDependencies).length, 4);
  await run(root, ['package:add', 'playwright-report']);
  const reportImporter = parse(readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8')).importers[
    'packages/playwright-report'
  ];
  await run(root, ['package:add', 'next-report', '--offline']);
  assert.deepEqual(
    parse(readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8')).importers[
      'packages/playwright-report'
    ],
    reportImporter
  );
  await run(root, ['install', '--frozen-lockfile']);
  const snapshot = path.join(scratch, 'node-source-snapshot');
  copySource(root, snapshot);
  for (const relative of reports)
    assert.equal(existsSync(path.join(snapshot, relative)), false, relative);
  for (const name of ['test-results', 'playwright-report'])
    assert.equal(existsSync(path.join(snapshot, 'packages', name, 'package.json')), true);
  for (const [file, contents] of files)
    assert.deepEqual(readFileSync(path.join(snapshot, 'packages/test-results', file)), contents);
  // The source reports remain user-owned; copying never removes them from the project.
  for (const relative of reports)
    assert.equal(existsSync(path.join(root, relative, 'artifact.json')), true);
}

async function qualify(root, node) {
  const head = git(root, ['rev-parse', 'HEAD']);
  if (node) {
    rmSync(path.join(root, 'packages/example-library'), { recursive: true });
    await verifyReportNamedPackages(root);
  }
  writeFileSync(path.join(root, 'user-owned.txt'), 'preserve this custom file\n');
  const layer = node ? [] : ['--layer', 'shared'];
  for (const name of ['alpha', 'beta'])
    await run(root, ['package:add', name, ...layer, ...(name === 'beta' ? ['--offline'] : [])]);
  assert.equal(git(root, ['rev-parse', 'HEAD']), head);
  assert.equal(
    readFileSync(path.join(root, 'user-owned.txt'), 'utf8'),
    'preserve this custom file\n'
  );
  const parent = node ? 'packages' : 'packages/shared';
  const beta = path.join(root, parent, 'beta');
  const scope = readJson(path.join(root, 'package.json')).name.split('/')[0];
  const manifestFile = path.join(beta, 'package.json');
  const manifest = readJson(manifestFile);
  manifest.dependencies = { [scope + '/alpha']: 'workspace:*' };
  writeJson(manifestFile, manifest);
  writeFileSync(
    path.join(beta, 'src/index.ts'),
    readFileSync(path.join(beta, 'src/index.ts'), 'utf8') +
      "\nimport { greet as peerGreet } from '" +
      scope +
      "/alpha';\nexport const peerMessage = peerGreet({ name: 'peer' });\n"
  );
  writeFileSync(
    path.join(beta, 'test/peer.test.ts'),
    "import { expect, it } from 'vitest';\nimport { peerMessage } from '../src/index.js';\nit('uses the public peer API', () => { expect(peerMessage).toBe('Hello from peer!'); });\n"
  );
  await run(root, ['install', '--no-frozen-lockfile']);
  await run(root, ['format']);
  await run(root, ['install', '--frozen-lockfile']);
  await run(root, ['clean']);
  await run(root, ['validate']);
  assert.equal(
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        'console.log((await import(' + JSON.stringify(scope + '/beta') + ')).peerMessage)',
      ],
      { cwd: beta, env, encoding: 'utf8' }
    ).trim(),
    'Hello from peer!'
  );
  const before = git(root, ['status', '--porcelain']);
  rejects(root, ['package:add', 'alpha', ...layer], /already exists/u);
  rejects(root, ['package:add', '../escape', ...layer], /directory ID/u);
  rejects(
    root,
    ['package:add', 'wrong', ...(node ? ['--layer', 'shared'] : [])],
    node ? /do not accept --layer/u : /require --layer/u
  );
  assert.equal(git(root, ['status', '--porcelain']), before);
  writeJson(manifestFile, {
    ...manifest,
    devDependencies: { ...manifest.devDependencies, [scope + '/alpha']: 'workspace:*' },
    dependencies: undefined,
  });
  rejects(root, ['check:workspace', '--source'], /undeclared runtime dependency/u);
  writeJson(manifestFile, manifest);
  writeFileSync(
    path.join(beta, 'src/private.ts'),
    "export { greet } from '" + scope + "/alpha/src/index.js';\n"
  );
  rejects(root, ['check:workspace', '--source'], /non-public export/u);
  rmSync(path.join(beta, 'src/private.ts'));
  if (!node) {
    await run(root, ['package:add', 'provider', '--layer', 'adapters']);
    writeJson(manifestFile, {
      ...manifest,
      devDependencies: { ...manifest.devDependencies, [scope + '/provider']: 'workspace:*' },
    });
    rejects(root, ['check:workspace', '--source'], /adapter/u);
    writeJson(manifestFile, manifest);
  } else {
    const lock = parse(readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8'));
    assert.deepEqual(Object.keys(lock.importers).sort(), [
      '.',
      'packages/alpha',
      'packages/beta',
      'packages/next-normal',
      'packages/next-report',
      'packages/playwright-report',
      'packages/test-results',
    ]);
    assert.equal(existsSync(path.join(root, 'apps')), false);
    assert.doesNotMatch(
      JSON.stringify(lock.packages),
      /"(?:react|next|jsdom|happy-dom)@|@playwright\//u
    );
  }
  await run(root, ['check:workspace', '--source']);
}

// Exercise the actual source repository command without changing its checkout.
const twig = path.join(scratch, 'twig');
copySource(source, twig);
git(twig, ['init', '--quiet', '--initial-branch=main']);
git(twig, ['add', '.']);
git(twig, [
  '-c',
  'user.name=CLI verification',
  '-c',
  'user.email=verification@example.test',
  'commit',
  '--quiet',
  '-m',
  'fixture',
]);
await run(twig, ['install', '--frozen-lockfile']);
await run(twig, ['package:add', 'source-alpha', '--layer', 'shared']);
await run(twig, ['package:add', 'source-beta', '--layer', 'site']);
const sourceBeta = path.join(twig, 'packages/site/source-beta');
const sourceManifest = readJson(path.join(sourceBeta, 'package.json'));
writeJson(path.join(sourceBeta, 'package.json'), {
  ...sourceManifest,
  dependencies: { '@frontend/source-alpha': 'workspace:*' },
});
writeFileSync(
  path.join(sourceBeta, 'src/index.ts'),
  readFileSync(path.join(sourceBeta, 'src/index.ts'), 'utf8') +
    "\nexport { greet as peerGreet } from '@frontend/source-alpha';\n"
);
writeFileSync(
  path.join(sourceBeta, 'test/peer.test.ts'),
  "import { expect, it } from 'vitest';\nimport { peerGreet } from '../src/index.js';\nit('uses the shared public API from site', () => { expect(peerGreet({ name: 'peer' })).toBe('Hello from peer!'); });\n"
);
await run(twig, ['install', '--no-frozen-lockfile']);
await run(twig, ['install', '--frozen-lockfile']);
await run(twig, ['check:workspace', '--source']);
await run(twig, [
  '--filter',
  '@frontend/source-alpha',
  '--filter',
  '@frontend/source-beta',
  'build',
]);
await run(twig, [
  '--filter',
  '@frontend/source-alpha',
  '--filter',
  '@frontend/source-beta',
  'lint',
]);
await run(twig, [
  '--filter',
  '@frontend/source-alpha',
  '--filter',
  '@frontend/source-beta',
  'typecheck',
]);
await run(twig, [
  '--filter',
  '@frontend/source-alpha',
  '--filter',
  '@frontend/source-beta',
  'test',
]);

for (const node of [true, false]) {
  const generated = path.join(scratch, node ? 'node-origin' : 'frontend-origin');
  await run(source, [
    'repo:clone',
    '--output',
    generated,
    '--name',
    '@cli-check/workspace',
    '--no-verify',
    ...(node ? ['--preset', 'node'] : []),
  ]);
  const independent = path.join(scratch, node ? 'node-independent' : 'frontend-independent');
  git(source, ['clone', '--quiet', '--no-local', '--no-hardlinks', '--', generated, independent]);
  // Remove the origin project; only the independently committed artifact remains.
  rmSync(generated, { recursive: true, force: true });
  await run(independent, ['install', '--frozen-lockfile']);
  if (!node) await run(independent, ['bootstrap', '--source', 'default']);
  await qualify(independent, node);
  if (!node) {
    git(independent, ['add', '.']);
    git(independent, [
      '-c',
      'user.name=CLI verification',
      '-c',
      'user.email=verification@example.test',
      'commit',
      '--quiet',
      '-m',
      'test: qualify generated packages',
    ]);
    const alpha = readFileSync(path.join(independent, 'packages/shared/alpha/src/index.ts'));
    await run(source, [
      'template:clone',
      '--target',
      independent,
      '--name',
      'extra',
      '--no-verify',
    ]);
    assert.deepEqual(
      readFileSync(path.join(independent, 'packages/shared/alpha/src/index.ts')),
      alpha
    );
    await run(independent, ['package:add', 'after-app', '--layer', 'site', '--offline']);
    await run(independent, ['install', '--frozen-lockfile']);
  }
}
console.log(
  'Twig, independent Node/frontend package CLI, public imports and failure checks passed.'
);
