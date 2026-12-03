# Publishing Text Catalog

This source-maintainer guide covers the standalone `@ttesjt/text-catalog`
artifact. Its source workspace remains `packages/shared/text-catalog`, and current
framework consumers continue using that workspace. The published version and name
are declared in its `release.json`.

## Build and inspect

From the source repository root, after the pinned pnpm installation:

```sh
pnpm release:text-catalog --output .cache/releases/text-catalog
npm pack ./.cache/releases/text-catalog --pack-destination .cache/releases
```

The output directory must be new. Compilation uses the existing Text Catalog and
json-resources sources. The release emitter copies their reachable JavaScript and
declarations, relocates internal imports and omits source maps pointing back into
the monorepo. It keeps the same public entries, pure/Node/client separation and
React client directive. Dependencies and peers resolve from the source version
catalog into a self-contained release manifest. The package includes its README
and MIT license.

Inspect `npm pack --dry-run --json` and the resulting archive. Public modules and
declarations must resolve within the installed package or declared external
dependencies. Private workspace protocols, absolute source paths, tests and local
content must not be needed by the archive.

## Verify outside the repository

```sh
pnpm verify:release:text-catalog \
  --package .cache/releases/ttesjt-text-catalog-0.1.0.tgz \
  --output /tmp/text-catalog-tarball-check
```

Use the version in `release.json` for the tarball filename. This command creates a
new independent npm project, installs the archive and its public peers, then
checks runtime behavior, preparation definitions, Content references, React
Context, TypeScript declarations and browser entry dependencies. A final, separate
host test supplies the existing filesystem preparation engine to verify
transaction/freshness compatibility. The independent runtime checks use only the
installed package and its public dependencies.

The verifier accesses the public npm registry and keeps its project/cache at the
chosen output path. Its project-scoped registry settings avoid changing the
developer's global scope routing.

Run `pnpm validate` and the existing independent clone/build verification before
releasing a modified artifact. Module relocation regressions are covered by
`scripts/test/text-catalog-release.test.mjs`.

## Publish the verified archive

Publishing writes a durable public npm version. Confirm the logged-in account and
available version, then publish the same archive that passed verification:

```sh
npm whoami --registry=https://registry.npmjs.org/
npm view @ttesjt/text-catalog versions --json \
  --registry=https://registry.npmjs.org/ \
  --@ttesjt:registry=https://registry.npmjs.org/
npm publish .cache/releases/ttesjt-text-catalog-0.1.0.tgz \
  --access public \
  --registry=https://registry.npmjs.org/ \
  --@ttesjt:registry=https://registry.npmjs.org/
```

The explicit scope setting applies to this command only. It handles environments
that route other `@ttesjt` packages to a different registry. Keep credentials in
the local npm authentication mechanism. Do not include them in repository files.

After publication, use a fresh output path and verify the registry version:

```sh
pnpm verify:release:text-catalog \
  --package @ttesjt/text-catalog@0.1.0 \
  --output /tmp/text-catalog-registry-check
```

Compare the registry's `dist.integrity` with the verified archive. An existing
name/version cannot be replaced. Fixes for package users require a new version.
Moving the source directory alone does not require another publish.

The installed API and its preparation-engine boundary are documented in the
[package README](../../scripts/releases/text-catalog/README.md). Filesystem path
conventions and default/custom/auto behavior remain those of the existing
[Text contract](../common/text-catalog.md).
