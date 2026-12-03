# @ttesjt/json-resources

Validated JSON resources with reproducible preparation, rollback-protected file
transactions and immutable namespace readers. The pure entries work on servers
and in browsers. Filesystem preparation uses explicit Node-only entries.

## Install

```sh
npm install @ttesjt/json-resources zod
```

The package is ESM, uses Zod 4 and follows the Node requirement in package.json.
It has no React, Next.js, database or provider SDK dependency. Applications supply
their schemas, source files and resource definitions.

## Prepare JSON files

Create `settings.json` with `{ "enabled": true }`, then run:

```ts
import { z } from 'zod';
import { prepareData, checkPrepared } from '@ttesjt/json-resources/node';
import { jsonResourcesDefinition } from '@ttesjt/json-resources/resource/node';

const root = process.cwd();
const definition = jsonResourcesDefinition({
  version: 1,
  kind: 'config',
  resources: {
    app: {
      schema: z.strictObject({ enabled: z.boolean() }),
      schemaVersion: '1',
      defaults: 'settings.json',
      custom: '.local/settings.json',
    },
  },
});
await prepareData(root, definition, 'auto');
await checkPrepared(root, definition);
```

Preparation writes `.generated/config/app.json`, a canonical `prepared.json`,
resource and freshness manifests, and a `server-imports.ts` module containing
literal lazy JSON imports. The JSON helper currently supports `config` and
`content` kinds. A custom `PreparedDefinition` can choose another bounded namespace.
The project root must be absolute, and output remains under `.generated`.

The caller declares both input paths. Source mode `auto` merges existing custom
files and uses defaults when optional files are absent. `default` ignores custom
files. `custom` requires custom files. Nested objects merge recursively, while
arrays and scalars replace. Defaults are validated before overrides. Invalid or
unreadable input fails and preserves previously committed output.

`schema` describes generated values. An optional `sourceSchema` converts raw
input during preparation. For example, `sourceSchema: z.string().transform(Number)`
with `schema: z.number()` converts a JSON string to a generated number. Runtime
artifact validation checks the number without repeating the conversion. Keep
parsers deterministic and increment `schemaVersion` when behavior changes.

## Read immutable resources

```ts
import { JsonResource } from '@ttesjt/json-resources/resource';

const resource = new JsonResource({ app: z.strictObject({ enabled: z.boolean() }) }, [
  { namespace: 'app', version: 'v1', value: { enabled: true } },
]);
const reader = resource.createView();
reader.get('app').enabled;
```

Values are validated, owned and deeply frozen. Namespace and output types are
inferred from schemas. Missing namespaces, duplicate inputs, invalid artifacts
and empty versions reject. `reader.has(namespace, version?)` checks availability.
`createView(parent?)` inherits disjoint parent namespaces. Collisions reject, and
existing readers retain their values. Loading and UI updates belong to the caller.

`validateJsonArtifact` rejects unsafe JSON and schemas that change an already
prepared value. Conversion belongs in `sourceSchema`. Pure utilities include
`assertSafeData`, `mergePreparedData` and `freezePreparedData`. Safety checks reject
cycles, non-finite numbers, non-JSON values and prototype-pollution keys. Explicit
freezing recursively freezes the object supplied by the caller.

## Custom preparation and transactions

`PreparedDefinition` supplies a namespace, canonical filename, contract version
and `resolve(read, source)`. The read callback validates bounded relative paths,
parses JSON and records file hashes. `{ optional: true }` records absent optional
files. `{ format: 'text' }` reads plain text while the resulting artifact stays JSON.
`additionalFiles` and `additionalModules` can project extra JSON/TypeScript outputs.

- `resolvePrepared` resolves and validates without output writes.
- `commitPrepared` commits resolved artifacts under one project lock, staging
  directories first and restoring prior directories if replacement fails.
- `prepareData` resolves and commits one definition.
- `checkPrepared` re-resolves using the recorded source and verifies versions,
  input hashes, output bytes and the complete generated inventory.
- `resolvePreparedJson` implements the explicit default/auto/custom merge policy.
- `preparedDataRevision` computes a deterministic content identity.
- `createServerImportMap` emits bounded relative JSON imports.

For cross-namespace validation, call `capturePreparedState` before resolving the
combination. Bind unchanged counterparts with `assertPreparedBasis`, then pass
the captured state to `commitPrepared`. State is checked under the commit lock,
so a stale writer rejects without replacing a newer result. Retry by resolving
and validating again against current state. This guards cooperating preparation
writers, while source files remain owned by the application.

Names, file inventory and paths are validated, including symlink and traversal
rejection. Errors preserve causes and useful operation identity. The package
does not select a different source after invalid input or a freshness failure.

## Public entries

| Entry            | Capability                                                                |
| ---------------- | ------------------------------------------------------------------------- |
| `.`              | Pure JSON safety, merging and freezing                                    |
| `/node`          | Filesystem preparation, transactions, source policy, revisions and checks |
| `/resource`      | Immutable JSON containers, readers, manifests and artifact validation     |
| `/resource/node` | Schema-based Config/Content preparation definitions                       |

## License

MIT. See the included LICENSE. Zod is delivered as a regular external dependency
with its own license.
