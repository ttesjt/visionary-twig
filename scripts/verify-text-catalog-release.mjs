import { readFile, mkdir, cp, writeFile, rename, lstat } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';
import { moduleSpecifiers } from './releases/text-catalog/modules.mjs';
import { PUBLIC_REGISTRY, readReleaseConfiguration } from './releases/text-catalog/manifest.mjs';

const root = path.resolve(import.meta.dirname, '..');
function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Release verification failed: ' + command);
}

async function checkBrowserGraph(directory, entry) {
  const pending = [path.join(directory, entry)];
  const checked = new Set();
  while (pending.length) {
    const file = pending.pop();
    if (checked.has(file)) continue;
    checked.add(file);
    for (const { value } of moduleSpecifiers(file, await readFile(file, 'utf8'))) {
      if (value.startsWith('.')) pending.push(path.resolve(path.dirname(file), value));
      else if (!['zod', 'react', 'react/jsx-runtime'].includes(value))
        throw new Error('Unexpected browser dependency: ' + value);
    }
  }
}

try {
  const { values } = parseArgs({
    options: { package: { type: 'string' }, output: { type: 'string' } },
  });
  if (!values.package || !values.output)
    throw new Error('Provide --package <tarball-or-registry-version> --output <new-directory>.');
  const { manifest: release } = readReleaseConfiguration(root);
  const packageName = release.name;
  const registryVersion = values.package.startsWith('@')
    ? values.package.slice((packageName + '@').length)
    : undefined;
  if (
    registryVersion !== undefined &&
    (!values.package.startsWith(packageName + '@') || !/^\d+\.\d+\.\d+$/u.test(registryVersion))
  )
    throw new Error('Choose an exact Text Catalog registry version or a local tarball.');
  const destination = path.resolve(values.output);
  await mkdir(path.dirname(destination), { recursive: true });
  await mkdir(destination);
  const { catalog } = parse(await readFile(path.join(root, 'pnpm-workspace.yaml'), 'utf8'));
  const dependencies = Object.fromEntries(
    ['react', 'react-dom', 'typescript', '@types/node', '@types/react', '@types/react-dom'].map(
      (name) => [name, catalog[name]]
    )
  );
  dependencies[packageName] = registryVersion ?? path.resolve(values.package);
  await writeFile(
    path.join(destination, 'package.json'),
    JSON.stringify(
      { name: 'text-catalog-verification', private: true, type: 'module', dependencies },
      null,
      2
    )
  );
  await writeFile(
    path.join(destination, '.npmrc'),
    'registry=' +
      PUBLIC_REGISTRY +
      '\n' +
      packageName.split('/')[0] +
      ':registry=' +
      PUBLIC_REGISTRY +
      '\n'
  );
  await cp(path.join(root, 'scripts/releases/text-catalog/fixtures'), destination, {
    recursive: true,
  });
  await rename(path.join(destination, 'types.ts.fixture'), path.join(destination, 'types.ts'));
  run(
    'npm',
    ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--cache', '.npm-cache'],
    destination
  );
  const installed = path.join(destination, 'node_modules', packageName);
  if ((await lstat(installed)).isSymbolicLink()) throw new Error('Release installation is linked.');
  const manifest = JSON.parse(await readFile(path.join(installed, 'package.json'), 'utf8'));
  if (manifest.name !== packageName || (registryVersion && manifest.version !== registryVersion))
    throw new Error('Unexpected installed release identity.');
  for (const entry of ['.', './resource', './resource/react', './resource/content'])
    await checkBrowserGraph(installed, manifest.exports[entry].import);
  const client = await readFile(
    path.join(installed, manifest.exports['./resource/react'].import),
    'utf8'
  );
  if (!/^['"]use client['"]/u.test(client))
    throw new Error('Published React entry lost use client.');
  for (const name of ['runtime', 'react']) run(process.execPath, [name + '.mjs'], destination);
  run(
    process.execPath,
    [
      path.join(destination, 'node_modules/typescript/bin/tsc'),
      '--noEmit',
      '--strict',
      '--module',
      'nodenext',
      '--target',
      'es2022',
      '--types',
      'node,react',
      'types.ts',
    ],
    destination
  );
  run(
    process.execPath,
    ['engine.mjs', path.join(root, 'packages/shared/json-resources/dist/node.js')],
    destination
  );
  console.log('Independent Text Catalog verification passed at ' + destination);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
