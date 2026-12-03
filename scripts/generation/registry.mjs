import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PUBLIC_NPM_REGISTRY as PUBLIC_REGISTRY } from '../lib/package-registry.mjs';

const PUBLIC_SCOPE_REGISTRY = '@ttesjt:registry';

/** Preserve target configuration; never silently redirect an existing scope. */
export function ensureResourceRegistry(root) {
  const file = path.join(root, '.npmrc');
  const entry = lstatSync(file, { throwIfNoEntry: false });
  if (entry && !entry.isFile()) throw new Error('Target .npmrc must be a regular file.');
  const current = entry ? readFileSync(file, 'utf8') : '';
  const configured = current.split(/\r?\n/u).flatMap((line) => {
    const match = line.match(/^\s*@ttesjt:registry\s*=\s*(.*?)\s*$/u);
    return match ? [match[1]] : [];
  });
  if (configured.some((value) => value.replace(/\/$/u, '') !== PUBLIC_REGISTRY.slice(0, -1)))
    throw new Error(
      'Conflicting target registry for @ttesjt; public resource packages require npmjs.org.'
    );
  if (configured.length) return;
  writeFileSync(
    file,
    current +
      (current && !current.endsWith('\n') ? '\n' : '') +
      PUBLIC_SCOPE_REGISTRY +
      '=' +
      PUBLIC_REGISTRY +
      '\n'
  );
}
