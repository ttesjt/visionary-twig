import path from 'node:path';
import { readTemplateCatalog } from './catalog.mjs';
import { copySource, writeJson } from './files.mjs';
import { readFileSync, writeFileSync } from 'node:fs';

export const PACKAGE_SCAFFOLD = '.twig/package-scaffold';

/** Deliver the registered source, never an example workspace or a second template. */
export async function deliverPackageScaffold(source, target) {
  const entry = (await readTemplateCatalog(source)).find(({ id }) => id === 'node-library');
  if (!entry || entry.kind !== 'node-library') throw new Error('Missing Node library scaffold.');
  const root = path.join(target, PACKAGE_SCAFFOLD);
  const directory = path.join(root, 'packages/templates/node-library');
  copySource(entry.source, directory);
  writeJson(path.join(root, 'packages/templates/catalog.json'), {
    version: 1,
    templates: [
      {
        id: entry.id,
        kind: entry.kind,
        destination: entry.destination,
        origin: entry.origin,
      },
    ],
  });
  const file = path.join(directory, 'README.md');
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replaceAll(
      '../../../docs/template-repository/',
      path.relative(directory, path.join(target, 'docs')).split(path.sep).join('/') + '/'
    )
  );
}
