import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  createReleaseProject,
  checkBrowserGraph,
  checkDeclarations,
  runVerification,
} from './releases/lib/verification.mjs';
import { JSON_PACKAGE_DIRECTORY } from './releases/json-resources/build.mjs';

const root = path.resolve(import.meta.dirname, '..');
const COMPATIBLE_TEXT_VERSION = '0.1.0';
try {
  const { values } = parseArgs({
    options: { package: { type: 'string' }, output: { type: 'string' } },
  });
  if (!values.package || !values.output)
    throw new Error('Provide --package <tarball-or-version> --output <new-directory>.');
  const { destination, installed, manifest } = await createReleaseProject(root, {
    directory: JSON_PACKAGE_DIRECTORY,
    fixtures: 'scripts/releases/json-resources/fixtures',
    packageSpec: values.package,
    output: values.output,
    dependencies: ['typescript', '@types/node', 'zod'],
    extraDependencies: { '@ttesjt/text-catalog': COMPATIBLE_TEXT_VERSION },
  });
  if (
    manifest.license !== 'MIT' ||
    manifest.peerDependencies?.react ||
    Object.keys(manifest.dependencies).join() !== 'zod'
  )
    throw new Error('Unexpected JSON Resources dependency or license contract.');
  for (const entry of ['.', './resource'])
    await checkBrowserGraph(installed, manifest.exports[entry].import, new Set(['zod']));
  for (const file of ['runtime.mjs', 'transactions.mjs', 'text-compatibility.mjs'])
    runVerification(process.execPath, [file], destination);
  checkDeclarations(destination, 'node');
  console.log('Independent JSON Resources verification passed at ' + destination);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
