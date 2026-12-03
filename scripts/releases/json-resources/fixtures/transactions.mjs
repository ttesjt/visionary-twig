import assert from 'node:assert/strict';
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  prepareData,
  checkPrepared,
  resolvePrepared,
  commitPrepared,
  resolvePreparedJson,
  capturePreparedState,
} from '@ttesjt/json-resources/node';

const app = path.resolve('transactions');
await mkdir(app);
const schema = z.strictObject({ title: z.string() });
const definition = {
  namespace: 'settings',
  filename: 'settings.json',
  contractVersion: 1,
  resolve: (read, source) =>
    resolvePreparedJson(read, source, {
      defaults: 'default.json',
      custom: '.local/override.json',
      parse: (input) => schema.parse(input),
    }),
};
const write = async (file, value) => {
  const full = path.join(app, file);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, JSON.stringify(value));
};
await write('default.json', { title: 'Default' });
await prepareData(app, definition);
assert.equal(await checkPrepared(app, definition), 'auto');
await write('.local/override.json', {});
await assert.rejects(checkPrepared(app, definition), /stale/u);
await prepareData(app, definition);
const output = path.join(app, '.generated/settings/settings.json');
const before = await readFile(output, 'utf8');
await write('.local/override.json', { title: 12 });
await assert.rejects(prepareData(app, definition));
assert.equal(await readFile(output, 'utf8'), before);
await prepareData(app, definition, 'default');
assert.equal(await checkPrepared(app, definition), 'default');
await rm(path.join(app, '.local/override.json'));
await assert.rejects(prepareData(app, definition, 'custom'));

const basis = await capturePreparedState(app, [definition]);
await write('default.json', { title: 'Winner' });
const first = await resolvePrepared(app, definition, 'default');
await write('default.json', { title: 'Loser' });
const second = await resolvePrepared(app, definition, 'default');
await commitPrepared(app, [first], basis);
await assert.rejects(commitPrepared(app, [second], basis), /changed/u);
assert.equal(JSON.parse(await readFile(output, 'utf8')).title, 'Winner');

const lock = path.join(app, '.generated/prepare.lock');
await mkdir(lock);
await assert.rejects(commitPrepared(app, [first]), /running/u);
await rm(lock, { recursive: true });
await assert.rejects(
  resolvePrepared(app, { ...definition, resolve: (read) => read('../outside.json') }),
  /escapes/u
);
await symlink(path.join(app, 'default.json'), path.join(app, 'link.json'));
await assert.rejects(
  resolvePrepared(app, { ...definition, resolve: (read) => read('link.json') }),
  /symlink/u
);

const secondDefinition = { ...definition, namespace: 'second' };
const oldFirst = await readFile(output, 'utf8');
const secondArtifact = await resolvePrepared(app, secondDefinition, 'default');
await commitPrepared(app, [first, secondArtifact]);
assert.equal(await readFile(output, 'utf8'), oldFirst);
await writeFile(path.join(app, 'note.md'), 'Plain text');
const markdown = {
  namespace: 'note',
  filename: 'note.json',
  contractVersion: 1,
  resolve: async (read) => ({ body: await read('note.md', { format: 'text' }) }),
};
await prepareData(app, markdown);
assert.equal(
  JSON.parse(await readFile(path.join(app, '.generated/note/note.json'), 'utf8')).body,
  'Plain text'
);
console.log(
  'Verified optional inputs, failure preservation, source modes, stale writers, locks, paths and text inputs.'
);
