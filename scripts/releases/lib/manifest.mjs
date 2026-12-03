import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
export { PUBLIC_NPM_REGISTRY as PUBLIC_REGISTRY } from '../../lib/package-registry.mjs';
import { PUBLIC_NPM_REGISTRY as PUBLIC_REGISTRY } from '../../lib/package-registry.mjs';

export function readReleaseConfiguration(
  root,
  directory,
  embeddedDirectories = [],
  dependencyMappings = {}
) {
  const read = (file) => JSON.parse(readFileSync(path.join(root, file), 'utf8'));
  const source = read(directory + '/package.json');
  const embedded = embeddedDirectories.map((entry) => read(entry + '/package.json'));
  const release = read(directory + '/release.json');
  const workspace = parse(readFileSync(path.join(root, 'pnpm-workspace.yaml'), 'utf8'));
  if (
    !/^@ttesjt\/[a-z][a-z0-9-]*$/u.test(release.name) ||
    !/^\d+\.\d+\.\d+$/u.test(release.version)
  )
    throw new Error('Invalid public release identity.');
  if (source.name !== release.name || source.version !== release.version)
    throw new Error('Source and release identities must match: ' + directory);
  const resolveVersions = (dependencies = {}) =>
    Object.fromEntries(
      Object.entries(dependencies).map(([name, version]) => {
        const mapped = dependencyMappings[name];
        const resolved =
          mapped?.version ?? (version === 'catalog:' ? workspace.catalog?.[name] : version);
        if (typeof resolved !== 'string' || /^(?:workspace|catalog|link|file):/u.test(resolved))
          throw new Error('Release requires a public dependency version: ' + name);
        return [mapped?.name ?? name, resolved];
      })
    );
  const dependencies = Object.assign(
    {},
    ...embedded.map((entry) => entry.dependencies),
    source.dependencies
  );
  for (const entry of embedded) delete dependencies[entry.name];
  const peers = resolveVersions(source.peerDependencies);
  const manifest = {
    ...release,
    description: source.description,
    license: source.license ?? read('package.json').license,
    type: source.type,
    exports: source.exports,
    files: source.files,
    sideEffects: source.sideEffects,
    engines: source.engines,
    dependencies: resolveVersions(dependencies),
    ...(Object.keys(peers).length ? { peerDependencies: peers } : {}),
    publishConfig: { access: 'public', registry: PUBLIC_REGISTRY },
  };
  return { source, embedded, manifest };
}
