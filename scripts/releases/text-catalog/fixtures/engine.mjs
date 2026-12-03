import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { textResourcesDefinition } from '@ttesjt/text-catalog/resource/node';

// A separate host integration check deliberately supplies the existing filesystem engine.
const { prepareData, checkPrepared } = await import(pathToFileURL(process.argv[2]).href);
const app = path.resolve('engine-app');
const write = async (file, value) => {
  const target = path.join(app, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, JSON.stringify(value));
};
const definition = textResourcesDefinition({
  version: 1,
  contentVersion: 'v1',
  locales: ['en'],
  namespaces: ['main'],
});
await write('content/default/text/en/main.json', { title: 'Default' });
await prepareData(app, definition, 'default');
assert.equal(await checkPrepared(app, definition), 'default');
const before = await readFile(path.join(app, '.generated/text/en/main.json'), 'utf8');
await write('.local/content/text/en/main.json', { title: 12 });
await assert.rejects(prepareData(app, definition, 'auto'));
assert.equal(await readFile(path.join(app, '.generated/text/en/main.json'), 'utf8'), before);
await write('.local/content/text/en/main.json', { title: 'Custom' });
await prepareData(app, definition, 'custom');
assert.equal(await checkPrepared(app, definition), 'custom');
await write('.local/content/text/en/main.json', { title: 'Changed' });
await assert.rejects(checkPrepared(app, definition), /stale/u);
console.log(
  'Verified registry/tarball definitions with host transactions, preserved outputs and freshness.'
);
