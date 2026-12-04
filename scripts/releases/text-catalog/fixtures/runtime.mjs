import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { formatText } from '@ttesjt/text-catalog';
import {
  deriveTextContract,
  TextResource,
  TextInterpolationError,
  textContractSchema,
} from '@ttesjt/text-catalog/resource';
import { textResourcesDefinition } from '@ttesjt/text-catalog/resource/node';
import { createContentReader } from '@ttesjt/text-catalog/resource/content';

const defaults = { title: 'Welcome', greeting: 'Hello {name}' };
const registry = {
  main: deriveTextContract(defaults),
  demo: deriveTextContract({ detail: 'Details' }),
};
const diagnostics = [];
const container = new TextResource(
  registry,
  [{ locale: 'en', dictionaries: [{ namespace: 'main', dictionary: defaults, version: 'v1' }] }],
  { onMissing: (...args) => diagnostics.push(args) }
);
const text = container.createView('en', { required: { main: 'v1' } });
assert.equal(text.getText('main', 'greeting'), 'Hello {name}');
assert.equal(text.getText('main', 'greeting', { name: 'Reader' }), 'Hello Reader');
assert.throws(() => text.getText('main', 'greeting', {}), TextInterpolationError);
assert.equal(text.getText('main', 'absent'), 'main.absent');
assert.deepEqual(diagnostics, [['main', 'absent', 'en']]);
assert.equal(text.tryGetText('main', 'greeting'), 'Hello {name}');
assert.equal(text.tryGetText('main', 'greeting', { name: 0 }), 'Hello 0');
assert.equal(text.tryGetText('main', 'absent') ?? 'Note', 'Note');
assert.equal(text.tryGetText('unknown', 'absent'), undefined);
assert.equal(text.tryGetText('main', 'title', undefined, { locale: 'zh' }), undefined);
assert.deepEqual(diagnostics, [['main', 'absent', 'en']]);
assert.throws(() => text.tryGetText('main', 'greeting', {}), TextInterpolationError);
assert.equal(
  text.getText('main', 'missing.title', undefined, { fallback: 'Stored title' }),
  'Stored title'
);
assert.equal(
  text.tryGetText('main', 'missing.body', undefined, { fallback: 'Stored note' }),
  'Stored note'
);
assert.equal(text.tryGetText('main', 'missing.body', undefined, { fallback: '' }), '');
assert.equal(
  text.tryGetText('main', 'missing.body', { name: 'Reader' }, { fallback: '{name}' }),
  '{name}'
);
assert.deepEqual(diagnostics, [
  ['main', 'absent', 'en'],
  ['main', 'missing.title', 'en'],
]);
assert.throws(
  () => text.tryGetText('main', 'greeting', {}, { fallback: 'Stored' }),
  TextInterpolationError
);
const page = new TextResource(registry, [
  {
    locale: 'en',
    dictionaries: [{ namespace: 'demo', dictionary: { detail: 'Details' }, version: 'v1' }],
  },
]).createView('en', { parent: text });
assert.equal(page.getText('main', 'title'), 'Welcome');
assert.equal(page.getText('demo', 'detail'), 'Details');
assert.equal(page.tryGetText('main', 'title'), 'Welcome');
assert.equal(page.tryGetText('demo', 'detail'), 'Details');
assert.equal(page.tryGetText('demo', 'optional'), undefined);
assert.equal(
  page.getText('main', 'title', undefined, { locale: 'zh', fallback: 'Inherited title' }),
  'Inherited title'
);
assert.equal(
  page.tryGetText('demo', 'optional', undefined, { fallback: 'Local note' }),
  'Local note'
);
assert.throws(() => container.createView('en', { parent: text }), /inherited text namespace/u);
assert.equal(Object.isFrozen(page), true);
assert.equal(formatText('File {name}', { name: 'sample' }), 'File sample');

const raw = { title: { $text: { namespace: 'main', key: 'title' } } };
const content = createContentReader({ namespaces: ['base'], has: () => true, get: () => raw });
assert.deepEqual(content.getResolved('base', { text }), { title: 'Welcome' });
assert.deepEqual(content.get('base'), raw);

const configuration = {
  version: 1,
  contentVersion: 'v1',
  locales: ['en', 'zh'],
  namespaces: ['main'],
};
const definition = textResourcesDefinition(configuration);
async function write(relative, value) {
  await mkdir(path.dirname(relative), { recursive: true });
  await writeFile(relative, JSON.stringify(value));
}
const read = async (relative, options) => {
  try {
    return JSON.parse(await readFile(relative, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' && options?.optional) return undefined;
    throw error;
  }
};
await write('content/default/text/en/main.json', defaults);
await write('content/default/text/zh/main.json', { title: '欢迎' });
await write('.local/content/text/en/main.json', { greeting: 'Welcome {name}' });
await write('.local/content/text/zh/main.json', { title: '你好' });
const resolved = await definition.resolve(read, 'auto');
assert.deepEqual(resolved.locales.zh.main, { title: '你好', greeting: 'Welcome {name}' });
const projected = definition.additionalFiles(resolved);
textContractSchema.parse(projected['contracts.json']);
assert.deepEqual(projected['en/main.json'], { title: 'Welcome', greeting: 'Welcome {name}' });
assert.match(
  definition.additionalModules(resolved)['server-imports.ts'],
  /import\("\.\/zh\/main\.json"\)/u
);
const baseline = await definition.resolve(read, 'default');
assert.deepEqual(baseline.locales.zh.main, { title: '欢迎', greeting: 'Hello {name}' });
await write('.local/content/text/zh/main.json', { greeting: '{fileName}' });
await assert.rejects(definition.resolve(read, 'auto'), /Unknown text variable/u);
await write('.local/content/text/zh/main.json', {});
const custom = await definition.resolve(read, 'custom');
assert.equal(custom.locales.zh.main.greeting, 'Welcome {name}');
console.log(
  'Verified runtime, interpolation, inheritance, Content and all preparation source modes.'
);
