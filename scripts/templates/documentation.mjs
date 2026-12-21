import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readDelivery } from './delivery.mjs';
import {
  markdownFiles,
  checkDocumentationLinks,
  rewriteMarkdownLinks,
} from '../lib/documentation-links.mjs';

export { markdownFiles } from '../lib/documentation-links.mjs';

/** Translate source-relative document links through the same delivery/package mappings. */
export function rewriteDeliveredDocumentation(
  source,
  target,
  plan,
  entries,
  { foundation = false } = {}
) {
  const delivery = readDelivery(source, plan.preset);
  const documents = { ...delivery.documents, ...delivery.documentAliases };
  const directories = Object.entries(plan.mapping.directories).sort(
    ([a], [b]) => b.length - a.length
  );
  const mapping = (relative) => {
    if (documents[relative]) return documents[relative];
    for (const [before, after] of directories)
      if (relative === before || relative.startsWith(before + '/'))
        return after + relative.slice(before.length);
    return relative;
  };
  const origins = new Map();
  if (foundation)
    for (const [before, after] of Object.entries(delivery.documents))
      if (!before.startsWith('scaffolds/')) origins.set(path.join(target, after), before);
  for (const entry of entries)
    for (const file of markdownFiles(path.join(target, entry.destination))) {
      if (
        entry.config?.files?.['README.md'] &&
        file === path.join(target, entry.destination, 'README.md')
      )
        continue; // This asset is already authored in delivery coordinates.
      origins.set(
        file,
        path.posix.join(
          path.relative(source, entry.source).split(path.sep).join('/'),
          path.relative(path.join(target, entry.destination), file).split(path.sep).join('/')
        )
      );
    }
  for (const [file, origin] of origins) {
    const outputRelative = path.relative(target, file).split(path.sep).join('/');
    const content = rewriteMarkdownLinks(readFileSync(file, 'utf8'), (pathname) => {
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(origin), pathname));
      const translated = mapping(resolved);
      if (translated === resolved && !existsSync(path.join(target, translated))) return pathname;
      return path.posix.relative(path.posix.dirname(outputRelative), translated) || '.';
    })
      .replaceAll('docs/common/', 'docs/')
      .replaceAll('docs/template-repository/', 'docs/');
    writeFileSync(file, content);
  }
}
export function checkDeliveredDocumentation(target, files = markdownFiles(target)) {
  const errors = checkDocumentationLinks(target, files);
  if (errors.length)
    throw new Error(
      'Broken delivered documentation links:\n' +
        errors
          .map((error) => `${error.file}:${error.line}: ${error.message}: ${error.target}`)
          .join('\n')
    );
}
