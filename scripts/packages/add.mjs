import {
  realpathSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  closeSync,
  readFileSync,
  readdirSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { URL } from 'node:url';
import { Buffer } from 'node:buffer';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'yaml';
import { git } from '../generation/git.mjs';
import { safeTargetPath } from '../generation/paths.mjs';
import { lockTarget, rollbackFiles } from '../generation/transaction.mjs';
import { runTargetCommand } from '../generation/execution.mjs';
import { readTemplateCatalog } from '../templates/catalog.mjs';
import { assertNewDestination, copySource, readJson } from '../templates/files.mjs';
import { formatProject } from '../templates/format.mjs';
import { materializePackages } from '../templates/materialize.mjs';
import { seedPackageImporter } from '../templates/lockfile.mjs';
import { packageScope, TEMPLATE_ID_PATTERN } from '../templates/identities.mjs';
import { checkDocumentationLinks, rewriteMarkdownLinks } from '../lib/documentation-links.mjs';

export const PACKAGE_HELP = `pnpm package:add <name> [--layer shared|site|adapters] [--offline]
Creates one private ESM node-library from the bundled registered scaffold.
Node workspaces use packages/<name> and reject --layer. Twig/frontend require --layer.
Use an unscoped directory ID; the root scope is inherited. No arbitrary paths/templates.
Reconciles the lockfile in isolation, checks workspace policy, then installs frozen
with lifecycle scripts disabled. Preserves existing edits and never stages or commits.`;

export function packageOptions(args) {
  const options = {};
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === '--help') options.help = true;
    else if (arg === '--offline') options.offline = true;
    else if (arg === '--layer') {
      if (options.layer !== undefined || !['shared', 'site', 'adapters'].includes(args[index + 1]))
        throw new Error('--layer requires shared, site or adapters once.');
      options.layer = args[++index];
    } else if (!arg.startsWith('-') && options.name === undefined) options.name = arg;
    else throw new Error('Unknown or duplicate argument: ' + arg);
  }
  if (!options.help && !TEMPLATE_ID_PATTERN.test(options.name ?? ''))
    throw new Error('Package name must be an unscoped lowercase directory ID.');
  return options;
}

function targetPlan(root, options) {
  if (!TEMPLATE_ID_PATTERN.test(options.name ?? '') || options.name.length > 100)
    throw new Error('Invalid package directory ID (maximum 100 characters).');
  const manifest = readJson(safeTargetPath(root, 'package.json'));
  const scope = packageScope(manifest.name);
  const workspace = parse(readFileSync(safeTargetPath(root, 'pnpm-workspace.yaml'), 'utf8'));
  const recordPath = safeTargetPath(root, '.workspace-template.json');
  const record = lstatSync(recordPath, { throwIfNoEntry: false })
    ? readJson(recordPath)
    : undefined;
  if (
    record &&
    (record.version !== 1 || record.projectName !== manifest.name || record.scope !== scope)
  )
    throw new Error('Workspace generation record disagrees with root identity.');
  const node = record?.preset === 'node';
  if (node ? options.layer !== undefined : !['shared', 'site', 'adapters'].includes(options.layer))
    throw new Error(
      node
        ? 'Node workspaces do not accept --layer.'
        : 'Twig/frontend require --layer shared|site|adapters.'
    );
  const parent = node ? 'packages' : 'packages/' + options.layer;
  if (
    !workspace.packages?.includes(parent + '/*') ||
    workspace.packages.some(
      (pattern) =>
        pattern.startsWith('!') && path.matchesGlob(parent + '/' + options.name, pattern.slice(1))
    )
  )
    throw new Error('Destination is not an active workspace layer.');
  const name = scope + '/' + options.name;
  if (name === manifest.name) throw new Error('Package name conflicts with root identity.');
  // Inspect all supported locations, including inactive templates and published sources.
  for (const group of [
    'apps',
    'packages',
    'packages/shared',
    'packages/shared/published',
    'packages/site',
    'packages/adapters',
    'packages/templates',
  ]) {
    const folder = safeTargetPath(root, group);
    if (!lstatSync(folder, { throwIfNoEntry: false })) continue;
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.isSymbolicLink())
        throw new Error('Workspace symlinks are unsupported: ' + group + '/' + entry.name);
      if (!entry.isDirectory()) continue;
      const file = safeTargetPath(root, group + '/' + entry.name + '/package.json');
      if (lstatSync(file, { throwIfNoEntry: false }) && readJson(file).name === name)
        throw new Error('Package name already exists: ' + name);
    }
  }
  const destination = parent + '/' + options.name;
  assertNewDestination(safeTargetPath(root, destination));
  try {
    // check-ignore does not support Git's global literal-pathspec mode. The ID/layer are bounded above.
    execFileSync(
      'git',
      ['-C', root, 'check-ignore', '--no-index', '--quiet', '--', destination + '/package.json'],
      { stdio: 'pipe' }
    );
    throw new Error('Destination is ignored by Git: ' + destination);
  } catch (error) {
    if (error.status !== 1) throw error;
  }
  return { name, scope, destination, node };
}

