import { cp, lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { readReleaseConfiguration } from './manifest.mjs';
import { emitReleaseModules } from './modules.mjs';

/** Builds an independent artifact while source workspaces retain their normal identity. */
export async function buildRelease(
  root,
  destination,
  {
    directory,
    readme,
    embeddedDirectories = [],
    dependencyDirectories = embeddedDirectories,
    dependencyMappings = {},
  }
) {
  try {
    await lstat(destination);
    throw new Error('Release destination already exists: ' + destination);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const { source, embedded, manifest } = readReleaseConfiguration(
    root,
    directory,
    embeddedDirectories,
    dependencyMappings
  );
  const compiler = fileURLToPath(import.meta.resolve('typescript/lib/tsc.js'));
  const compilation = spawnSync(
    process.execPath,
    [
      compiler,
      '--build',
      ...[...dependencyDirectories, directory].map((entry) => entry + '/tsconfig.build.json'),
      '--force',
    ],
    { cwd: root, stdio: 'inherit' }
  );
  if (compilation.error) throw compilation.error;
  if (compilation.status !== 0) throw new Error('Release compilation failed: ' + manifest.name);
  await mkdir(path.dirname(destination), { recursive: true });
  const stage = await mkdtemp(path.join(path.dirname(destination), '.package-release-'));
  try {
    const owners = [
      { ...source, directory: path.join(root, directory), output: 'dist' },
      ...embedded.map((entry, index) => ({
        ...entry,
        directory: path.join(root, embeddedDirectories[index]),
        output: 'dist/internal/' + path.basename(embeddedDirectories[index]),
      })),
    ].map((entry) => ({ ...entry, dist: path.join(entry.directory, 'dist') }));
    const entries = Object.values(source.exports).flatMap((entry) =>
      [entry.import, entry.types].map((file) => path.resolve(owners[0].directory, file))
    );
    emitReleaseModules(
      stage,
      owners,
      entries,
      new Set([
        ...Object.keys(manifest.dependencies),
        ...Object.keys(manifest.peerDependencies ?? {}),
      ]),
      Object.fromEntries(
        Object.entries(dependencyMappings).map(([name, entry]) => [name, entry.name])
      )
    );
    await writeFile(path.join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
    await cp(path.join(root, readme), path.join(stage, 'README.md'));
    await cp(path.join(root, 'LICENSE'), path.join(stage, 'LICENSE'));
    await mkdir(destination);
    await rename(stage, destination);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
  return manifest;
}
