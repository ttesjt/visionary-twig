import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { prepareData, checkPrepared } from '@ttesjt/json-resources/node';
import { textResourcesDefinition } from '@ttesjt/text-catalog/resource/node';
import { TextResource } from '@ttesjt/text-catalog/resource';

const app = path.resolve('text-compatibility');
await mkdir(path.join(app, 'content/default/text/en'), { recursive: true });
await writeFile(
  path.join(app, 'content/default/text/en/main.json'),
  JSON.stringify({ title: 'Compatible' })
);
const definition = textResourcesDefinition({
  version: 1,
  contentVersion: 'v1',
  locales: ['en'],
  namespaces: ['main'],
});
await prepareData(app, definition);
assert.equal(await checkPrepared(app, definition), 'auto');
const contract = JSON.parse(
  await readFile(path.join(app, '.generated/text/contracts.json'), 'utf8')
);
const dictionary = JSON.parse(
  await readFile(path.join(app, '.generated/text/en/main.json'), 'utf8')
);
const text = new TextResource(contract.namespaces, [
  { locale: 'en', dictionaries: [{ namespace: 'main', dictionary, version: 'v1' }] },
]).createView('en');
assert.equal(text.getText('main', 'title'), 'Compatible');
console.log(
  'Verified the standalone engine with the already published Text Catalog 0.1.0 definition.'
);
