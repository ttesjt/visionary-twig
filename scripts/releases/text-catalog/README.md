# @ttesjt/text-catalog

Flat, typed text dictionaries organized by namespace and locale. Use the same
validated readers on a server, in React or with another UI system.

## Install

```sh
npm install @ttesjt/text-catalog @ttesjt/json-resources react
```

The package is ESM and follows the Node and React version requirements in its
package manifest. TypeScript React consumers also need the corresponding React
type declarations. Zod is a regular dependency.

## Synchronous readers

```ts
import { deriveTextContract, TextResource } from '@ttesjt/text-catalog/resource';

const defaults = {
  title: 'Welcome',
  greeting: 'Hello, {name}',
};
const contracts = { main: deriveTextContract(defaults) };
const resource = new TextResource(contracts, [
  {
    locale: 'en',
    dictionaries: [{ namespace: 'main', dictionary: defaults, version: 'v1' }],
  },
]);
const text = resource.createView('en', { required: { main: 'v1' } });
text.getText('main', 'title');
text.getText('main', 'greeting', { name: 'Reader' });
```

Every dictionary is a flat object whose values are strings. Defaults define
allowed keys and `{identifier}` variables. Generated contracts preserve concrete
key and variable types. A contract derived at runtime still validates dictionary
contents, but its TypeScript type cannot infer keys from an unknown input.

`getText(namespace, key, values?, { locale }?)` returns a string immediately.
Without values it returns the raw template. With values it resolves placeholders.
Invalid or missing interpolation values raise `TextInterpolationError`, which
includes namespace, key and locale without exposing supplied values. Missing text
returns `namespace.key` and calls an optional `onMissing` diagnostic callback.

For optional fields with dynamic IDs, use
`tryGetText(namespace, key, values?, { locale }?)`, returning `string | undefined`:

```ts
const body = text.tryGetText('personal-artwork', `${id}.body`) ?? item.note;
```

Namespace/key arguments can be dynamic strings. Missing keys, namespaces or
prepared languages return `undefined` silently, without a placeholder or
`onMissing`. Empty strings remain valid hits. Interpolation on a hit follows
`getText` and still rejects invalid values. Preparation validation and required
resource guards remain strict. Composed/React readers also expose this method;
custom `TextReadView` implementations must implement it.

Both methods accept `fallback` alongside `locale` in the fourth argument:

```ts
const title = text.getText('personal-artwork', `${id}.title`, undefined, {
  fallback: item.title,
});
const body = text.tryGetText('personal-artwork', `${id}.body`, undefined, {
  fallback: item.note,
});
```

Only a miss uses the fallback. Existing values, including `''`, take priority;
fallback text is returned literally without interpolation. Empty fallbacks are
valid, and `undefined` retains each method's default. Missing `getText` reads
still call `onMissing`, while `tryGetText` stays silent. Interpolation errors on
hits still throw, and non-string fallbacks reject when used.

Construct the resource after required dictionaries are ready. The container owns
validated immutable data and performs no downloads. Duplicate or unknown
namespaces, invalid dictionaries and exhausted locale capacity reject. Each
container supports 32 locales by default, configurable through `maxLocales`.

`createView(locale, { required, parent })` creates an immutable reader. It can
inherit another reader of the same language with disjoint namespaces. Namespace
collisions reject. New dictionaries or a new language selection use a new resource
or view. Existing readers retain their original values.

## React

```tsx
import { createTextResourceContext } from '@ttesjt/text-catalog/resource/react';

const { TextProvider, useText } = createTextResourceContext<typeof contracts>();

function Heading() {
  return <h1>{useText().getText('main', 'title')}</h1>;
}

// The owner supplies a ready reader before rendering its consumers.
<TextProvider value={text}>
  <Heading />
</TextProvider>;
```

This optional client entry provides Context only. Applications own loading,
readiness, language-switch coordination and SSR snapshot delivery. Server code
can construct a `TextResource` directly. Pure and Node entries do not import React.

## Preparation definitions

```ts
import { textResourcesDefinition } from '@ttesjt/text-catalog/resource/node';
import { prepareData, checkPrepared } from '@ttesjt/json-resources/node';

const definition = textResourcesDefinition({
  version: 1,
  contentVersion: 'v1',
  referenceLocale: 'en',
  missingKeys: 'inherit-reference',
  locales: ['en', 'zh'],
  namespaces: ['main'],
});
await prepareData(process.cwd(), definition, 'auto');
await checkPrepared(process.cwd(), definition);
```

The returned definition accepts an asynchronous input reader through
`definition.resolve(read, source)`. The reader receives a relative path and
optional `{ optional: true }`. It returns parsed JSON, returns `undefined` only
for an absent optional file, and propagates other errors. This makes the definition
usable with a host's preparation engine or an independently supplied input reader.

Tracked inputs default to `content/default/text/<locale>/<namespace>.json`.
Optional overrides use `.local/content/text/<locale>/<namespace>.json`.
`defaultDirectories` can select another bounded relative default directory per
namespace. Keep a tracked JSON file for each declared locale/namespace. An empty
object can inherit its keys from the reference locale.

Source modes are `default`, `auto` and `custom`. Default ignores local overrides,
auto merges each available override, and custom requires every override file.
All tracked inputs validate before merging. Reference-locale defaults define
the allowed keys and variables. Unknown keys and invalid placeholders reject.
With `inherit-reference`, absent translated keys inherit the effective reference
dictionary after source selection. With `error`, missing translated keys reject.

The resolved value contains complete dictionaries and generated contracts.
`additionalFiles(value)` projects `contracts.json`, `<locale>/<namespace>.json`
and `resources.json`. `additionalModules(value)` emits `server-imports.ts` with
literal lazy JSON imports. A compatible preparation engine owns filesystem
transactions, the canonical `catalog.json`, freshness metadata and output paths.
This package exports the definition rather than a filesystem CLI or that engine.

## Other public entries

- The root entry exports `textLocaleSchema`, `formatText`, `textTemplateSchema`,
  `textOptionLabelsSchema` and `textOptionLabel`.
- `/resource` also exports contract and resource-manifest validators,
  `composeTextViews` and the related TypeScript contracts.
- `/resource/content` exports the explicit `{ $text: { namespace, key } }`
  reference schema, nested-reference validation and `createContentReader(raw)`.
  Its `getResolved(namespace, { text })` resolves those references through a
  supplied reader while preserving the raw Content snapshot.

The package declares `@ttesjt/json-resources` as a regular dependency. Its public
Node preparation engine can execute the text definition, including transactions,
rollback and freshness checks. Both packages can be installed independently of a
template checkout.

## License

MIT. See LICENSE in the package.
