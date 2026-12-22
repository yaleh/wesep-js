/**
 * npm publication contract for `wesep-js` (task wesep-b6-npm-release).
 *
 * The npm tarball is runtime code + documentation only: no model weights, no
 * test fixtures (the committed fixtures contain `*.onnx`), no evidence, no
 * task-store files, no export tooling. This file asserts that contract against
 * the real `npm pack --dry-run --json` output, so a change to `.npmignore` or
 * the package metadata that would leak weights into a release fails here.
 *
 * Entry points are the built `dist/index.js` + `dist/index.d.ts`; `.ts` sources
 * cannot be loaded from `node_modules` (Node refuses type stripping there), so
 * the `prepack` build is part of the release contract. The tests run the build
 * themselves and then inspect what npm would actually upload.
 *
 * Test names start with `npm package` so a targeted run can select them.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

/** Package root (`test/` is one level below). */
const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Extensions that would mean a model weight is being shipped in the package. */
const WEIGHT_FILE = /\.(onnx|pt|bin|safetensors)$/i;

interface PackFile {
  readonly path: string;
  readonly size: number;
}

interface PackResult {
  readonly name: string;
  readonly version: string;
  readonly files: readonly PackFile[];
}

interface PackageManifest {
  readonly name: string;
  readonly version: string;
  readonly private?: boolean;
  readonly main?: string;
  readonly types?: string;
  readonly exports?: Record<string, string | Record<string, string>>;
  readonly engines?: { readonly node?: string };
  readonly scripts?: Record<string, string | undefined>;
}

function readManifest(): PackageManifest {
  return JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')) as PackageManifest;
}

/** Build `dist/` exactly as `prepack` does before a publish. */
function ensureBuilt(): void {
  execFileSync('npm', ['run', 'build'], { cwd: PACKAGE_ROOT, stdio: 'ignore' });
}

/** The real packing pass npm would use for `npm publish` (runs `prepack`). */
function pack(): PackResult {
  const stdout = execFileSync('npm', ['pack', '--dry-run', '--json'], {
    cwd: PACKAGE_ROOT,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout) as unknown;
  assert.ok(Array.isArray(parsed) && parsed.length === 1, 'npm pack must report exactly one package');
  return parsed[0] as PackResult;
}

function exportedEntryPoints(manifest: PackageManifest): string[] {
  const root = manifest.exports?.['.'];
  if (typeof root === 'string') return [root];
  if (root === undefined) return [];
  return Object.values(root);
}

test('npm package: manifest is publishable at 0.1.0', () => {
  const manifest = readManifest();
  assert.equal(manifest.name, 'wesep-js');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.version, '0.1.0');
  assert.notEqual(manifest.private, true, 'private:true makes npm publish refuse the package');
  assert.equal(manifest.engines?.node, '>=22');
  assert.match(manifest.scripts?.test ?? '', /node .*--test/, 'the package must keep a runnable test script');
  assert.match(manifest.scripts?.prepack ?? '', /build/, 'publishing must build dist/ before packing');
});

test('npm package: every declared entry point is built and inside the tarball tree', () => {
  ensureBuilt();
  const manifest = readManifest();
  const entries = [
    ...(manifest.main === undefined ? [] : [manifest.main]),
    ...(manifest.types === undefined ? [] : [manifest.types]),
    ...exportedEntryPoints(manifest),
  ];
  assert.ok(entries.length > 0, 'package.json declares no entry point');
  for (const entry of new Set(entries)) {
    assert.ok(entry.startsWith('./dist/'), `entry point ${entry} must stay under ./dist/`);
    assert.ok(existsSync(join(PACKAGE_ROOT, entry)), `entry point ${entry} does not exist — run npm run build`);
  }
});

test('npm package: tarball carries no model weights and no test fixtures', () => {
  const packed = pack();
  const leaked = packed.files.filter((file) => WEIGHT_FILE.test(file.path));
  assert.deepEqual(
    leaked.map((file) => file.path),
    [],
    'CAUSE=weights-in-package — model weights must never be published',
  );
  const testFiles = packed.files.filter((file) => file.path.startsWith('test/'));
  assert.deepEqual(testFiles.map((file) => file.path), [], 'test fixtures must not be published');
  const devTrees = packed.files.filter((file) =>
    /^(evidence|tasks|goals|tools|third_party|docs|adr|meta|milestones)\//.test(file.path),
  );
  assert.deepEqual(devTrees.map((file) => file.path), [], 'development-only trees must not be published');
});

test('npm package: tarball ships the built entry points, notices and docs', () => {
  const packed = pack();
  const paths = new Set(packed.files.map((file) => file.path));
  for (const required of [
    'package.json',
    'README.md',
    'CHANGELOG.md',
    'THIRD_PARTY_NOTICES',
    'dist/index.js',
    'dist/index.d.ts',
    'dist/runtime/node.d.ts',
  ]) {
    assert.ok(paths.has(required), `required tarball file missing: ${required}`);
  }
  assert.equal(packed.name, 'wesep-js');
  assert.equal(packed.version, '0.1.0');
});
