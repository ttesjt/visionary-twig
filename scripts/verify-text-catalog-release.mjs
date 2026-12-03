import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  createReleaseProject,
  checkBrowserGraph,
  checkDeclarations,
  runVerification,
} from './releases/lib/verification.mjs';
import { TEXT_PACKAGE_DIRECTORY } from './releases/lib/identities.mjs';
import { readReleaseConfiguration } from './releases/text-catalog/manifest.mjs';

const root = path.resolve(import.meta.dirname, '..');
try {
  const { values } = parseArgs({
    options: { package: { type: 'string' }, output: { type: 'string' } },
  });
  if (!values.package || !values.output)
    throw new Error('Provide --package <tarball-or-registry-version> --output <new-directory>.');
  const { json } = readReleaseConfiguration(root);
  const { destination, installed, manifest } = await createReleaseProject(root, {
    directory: TEXT_PACKAGE_DIRECTORY,
    fixtures: 'scripts/releases/text-catalog/fixtures',
    packageSpec: values.package,
    output: values.output,
    extraDependencies: { [json.manifest.name]: json.manifest.version },
    dependencies: [
      'react',
      'react-dom',
      'typescript',
      '@types/node',
      '@types/react',
      '@types/react-dom',
      'zod',
    ],
  });
  for (const entry of ['.', './resource', './resource/react', './resource/content'])
    await checkBrowserGraph(
      installed,
      manifest.exports[entry].import,
      new Set([
        'zod',
        'react',
        'react/jsx-runtime',
        json.manifest.name,
        json.manifest.name + '/resource',
      ])
    );
  if (manifest.dependencies[json.manifest.name] !== json.manifest.version)
    throw new Error('Text Catalog did not declare the public JSON Resources dependency.');
  const jsonDirectory = path.join(destination, 'node_modules', json.manifest.name);
  const jsonManifest = JSON.parse(await readFile(path.join(jsonDirectory, 'package.json'), 'utf8'));
  for (const entry of ['.', './resource'])
    await checkBrowserGraph(jsonDirectory, jsonManifest.exports[entry].import, new Set(['zod']));
  const client = await readFile(
    path.join(installed, manifest.exports['./resource/react'].import),
    'utf8'
  );
  if (!/^['"]use client['"]/u.test(client))
    throw new Error('Published React entry lost use client.');
  for (const file of ['runtime.mjs', 'react.mjs'])
    runVerification(process.execPath, [file], destination);
  checkDeclarations(destination, 'node,react');
  runVerification(process.execPath, ['engine.mjs'], destination);
  console.log('Independent Text Catalog verification passed at ' + destination);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
