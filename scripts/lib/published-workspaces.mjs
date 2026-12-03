import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { DEPENDENCY_GROUPS } from './workspace-discovery.mjs';
import { checkPrivateWorkspaceIdentity } from './package-policy.mjs';
import { PUBLIC_NPM_REGISTRY as PUBLIC_REGISTRY } from './package-registry.mjs';

const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[\da-z.-]+)?$/iu;

/** Publication identity is a source-directory privilege, never a manifest opt-out. */
export function checkWorkspaceIdentity(workspace, scope, label, errors) {
  if (workspace.category !== 'published')
    return checkPrivateWorkspaceIdentity(workspace, scope, label, errors);
  const { manifest } = workspace;
  if (
    manifest.private !== false ||
    manifest.type !== 'module' ||
    !/^@[a-z\d-]+\/[a-z\d-]+$/u.test(manifest.name ?? '') ||
    !EXACT_VERSION.test(manifest.version ?? '') ||
    !manifest.license ||
    manifest.publishConfig?.access !== 'public' ||
    manifest.publishConfig?.registry !== PUBLIC_REGISTRY
  )
    errors.push(
      label +
        ': published sources require a public scoped ESM identity, version, license and npm publishConfig.'
    );
}

/** Source policy checks declarations; built policy additionally checks actual installed ownership. */
export function checkPublishedConsumers(root, workspaces, errors, { checkInstalled }) {
  const published = new Map(
    workspaces
      .filter((entry) => entry.category === 'published')
      .map((entry) => [entry.manifest.name, entry])
  );
  if (!published.size) return;
  const configuration = path.join(root, 'pnpm-workspace.yaml');
  const settings = existsSync(configuration) ? parse(readFileSync(configuration, 'utf8')) : {};
  if (!settings.packages?.includes('packages/shared/published/*'))
    errors.push(
      'Published source workspaces must be included in pnpm packages/shared/published/*.'
    );
  if (settings.linkWorkspacePackages !== false || settings.preferWorkspacePackages !== false)
    errors.push(
      'Published consumers require linkWorkspacePackages: false and preferWorkspacePackages: false.'
    );
  const rootManifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const lockFile = path.join(root, 'pnpm-lock.yaml');
  const lock = checkInstalled && existsSync(lockFile) ? parse(readFileSync(lockFile, 'utf8')) : {};
  for (const workspace of [
    { directory: root, relative: '.', manifest: rootManifest },
    ...workspaces,
  ]) {
    for (const group of DEPENDENCY_GROUPS) {
      for (const [name, version] of Object.entries(workspace.manifest[group] ?? {})) {
        const source = published.get(name);
        if (!source) continue;
        const label = workspace.manifest.name + ': ' + name;
        if (!EXACT_VERSION.test(version)) {
          errors.push(label + ' must use an exact npm version, not a workspace/local reference.');
          continue;
        }
        if (!checkInstalled) continue;
        const resolution = lock.importers?.[workspace.relative]?.[group]?.[name];
        // Peer-only declarations are resolved by consumers, not their own importer.
        if (
          group !== 'peerDependencies' &&
          (resolution?.specifier !== version ||
            !(resolution?.version === version || resolution?.version?.startsWith(version + '(')) ||
            !lock.packages?.[name + '@' + version]?.resolution?.integrity)
        )
          errors.push(label + ' requires a locked registry resolution and integrity.');
        const installed = path.join(workspace.directory, 'node_modules', name);
        const manifestFile = path.join(installed, 'package.json');
        if (!existsSync(manifestFile)) {
          errors.push(label + ' is not installed; install the locked registry dependency.');
          continue;
        }
        const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
        if (
          realpathSync(installed) === realpathSync(source.directory) ||
          manifest.name !== name ||
          manifest.version !== version
        )
          errors.push(
            label +
              ' must resolve to the declared registry version, not published workspace source.'
          );
      }
    }
  }
}
