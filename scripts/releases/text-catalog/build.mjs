import { buildRelease } from '../lib/build.mjs';
import { TEXT_PACKAGE_DIRECTORY, JSON_PACKAGE_DIRECTORY } from '../lib/identities.mjs';
import { readReleaseConfiguration } from './manifest.mjs';

export function buildTextCatalogRelease(root, destination) {
  return buildRelease(root, destination, {
    directory: TEXT_PACKAGE_DIRECTORY,
    dependencyDirectories: [JSON_PACKAGE_DIRECTORY],
    dependencyMappings: readReleaseConfiguration(root).dependencyMappings,
    readme: 'scripts/releases/text-catalog/README.md',
  });
}
