import { readReleaseConfiguration as readConfiguration } from '../lib/manifest.mjs';
import { TEXT_PACKAGE_DIRECTORY, JSON_PACKAGE_DIRECTORY } from '../lib/identities.mjs';

export function readReleaseConfiguration(root) {
  const json = readConfiguration(root, JSON_PACKAGE_DIRECTORY);
  const dependencyMappings = {
    [json.source.name]: { name: json.manifest.name, version: json.manifest.version },
  };
  return {
    ...readConfiguration(root, TEXT_PACKAGE_DIRECTORY, [], dependencyMappings),
    dependencyMappings,
    json,
  };
}
