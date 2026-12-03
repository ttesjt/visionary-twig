import { readFile, mkdir, cp, writeFile, rename, lstat } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';
import { moduleSpecifiers } from './modules.mjs';
import { PUBLIC_REGISTRY } from './manifest.mjs';

export function runVerification(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Release verification failed: ' + command);
}

export async function checkBrowserGraph(directory, entry, allowedDependencies) {
  const pending = [path.join(directory, entry)];
  const checked = new Set();
  while (pending.length) {
    const file = pending.pop();
    if (checked.has(file)) continue;
    checked.add(file);
    for (const { value } of moduleSpecifiers(file, await readFile(file, 'utf8'))) {
      if (value.startsWith('.')) pending.push(path.resolve(path.dirname(file), value));
      else {
        const name = value.startsWith('@')
          ? value.split('/').slice(0, 2).join('/')
          : value.split('/')[0];
        if (!allowedDependencies.has(name))
          throw new Error('Unexpected browser dependency: ' + value);
      }
    }
  }
}

export async function createReleaseProject(
  root,
  { directory, fixtures, packageSpec, output, dependencies = [], extraDependencies = {} }
) {
  const release = JSON.parse(await readFile(path.join(root, directory, 'release.json'), 'utf8'));
  const name = release.name;
  const registryVersion = packageSpec.startsWith('@')
    ? packageSpec.slice((name + '@').length)
    : undefined;
  if (
    registryVersion !== undefined &&
    (!packageSpec.startsWith(name + '@') || !/^\d+\.\d+\.\d+$/u.test(registryVersion))
  )
    throw new Error('Choose an exact registry version or a local tarball for ' + name);
  const destination = path.resolve(output);
  await mkdir(path.dirname(destination), { recursive: true });
  await mkdir(destination);
  const { catalog } = parse(await readFile(path.join(root, 'pnpm-workspace.yaml'), 'utf8'));
  const versions = Object.fromEntries(
    dependencies.map((dependency) => [dependency, catalog[dependency]])
  );
  await writeFile(
    path.join(destination, 'package.json'),
    JSON.stringify(
      {
        name: 'release-verification',
        private: true,
        type: 'module',
        dependencies: {
          ...versions,
          ...extraDependencies,
          [name]: registryVersion ?? path.resolve(packageSpec),
        },
      },
      null,
      2
    )
  );
  await writeFile(
    path.join(destination, '.npmrc'),
    `registry=${PUBLIC_REGISTRY}\n${name.split('/')[0]}:registry=${PUBLIC_REGISTRY}\n`
  );
  await cp(path.join(root, fixtures), destination, { recursive: true });
  await rename(path.join(destination, 'types.ts.fixture'), path.join(destination, 'types.ts'));
  runVerification(
    'npm',
    [
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--cache',
      '.npm-cache',
      '--registry=' + PUBLIC_REGISTRY,
      '--' + name.split('/')[0] + ':registry=' + PUBLIC_REGISTRY,
    ],
    destination
  );
  const installed = path.join(destination, 'node_modules', name);
  if ((await lstat(installed)).isSymbolicLink()) throw new Error('Release installation is linked.');
  const manifest = JSON.parse(await readFile(path.join(installed, 'package.json'), 'utf8'));
  if (manifest.name !== name || (registryVersion && manifest.version !== registryVersion))
    throw new Error('Unexpected installed release identity.');
  return { destination, installed, manifest };
}

export function checkDeclarations(destination, types) {
  runVerification(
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
      types,
      'types.ts',
    ],
    destination
  );
}
