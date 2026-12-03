import { cp, lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  EMBEDDED_PACKAGE_DIRECTORY,
  TEXT_PACKAGE_DIRECTORY,
  readReleaseConfiguration,
} from './manifest.mjs';
import { emitReleaseModules } from './modules.mjs';

/** A separate artifact leaves the source workspace manifest and its consumers intact. */
export async function buildTextCatalogRelease(root, destination) {
  try {
    await lstat(destination);
    throw new Error('Release destination already exists: ' + destination);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const { source, embedded, manifest } = readReleaseConfiguration(root);
  const compiler = fileURLToPath(import.meta.resolve('typescript/lib/tsc.js'));
  const build = spawnSync(
    process.execPath,
    [
      compiler,
      '--build',
      EMBEDDED_PACKAGE_DIRECTORY + '/tsconfig.build.json',
      TEXT_PACKAGE_DIRECTORY + '/tsconfig.build.json',
      '--force',
    ],
    { cwd: root, stdio: 'inherit' }
  );
  if (build.error) throw build.error;
  if (build.status !== 0) throw new Error('Text Catalog compilation failed.');
  await mkdir(path.dirname(destination), { recursive: true });
  const stage = await mkdtemp(path.join(path.dirname(destination), '.text-catalog-release-'));
  try {
    const owners = [
      { ...source, directory: path.join(root, TEXT_PACKAGE_DIRECTORY), output: 'dist' },
      {
        ...embedded,
        directory: path.join(root, EMBEDDED_PACKAGE_DIRECTORY),
        output: 'dist/internal/json-resources',
      },
    ].map((owner) => ({ ...owner, dist: path.join(owner.directory, 'dist') }));
    const entries = Object.values(source.exports).flatMap((entry) =>
      [entry.import, entry.types].map((file) => path.resolve(owners[0].directory, file))
    );
    emitReleaseModules(
      stage,
      owners,
      entries,
      new Set([...Object.keys(manifest.dependencies), ...Object.keys(manifest.peerDependencies)])
    );
    await writeFile(path.join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
    await cp(
      path.join(root, 'scripts/releases/text-catalog/README.md'),
      path.join(stage, 'README.md')
    );
    await cp(path.join(root, 'LICENSE'), path.join(stage, 'LICENSE'));
    // Claim the output only once all modules and metadata have been assembled.
    await mkdir(destination);
    await rename(stage, destination);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
  return manifest;
}
