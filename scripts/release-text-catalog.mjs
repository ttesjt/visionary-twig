import path from 'node:path';
import { parseArgs } from 'node:util';
import { buildTextCatalogRelease } from './releases/text-catalog/build.mjs';

const root = path.resolve(import.meta.dirname, '..');
try {
  const { values } = parseArgs({
    options: { output: { type: 'string' }, help: { type: 'boolean' } },
  });
  if (values.help) console.log('pnpm release:text-catalog --output <new-directory>');
  else {
    if (!values.output) throw new Error('Provide --output <new-directory>.');
    const destination = path.resolve(values.output);
    await buildTextCatalogRelease(root, destination);
    console.log('Release package ready at ' + destination);
    console.log('Pack and verify this directory before publishing its tarball.');
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
