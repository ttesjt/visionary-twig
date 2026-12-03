import path from 'node:path';
import { parseArgs } from 'node:util';
import { buildJsonResourcesRelease } from './releases/json-resources/build.mjs';

const root = path.resolve(import.meta.dirname, '..');
try {
  const { values } = parseArgs({
    options: { output: { type: 'string' }, help: { type: 'boolean' } },
  });
  if (values.help) console.log('pnpm release:json-resources --output <new-directory>');
  else {
    if (!values.output) throw new Error('Provide --output <new-directory>.');
    await buildJsonResourcesRelease(root, path.resolve(values.output));
    console.log('JSON Resources release package ready at ' + path.resolve(values.output));
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