function filesUnder(root, relative) {
  const file = path.join(root, relative);
  return lstatSync(file).isDirectory()
    ? readdirSync(file).flatMap((name) => filesUnder(root, relative + '/' + name))
    : [relative];
}

/** No clean-tree requirement or Git publication: existing source/index remain user-owned. */
export async function addPackage(root, options, { run = runTargetCommand } = {}) {
  root = realpathSync(root);
  if (realpathSync(git(root, ['rev-parse', '--show-toplevel']).trim()) !== root)
    throw new Error('Run package:add at the Git repository root.');
  const unlock = lockTarget(root);
  let scratch;
  const applied = [];
  const directories = [];
  let plan;
  let installing = false;
  try {
    plan = targetPlan(root, options);
    const baseline = new Map(
      ['package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', '.workspace-template.json'].map(
        (relative) => {
          const file = safeTargetPath(root, relative);
          return [relative, lstatSync(file, { throwIfNoEntry: false }) ? readFileSync(file) : null];
        }
      )
    );
    const previousLock = parse(baseline.get('pnpm-lock.yaml').toString());
    const existingImporters = new Set(
      Object.keys(previousLock.importers).filter((directory) =>
        lstatSync(safeTargetPath(root, directory + '/package.json'), {
          throwIfNoEntry: false,
        })?.isFile()
      )
    );
    const bundled = safeTargetPath(root, '.twig/package-scaffold');
    const source = lstatSync(bundled, { throwIfNoEntry: false }) ? bundled : root;
    scratch = mkdtempSync(path.join(tmpdir(), 'twig-package-add-'));
    const candidate = path.join(scratch, 'project');
    copySource(root, candidate);
    const template = (
      await readTemplateCatalog(
        source === root ? candidate : path.join(candidate, '.twig/package-scaffold')
      )
    ).find(({ id }) => id === 'node-library');
    if (template?.kind !== 'node-library')
      throw new Error('Missing registered node-library scaffold.');
    const entry = {
      ...template,
      destination: plan.destination,
      appId: options.name,
      packageName: plan.name,
    };
    await materializePackages(candidate, {
      name: readJson(path.join(root, 'package.json')).name,
      scope: plan.scope,
      packages: [],
      templates: [entry],
      mapping: { packages: { [template.manifest.name]: plan.name } },
    });
    const readme = path.join(candidate, plan.destination, 'README.md');
    writeFileSync(
      readme,
      rewriteMarkdownLinks(readFileSync(readme, 'utf8'), (pathname) =>
        path
          .relative(path.dirname(readme), path.resolve(template.source, pathname))
          .split(path.sep)
          .join('/')
      )
    );
    await formatProject(candidate, [plan.destination]);
    const checkModule = plan.node
      ? '../lib/node-workspace-policy.mjs'
      : '../lib/workspace-policy.mjs';
    const policy = await import(new URL(checkModule, import.meta.url));
    const errors = (policy.checkNodeWorkspace ?? policy.checkWorkspace)(candidate, {
      checkExports: false,
    });
    errors.push(
      ...checkDocumentationLinks(candidate, [readme]).map(
        (error) => error.message + ': ' + error.target
      )
    );
    if (errors.length) throw new Error('Workspace policy failed:\n' + errors.join('\n'));
    const offline = options.offline ? ['--offline'] : [];
    seedPackageImporter(candidate, plan.destination);
    await run(candidate, [
      'install',
      '--lockfile-only',
      '--ignore-scripts',
      '--no-frozen-lockfile',
      ...offline,
    ]);
    await run(candidate, [
      'install',
      '--lockfile-only',
      '--ignore-scripts',
      '--frozen-lockfile',
      ...offline,
    ]);
    const nextLock = parse(readFileSync(path.join(candidate, 'pnpm-lock.yaml'), 'utf8'));
    for (const [directory, importer] of Object.entries(previousLock.importers)) {
      if (!existingImporters.has(directory)) continue;
      if (
        !lstatSync(safeTargetPath(candidate, directory + '/package.json'), {
          throwIfNoEntry: false,
        })?.isFile()
      )
        throw new Error('Existing workspace manifest is missing from the candidate: ' + directory);
      if (!isDeepStrictEqual(importer, nextLock.importers[directory]))
        throw new Error(
          'Refusing to change existing dependency resolutions; reconcile existing manifest/lockfile changes first: ' +
            directory
        );
    }
    targetPlan(root, options);
    for (const [relative, before] of baseline) {
      const file = safeTargetPath(root, relative);
      const next = lstatSync(file, { throwIfNoEntry: false }) ? readFileSync(file) : null;
      if (before === null ? next !== null : !before.equals(next ?? Buffer.alloc(0)))
        throw new Error('Target changed during generation: ' + relative);
    }
    const targetDirectory = safeTargetPath(root, plan.destination);
    const parents = [];
    for (
      let folder = path.dirname(targetDirectory);
      folder !== root && !lstatSync(folder, { throwIfNoEntry: false });
      folder = path.dirname(folder)
    )
      parents.unshift(folder);
    for (const folder of parents) {
      mkdirSync(folder);
      directories.push(folder);
    }
    // Claim the package itself exclusively, even if another process just created it.
    mkdirSync(targetDirectory);
    directories.push(targetDirectory);
    const paths = [...filesUnder(candidate, plan.destination), 'pnpm-lock.yaml'];
    for (const relative of paths) {
      const file = safeTargetPath(root, relative);
      const before = relative === 'pnpm-lock.yaml' ? baseline.get(relative) : null;
      const next = readFileSync(path.join(candidate, relative));
      const missing = [];
      for (
        let folder = path.dirname(file);
        folder !== root && !lstatSync(folder, { throwIfNoEntry: false });
        folder = path.dirname(folder)
      )
        missing.unshift(folder);
      for (const folder of missing) {
        mkdirSync(folder);
        directories.push(folder);
      }
      const journal = {
        relative,
        before,
        next,
        beforeMode: before ? lstatSync(file).mode : undefined,
      };
      if (before) {
        if (!readFileSync(file).equals(before))
          throw new Error('Target changed before applying: ' + relative);
        applied.push(journal);
        writeFileSync(file, next);
      } else {
        const descriptor = openSync(file, 'wx');
        applied.push(journal);
        try {
          writeFileSync(descriptor, next);
        } finally {
          closeSync(descriptor);
        }
      }
    }
    installing = true;
    await run(root, ['install', '--frozen-lockfile', '--ignore-scripts', ...offline]);
    return plan;
  } catch (cause) {
    const errors = rollbackFiles(root, applied, { pruneEmptyParents: false });
    if (installing && plan)
      rmSync(safeTargetPath(root, plan.destination + '/node_modules'), {
        recursive: true,
        force: true,
      });
    for (const directory of directories.reverse()) {
      try {
        rmdirSync(directory);
      } catch {
        /* Preserve concurrent user files. */
      }
    }
    if (errors.length)
      throw new AggregateError(
        [cause, ...errors],
        'Package creation failed; concurrent edits were preserved.'
      );
    throw cause;
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    unlock();
  }
}
