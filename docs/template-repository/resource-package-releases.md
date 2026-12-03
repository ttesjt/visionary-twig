# Publishing resource packages

This guide serves source maintainers publishing the standalone JSON and Text
resource packages. Published sources live under `packages/shared/published/` with their public npm
identities. Each `release.json` declares the artifact name and version; keep it
aligned with its source manifest. These sources participate in validation but
never ship in clones. Repository and generated consumers install fixed npm
versions, including when same-name sources exist in this workspace.

| Package                  | Source                                     | Build command            | Verification command            |
| ------------------------ | ------------------------------------------ | ------------------------ | ------------------------------- |
| `@ttesjt/json-resources` | `packages/shared/published/json-resources` | `release:json-resources` | `verify:release:json-resources` |
| `@ttesjt/text-catalog`   | `packages/shared/published/text-catalog`   | `release:text-catalog`   | `verify:release:text-catalog`   |

## Build and inspect

From the source repository root after installing the pinned toolchain:

```sh
pnpm release:json-resources --output .cache/releases/json-resources
npm pack ./.cache/releases/json-resources --pack-destination .cache/releases
```

Output directories must be new. The shared emitter compiles the existing source,
copies reachable JavaScript/declarations and resolves public dependency versions.
It omits maps pointing outside the package and preserves pure/Node/client entry
separation. Each artifact includes a self-contained README and MIT LICENSE.

Inspect the archive before publication. Its exports and declarations must resolve
inside the package or through declared public dependencies. Private workspace
protocols, tests, local content and absolute checkout paths cannot be required.
Use `npm pack --dry-run --json` to inspect its inventory.

JSON Resources uses the repository's MIT-licensed source and the external,
MIT-licensed Zod dependency. Compiler and release-tool dependencies stay outside
the artifact. Recheck actual dependency licenses and redistributed content when
changing the release graph.

## Verify an independent installation

```sh
pnpm verify:release:json-resources \
  --package .cache/releases/ttesjt-json-resources-0.1.0.tgz \
  --output /tmp/json-resources-tarball-check
```

Choose the version from the owning `release.json`. The verifier creates a new
project with its own npm cache, installs public dependencies, checks pure entry
graphs and compiles TypeScript contracts. JSON checks cover safety, resource
readers, source conversion, file preparation, freshness, stale writers, locks and
paths. They also combine the engine with Text Catalog `0.1.0`. The source suite
adds interruption/rollback and the remaining policy regressions.

Text verification covers its runtime, React Context, Content references and
preparation definitions using the public JSON Resources engine. Text Catalog
declares an exact public JSON Resources version, without embedding that dependency. Source and published consumers use the same
public runtime/type imports.
Follow the same flow with the Text commands and archive.
Both verification flows use the selected output directory and project-scoped
registry configuration, preserving the developer's global scope routing.

Run `pnpm validate` and relevant independent clone/build checks before releasing.
The shared emitter and manifests have rejection and valid-use regression tests
under `scripts/test`.

## Publish and verify the registry version

Publication creates a durable public npm version. Confirm the account and version,
then publish the same archive that passed verification:

```sh
npm whoami --registry=https://registry.npmjs.org/
npm publish .cache/releases/ttesjt-json-resources-0.1.0.tgz \
  --access public \
  --registry=https://registry.npmjs.org/ \
  --@ttesjt:registry=https://registry.npmjs.org/
pnpm verify:release:json-resources \
  --package @ttesjt/json-resources@0.1.0 \
  --output /tmp/json-resources-registry-check
```

The scope override is local to the command and supports machines that route other
`@ttesjt` packages to another registry. Credentials stay in npm's local
authentication mechanism. After npm finishes processing the version, verify a
fresh registry installation and match `dist.integrity` against the tested archive.
An existing name/version cannot be replaced. Consumer-visible fixes require a new
version. Source-directory relocation alone does not require republication.

Installed APIs are documented in the standalone
[JSON Resources README](../../scripts/releases/json-resources/README.md) and
[Text Catalog README](../../scripts/releases/text-catalog/README.md). Framework
composition remains in the [resource lifecycle](../common/resource-initialization.md).
