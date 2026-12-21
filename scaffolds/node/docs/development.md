# Package development

Use the versions in `.node-version` and `package.json`. Run a frozen install in
the workspace root before development.

```sh
pnpm install --frozen-lockfile
pnpm validate
```

| Command                            | Scope and behavior                                                         |
| ---------------------------------- | -------------------------------------------------------------------------- |
| `pnpm build`                       | Check source and build packages in dependency order                        |
| `pnpm dev`                         | Build package outputs and start their development watches                  |
| `pnpm clean`                       | Remove package build and coverage output                                   |
| `pnpm check:workspace --source`    | Check package contracts and imports before build                           |
| `pnpm check:workspace`             | Also check that declared export targets exist                              |
| `pnpm lint`, `pnpm lint:fix`       | Check source or apply available lint fixes                                 |
| `pnpm format:check`, `pnpm format` | Check or apply formatting                                                  |
| `pnpm typecheck`                   | Build package inputs and check types                                       |
| `pnpm test`, `pnpm test:tooling`   | Test the packages and tooling, or just the tooling                         |
| `pnpm test:watch`                  | Watch package tests using existing dependency builds                       |
| `pnpm test:coverage`               | Build dependencies and run package coverage                                |
| `pnpm validate`                    | Run source policy, one build, export checks, format, lint, types and tests |

CI runs a frozen installation followed by `pnpm validate`. Builds and tests use
the workspace's local dependencies and source.

## Add a package

Run the same command at the repository root for each new Node library:

```sh
pnpm package:add date-tools
pnpm package:add format-tools --offline
```

The unscoped lowercase ID becomes `<root-scope>/date-tools` in
`packages/date-tools`. Node workspaces reject `--layer`; Twig and frontend
workspaces require `--layer shared|site|adapters`. Only `node-library` is supported.
The registered template is delivered under `.twig/package-scaffold` as inactive
source, so renamed/deleted/customized example packages are never used as templates.
No original Twig checkout or network access to Twig is required.

The command relocates configs, tests and README links, checks package policy,
reconciles the lockfile in isolation and installs frozen with lifecycle scripts
disabled. `--offline` requires a populated pnpm store. Existing source, metadata,
custom files, history and staged changes remain user-owned; nothing is staged or
committed. Duplicate names, existing paths, symlinks, escaping IDs and concurrent
root configuration changes fail safely. Failed source publication rolls back;
a failed install may require a frozen reinstall to refresh disposable links.
Replace the greeting example, declare actual dependencies, then run `pnpm clean`
and `pnpm validate`. Review and commit the new package and lockfile together.
Use `pnpm package:add --help` for the supported options.

To consume another local package, declare the dependency from the consumer:

```sh
pnpm --filter <consumer> add <package>@workspace:*
```

Import from the public package name. Use `pnpm build` to build the dependency
first, and `pnpm test` to check the consumer. The root automatically discovers
new packages under `packages/*`. See the [repository conventions](repository-conventions.md).
