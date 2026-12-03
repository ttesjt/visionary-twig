# Published tool sources

This directory maintains the source of independently published npm tools. These
workspaces participate in repository checks, builds and tests, but are excluded
from every clone. Consumers install exact registry versions rather than linking
to the source workspace.

- `@ttesjt/text-catalog`: dictionaries, readers, interpolation and text preparation.
- `@ttesjt/json-resources`: safe JSON, resource readers and transactional preparation.

They retain the shared layer: no app, site, adapter or concrete provider dependencies,
including tests and development dependencies. Ordinary shared workspaces remain
private and use the root scope. See the
[release guide](../../../docs/template-repository/resource-package-releases.md)
for building and verifying npm artifacts.
