import { readReleaseConfiguration as readConfiguration } from '../lib/manifest.mjs';

export { PUBLIC_REGISTRY } from '../lib/manifest.mjs';
export const TEXT_PACKAGE_DIRECTORY = 'packages/shared/text-catalog';
export const EMBEDDED_PACKAGE_DIRECTORY = 'packages/shared/json-resources';

export function readReleaseConfiguration(root) {
  return readConfiguration(root, TEXT_PACKAGE_DIRECTORY, [EMBEDDED_PACKAGE_DIRECTORY]);
}
