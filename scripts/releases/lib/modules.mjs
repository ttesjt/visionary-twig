import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isBuiltin } from 'node:module';
import ts from 'typescript';

/** Includes declaration import() types as well as ESM imports and re-exports. */
export function moduleSpecifiers(filename, text) {
  const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true);
  const references = [];
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      !ts.isStringLiteral(node.arguments[0])
    )
      throw new Error('Release imports must use literal module specifiers: ' + filename);
    if (ts.isStringLiteral(node)) {
      const parent = node.parent;
      if (
        ((ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
          parent.moduleSpecifier === node) ||
        (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent)) ||
        (ts.isCallExpression(parent) &&
          parent.expression.kind === ts.SyntaxKind.ImportKeyword &&
          parent.arguments[0] === node) ||
        ts.isExternalModuleReference(parent)
      )
        references.push({ value: node.text, start: node.getStart(source), end: node.getEnd() });
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return references;
}

function publicTarget(owner, specifier) {
  const entry = specifier === owner.name ? '.' : '.' + specifier.slice(owner.name.length);
  const target = owner.exports[entry]?.import;
  if (typeof target !== 'string') throw new Error('Unknown embedded public entry: ' + specifier);
  return path.resolve(owner.directory, target);
}

function declarationFile(file) {
  return file.replace(/\.js$/u, '.d.ts');
}

/** Copies the reachable compiled graph, sharing embedded modules across all public entries. */
export function emitReleaseModules(
  destination,
  owners,
  entrypoints,
  externalDependencies,
  externalAliases = {}
) {
  const pending = [...entrypoints];
  const written = new Set();
  function ownerFor(file) {
    const owner = owners.find((candidate) => file.startsWith(candidate.dist + path.sep));
    if (!owner) throw new Error('Module escaped its compiled package: ' + file);
    return owner;
  }
  function outputFor(file) {
    const owner = ownerFor(file);
    return path.join(destination, owner.output, path.relative(owner.dist, file));
  }
  while (pending.length) {
    const file = pending.pop();
    if (written.has(file)) continue;
    written.add(file);
    const declaration = file.endsWith('.d.ts');
    const output = outputFor(file);
    const source = readFileSync(file, 'utf8');
    const replacements = [];
    for (const reference of moduleSpecifiers(file, source)) {
      const original = reference.value;
      const packageName = original.startsWith('@')
        ? original.split('/').slice(0, 2).join('/')
        : original.split('/')[0];
      const alias = externalAliases[packageName];
      const specifier = alias ? alias + original.slice(packageName.length) : original;
      if (alias) replacements.push({ ...reference, value: specifier });
      const embedded = owners.find(
        (owner) => specifier === owner.name || specifier.startsWith(owner.name + '/')
      );
      let target;
      if (embedded) target = publicTarget(embedded, specifier);
      else if (specifier.startsWith('.')) target = path.resolve(path.dirname(file), specifier);
      else {
        const packageName = specifier.startsWith('@')
          ? specifier.split('/').slice(0, 2).join('/')
          : specifier.split('/')[0];
        if (!isBuiltin(specifier) && !externalDependencies.has(packageName))
          throw new Error('Undeclared release dependency: ' + specifier);
        continue;
      }
      if (!target.endsWith('.js')) throw new Error('Expected an ESM module target: ' + target);
      const runtimeOutput = outputFor(target);
      if (embedded) {
        const relative = path
          .relative(path.dirname(output), runtimeOutput)
          .split(path.sep)
          .join('/');
        replacements.push({
          ...reference,
          value: relative.startsWith('.') ? relative : './' + relative,
        });
      }
      pending.push(declaration ? declarationFile(target) : target);
    }
    let content = source;
    for (const replacement of replacements.sort((left, right) => right.start - left.start))
      content =
        content.slice(0, replacement.start) +
        JSON.stringify(replacement.value) +
        content.slice(replacement.end);
    // Original maps point back into the source monorepo. Ship standalone JS/types.
    content = content.replace(/^\/\/# sourceMappingURL=.*\r?\n?/gmu, '');
    mkdirSync(path.dirname(output), { recursive: true });
    writeFileSync(output, content);
  }
  return [...written];
}
