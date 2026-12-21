import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { git } from '../generation/git.mjs';
import { copySource } from '../templates/files.mjs';

function fixture(context, parent) {
  const scratch = mkdtempSync(path.join(tmpdir(), 'workspace-source-copy-'));
  context.after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 3 }));
  const root = path.join(scratch, 'source');
  function write(file, contents) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), contents);
  }
  write('package.json', '{"name":"@fixture/root","private":true}\n');
  write('pnpm-workspace.yaml', 'packages:\n  - ' + parent + '/*\n');
  write('.gitignore', 'private-data/\n' + parent + '/ignored-workspace/\n');
  git(root, ['init', '--quiet']);
  for (const name of ['test-results', 'playwright-report']) {
    write(parent + '/' + name + '/package.json', JSON.stringify({ name: '@fixture/' + name }));
    write(parent + '/' + name + '/src/index.ts', "export const value = 'source';\n");
    write(parent + '/' + name + '/.env.example', 'DEMO=example\n');
    for (const output of [
      'dist',
      'coverage',
      'test-results',
      'playwright-report',
      '.local',
      '.generated',
      'node_modules',
    ]) {
      write(parent + '/' + name + '/' + output + '/package.json', '{"name":"@fixture/artifact"}\n');
      write(parent + '/' + name + '/' + output + '/output.json', '{}\n');
    }
    write(parent + '/' + name + '/.env.local', 'DEMO=private\n');
    write(parent + '/' + name + '/private-data/value.json', '{}\n');
    // A manifest alone cannot turn a report outside workspace membership into source.
    write(name + '/package.json', '{"name":"@fixture/artifact"}\n');
  }
  write(parent + '/ignored-workspace/package.json', '{"name":"@fixture/ignored"}\n');
  return { root, scratch, write };
}

for (const parent of ['packages', 'packages/shared']) {
  test(
    'copying ' + parent + ' preserves report-named workspaces and filters their actual outputs',
    (context) => {
      const { root, scratch } = fixture(context, parent);
      const destination = path.join(scratch, 'snapshot');
      copySource(root, destination);
      for (const name of ['test-results', 'playwright-report']) {
        const relative = parent + '/' + name;
        for (const file of ['package.json', 'src/index.ts', '.env.example'])
          assert.deepEqual(
            readFileSync(path.join(destination, relative, file)),
            readFileSync(path.join(root, relative, file))
          );
        for (const output of [
          'dist',
          'coverage',
          'test-results',
          'playwright-report',
          '.local',
          '.generated',
          'node_modules',
          '.env.local',
          'private-data',
        ])
          assert.equal(
            existsSync(path.join(destination, relative, output)),
            false,
            relative + '/' + output
          );
        assert.equal(existsSync(path.join(destination, name)), false, name);
        const selected = path.join(scratch, 'selected-' + name);
        copySource(path.join(root, relative), selected);
        assert.equal(existsSync(path.join(selected, 'src/index.ts')), true);
        assert.equal(existsSync(path.join(selected, 'test-results')), false);
      }
      assert.equal(existsSync(path.join(destination, parent, 'ignored-workspace')), false);
      assert.equal(existsSync(path.join(destination, '.git')), false);
    }
  );
}

test('workspace exclusions and symlink rejection still apply to report-named directories', (context) => {
  const { root, scratch, write } = fixture(context, 'packages');
  write('pnpm-workspace.yaml', 'packages:\n  - packages/*\n  - "!packages/test-results"\n');
  copySource(root, path.join(scratch, 'excluded'));
  assert.equal(existsSync(path.join(scratch, 'excluded/packages/test-results')), false);
  rmSync(path.join(root, 'packages/playwright-report'), { recursive: true });
  symlinkSync(path.join(root, 'test-results'), path.join(root, 'packages/playwright-report'));
  assert.throws(() => copySource(root, path.join(scratch, 'symlink')), /Source symlinks/u);
});
