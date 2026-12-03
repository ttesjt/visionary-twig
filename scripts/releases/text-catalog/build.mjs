import { buildRelease } from '../lib/build.mjs';
import { TEXT_PACKAGE_DIRECTORY, EMBEDDED_PACKAGE_DIRECTORY } from './manifest.mjs';

export function buildTextCatalogRelease(root, destination) {
  return buildRelease(root, destination, {
    directory: TEXT_PACKAGE_DIRECTORY,
    embeddedDirectories: [EMBEDDED_PACKAGE_DIRECTORY],
    readme: 'scripts/releases/text-catalog/README.md',
  });
}
