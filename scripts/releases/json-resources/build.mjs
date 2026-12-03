import { buildRelease } from '../lib/build.mjs';
import { JSON_PACKAGE_DIRECTORY } from '../lib/identities.mjs';

export function buildJsonResourcesRelease(root, destination) {
  return buildRelease(root, destination, {
    directory: JSON_PACKAGE_DIRECTORY,
    readme: 'scripts/releases/json-resources/README.md',
  });
}
