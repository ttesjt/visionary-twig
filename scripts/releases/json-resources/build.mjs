import { buildRelease } from '../lib/build.mjs';

export const JSON_PACKAGE_DIRECTORY = 'packages/shared/json-resources';

export function buildJsonResourcesRelease(root, destination) {
  return buildRelease(root, destination, {
    directory: JSON_PACKAGE_DIRECTORY,
    readme: 'scripts/releases/json-resources/README.md',
  });
}
