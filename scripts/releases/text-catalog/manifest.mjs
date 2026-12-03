import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';

export const TEXT_PACKAGE_DIRECTORY = 'packages/shared/text-catalog';
export const EMBEDDED_PACKAGE_DIRECTORY = 'packages/shared/json-resources';
export const PUBLIC_REGISTRY = 'https://registry.npmjs.org/';

export function readReleaseConfiguration(root) {
  const read = (file) => JSON.parse(readFileSync(path.join(root, file), 'utf8'));
  const source = read(TEXT_PACKAGE_DIRECTORY + '/package.json');
  const embedded = read(EMBEDDED_PACKAGE_DIRECTORY + '/package.json');
  const release = read(TEXT_PACKAGE_DIRECTORY + '/release.json');
  const workspace = parse(readFileSync(path.join(root, 'pnpm-workspace.yaml'), 'utf8'));
  if (release.name !== '@ttesjt/text-catalog' || !/^\d+\.\d+\.\d+$/u.test(release.version))
    throw new Error('Invalid Text Catalog release identity.');
  const resolveVersions = (dependencies) =>
    Object.fromEntries(
      Object.entries(dependencies).map(([name, version]) => {
        const resolved = version === 'catalog:' ? workspace.catalog?.[name] : version;
        if (typeof resolved !== 'string' || /^(?:workspace|catalog|link|file):/u.test(resolved))
          throw new Error('Release requires a public dependency version: ' + name);
        return [name, resolved];
      })
    );
  const dependencies = { ...embedded.dependencies, ...source.dependencies };
  delete dependencies[embedded.name];
  const manifest = {
    ...release,
    description: source.description,
    license: read('package.json').license,
    type: source.type,
    exports: source.exports,
    files: source.files,
    sideEffects: source.sideEffects,
    engines: source.engines,
    dependencies: resolveVersions(dependencies),
    peerDependencies: resolveVersions(source.peerDependencies),
    publishConfig: { access: 'public', registry: PUBLIC_REGISTRY },
  };
  return { source, embedded, manifest };
}
