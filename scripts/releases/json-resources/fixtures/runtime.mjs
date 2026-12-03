import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { assertSafeData, mergePreparedData, freezePreparedData } from '@ttesjt/json-resources';
import { JsonResource, validateJsonArtifact } from '@ttesjt/json-resources/resource';
import { jsonResourcesDefinition } from '@ttesjt/json-resources/resource/node';
import { prepareData, checkPrepared } from '@ttesjt/json-resources/node';

assert.deepEqual(
  mergePreparedData(
    { nested: { enabled: true }, items: [1, 2] },
    {
      nested: { label: 'Sample' },
      items: [3],
    }
  ),
  { nested: { enabled: true, label: 'Sample' }, items: [3] }
);
assert.throws(() => assertSafeData(JSON.parse('{"__proto__":{}}')), /Forbidden/u);
assert.throws(() => assertSafeData({ value: Infinity }), /finite/u);
const cycle = {};
cycle.value = cycle;
assert.throws(() => assertSafeData(cycle), /cycles/u);
const frozen = Object.freeze({ child: { items: ['One'] } });
freezePreparedData(frozen);
assert.equal(Object.isFrozen(frozen.child.items), true);

const schemas = {
  app: z.object({ enabled: z.boolean() }),
  page: z.object({ items: z.array(z.string()) }).readonly(),
};
const input = { items: ['One'] };
const base = new JsonResource(schemas, [
  { namespace: 'app', version: '1', value: { enabled: true } },
]).createView();
const local = new JsonResource(schemas, [{ namespace: 'page', version: '2', value: input }]);
const view = local.createView(base);
input.items.push('Changed');
assert.deepEqual(view.get('page').items, ['One']);
assert.equal(Object.isFrozen(view.get('page').items), true);
assert.equal(view.get('app').enabled, true);
assert.throws(() => local.createView(view), /collision/u);
assert.throws(() => base.get('page'), /not prepared/u);
assert.throws(() =>
  validateJsonArtifact(
    z.string().transform((value) => value + '!'),
    'raw'
  )
);

const app = path.resolve('converted');
await mkdir(app);
await writeFile(path.join(app, 'count.json'), '"6"');
const definition = jsonResourcesDefinition({
  version: 1,
  kind: 'content',
  resources: {
    count: {
      schema: z.number(),
      sourceSchema: z.string().transform(Number),
      schemaVersion: '1',
      defaults: 'count.json',
      custom: '.local/count.json',
    },
  },
});
await prepareData(app, definition);
const value = JSON.parse(await readFile(path.join(app, '.generated/content/count.json'), 'utf8'));
assert.equal(value, 6);
assert.equal(
  new JsonResource({ count: z.number() }, [{ namespace: 'count', version: '1', value }])
    .createView()
    .get('count'),
  6
);
assert.equal(await checkPrepared(app, definition), 'auto');
assert.match(
  await readFile(path.join(app, '.generated/content/server-imports.ts'), 'utf8'),
  /import\("\.\/count\.json"\)/u
);
console.log(
  'Verified safe JSON, merge/freeze, scoped readers, artifact validation and one-time source conversion.'
);
