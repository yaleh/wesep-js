/**
 * Model package parsing and SHA-256 integrity verification (docs/PLAN.md §4.3).
 *
 * The committed fixture `test/fixtures/model-pkg` has the same on-disk shape as
 * an installed package (model.onnx, metadata.json, LICENSE, THIRD_PARTY_NOTICES,
 * sha256sums). Every test copies it into a temporary directory first, so the
 * committed bytes are never modified.
 *
 * Covered failure modes: a missing pinned file, a single flipped byte in any
 * pinned file, an unsupported model family, and malformed metadata. All of them
 * reject before the runtime is bound, so no inference session can be created —
 * `runtime.touched` and `runtime.calls` stay false/0.
 *
 * Test names start with `model package` so the acceptance command
 * `npm test -- --test-name-pattern 'model package'` selects them.
 */

import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { type TestContext } from 'node:test';

import {
  ModelIntegrityError,
  UnsupportedModelError,
  WeSepExtractor,
  loadModelPackage,
  sha256Hex,
} from '../src/index.ts';
import type { Runtime, RuntimeInput, RuntimeOutput } from '../src/index.ts';

const FIXTURE_DIR = fileURLToPath(new URL('./fixtures/model-pkg', import.meta.url));

/** Every file `sha256sums` pins; `README.md` is documentation, not package data. */
const PINNED_FILES = ['model.onnx', 'metadata.json', 'LICENSE', 'THIRD_PARTY_NOTICES'] as const;

interface SpiedRuntime extends Runtime {
  /** True once anything reads `runtime.run` (the extractor binds after verification). */
  readonly touched: boolean;
  readonly calls: number;
}

/** A runtime that records whether the extractor ever reached it. */
function spiedRuntime(): SpiedRuntime {
  let touched = false;
  let calls = 0;
  return {
    name: 'fixture-runtime',
    version: '0.0.0-fixture',
    get touched() {
      return touched;
    },
    get calls() {
      return calls;
    },
    get run(): Runtime['run'] {
      touched = true;
      return (_input: RuntimeInput): RuntimeOutput => {
        calls += 1;
        return { audio: new Float32Array(0) };
      };
    },
  };
}

async function copyFixture(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'wesep-model-pkg-'));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const target = join(dir, 'model-pkg');
  await cp(FIXTURE_DIR, target, { recursive: true });
  return target;
}

/** Rewrite `sha256sums` so it matches the files currently on disk. */
async function reseal(dir: string): Promise<void> {
  const lines: string[] = [];
  for (const file of PINNED_FILES) {
    lines.push(`${sha256Hex(await readFile(join(dir, file)))}  ${file}`);
  }
  await writeFile(join(dir, 'sha256sums'), `${lines.join('\n')}\n`);
}

async function readMetadata(dir: string): Promise<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(await readFile(join(dir, 'metadata.json'), 'utf8'));
  assert.ok(typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed));
  return parsed as Record<string, unknown>;
}

async function writeMetadata(dir: string, metadata: Record<string, unknown> | string): Promise<void> {
  const text = typeof metadata === 'string' ? metadata : `${JSON.stringify(metadata, null, 2)}\n`;
  await writeFile(join(dir, 'metadata.json'), text);
}

/**
 * Flip exactly one byte, keeping `metadata.json` parseable so the failure is a
 * hash mismatch rather than a JSON syntax error.
 */
async function tamper(dir: string, file: (typeof PINNED_FILES)[number]): Promise<void> {
  const path = join(dir, file);
  const bytes = Buffer.from(await readFile(path));
  if (file === 'metadata.json') {
    const anchor = Buffer.from('"opset": 17');
    const at = bytes.indexOf(anchor);
    assert.ok(at >= 0, 'fixture metadata must declare opset 17');
    bytes[at + anchor.length - 1] = '8'.charCodeAt(0);
  } else {
    bytes[0] = (bytes[0] ?? 0) ^ 0xff;
  }
  await writeFile(path, bytes);
}

async function rejection(promise: Promise<unknown>, expectation: string): Promise<unknown> {
  return promise.then(
    () => assert.fail(expectation),
    (error: unknown) => error,
  );
}

// ── Happy path: the committed fixture verifies and loads ──────────────────
test('model package: committed fixture verifies against sha256sums and loads', async () => {
  const pkg = await loadModelPackage(FIXTURE_DIR);
  assert.equal(pkg.family, 'wesep-bsrnn-ecapa');
  assert.ok(isAbsolute(pkg.modelDir), `modelDir must be absolute, got ${pkg.modelDir}`);
  assert.equal(pkg.metadata.family, 'wesep-bsrnn-ecapa');
  assert.equal(pkg.metadata.sourceRevision, 'fixture-b1-0001');
  assert.equal(pkg.metadata.sampleRate, 16_000);
  assert.equal(pkg.metadata.channels, 1);

  const modelHash = sha256Hex(await readFile(join(FIXTURE_DIR, 'model.onnx')));
  assert.equal(pkg.metadata.onnxSha256, modelHash, 'metadata.onnxSha256 must be the real model hash');
  assert.equal(pkg.sha256['model.onnx'], modelHash, 'the verified hash map must carry the real hash');
  assert.deepEqual(Object.keys(pkg.sha256).sort(), [...PINNED_FILES].sort());

  // The same verified package loads through the public entry point.
  const runtime = spiedRuntime();
  const extractor = await WeSepExtractor.load({ modelDir: FIXTURE_DIR, runtime });
  const info = extractor.info();
  assert.equal(info.family, pkg.family);
  assert.equal(info.sourceRevision, pkg.metadata.sourceRevision);
  assert.equal(info.modelSha256, pkg.sha256['model.onnx']);
  assert.equal(info.opset, pkg.metadata.opset);
  assert.equal(info.outputNormalization, 'raw');
  assert.equal(info.threads, 1);
  assert.equal(runtime.touched, true, 'a verified package binds the runtime');
  assert.equal(runtime.calls, 0, 'loading must not run inference');
});

// ── One flipped byte in any pinned file is rejected ──────────────────────
test('model package: any tampered pinned byte rejects with ModelIntegrityError and no session', async (t) => {
  for (const file of PINNED_FILES) {
    const dir = await copyFixture(t);
    await tamper(dir, file);
    const runtime = spiedRuntime();

    const err = await rejection(
      WeSepExtractor.load({ modelDir: dir, runtime }),
      `a tampered ${file} must not load`,
    );
    assert.ok(err instanceof ModelIntegrityError, `expected ModelIntegrityError for ${file}, got ${String(err)}`);
    assert.equal(err.code, 'MODEL_INTEGRITY');
    assert.equal(err.details['file'], file, `the error must name the tampered file ${file}`);
    assert.match(err.message, /hash mismatch/);
    assert.equal(runtime.touched, false, `verification must fail before binding the runtime (${file})`);
    assert.equal(runtime.calls, 0, `no inference session may be created for a tampered ${file}`);
  }
});

// ── Unsupported model family ─────────────────────────────────────────────
test('model package: family not-wesep is refused with UnsupportedModelError and no session', async (t) => {
  const dir = await copyFixture(t);
  const metadata = await readMetadata(dir);
  assert.equal(metadata['family'], 'wesep-bsrnn-ecapa');
  await writeMetadata(dir, { ...metadata, family: 'not-wesep' });
  await reseal(dir);

  const runtime = spiedRuntime();
  const err = await rejection(
    WeSepExtractor.load({ modelDir: dir, runtime }),
    'an unsupported family must not load',
  );
  assert.ok(err instanceof UnsupportedModelError, `expected UnsupportedModelError, got ${String(err)}`);
  assert.equal(err.code, 'UNSUPPORTED_MODEL');
  assert.equal(err.details['family'], 'not-wesep');
  assert.equal(runtime.touched, false, 'the family check fails before the runtime is bound');
  assert.equal(runtime.calls, 0, 'no inference session may be created for an unsupported family');
});

// ── Missing pinned file ──────────────────────────────────────────────────
test('model package: a missing pinned file rejects with ModelIntegrityError', async (t) => {
  const dir = await copyFixture(t);
  await unlink(join(dir, 'model.onnx'));
  const runtime = spiedRuntime();

  const err = await rejection(loadModelPackage(dir), 'a package without model.onnx must not load');
  assert.ok(err instanceof ModelIntegrityError, `expected ModelIntegrityError, got ${String(err)}`);
  assert.equal(err.code, 'MODEL_INTEGRITY');
  assert.equal(err.details['file'], 'model.onnx');
  assert.match(err.message, /incomplete/);
  assert.equal(runtime.calls, 0);
});

// ── Malformed metadata ───────────────────────────────────────────────────
test('model package: invalid metadata rejects with ModelIntegrityError', async (t) => {
  const invalidJson = await copyFixture(t);
  await writeMetadata(invalidJson, '{ "family": "wesep-bsrnn-ecapa", ');
  await reseal(invalidJson);
  const jsonError = await rejection(loadModelPackage(invalidJson), 'invalid JSON metadata must not load');
  assert.ok(jsonError instanceof ModelIntegrityError, `expected ModelIntegrityError, got ${String(jsonError)}`);
  assert.equal(jsonError.code, 'MODEL_INTEGRITY');
  assert.match(jsonError.message, /not valid JSON/);

  const missingField = await copyFixture(t);
  const metadata = await readMetadata(missingField);
  delete metadata['opset'];
  await writeMetadata(missingField, metadata);
  await reseal(missingField);
  const fieldError = await rejection(loadModelPackage(missingField), 'metadata without opset must not load');
  assert.ok(fieldError instanceof ModelIntegrityError, `expected ModelIntegrityError, got ${String(fieldError)}`);
  assert.equal(fieldError.code, 'MODEL_INTEGRITY');
  assert.equal(fieldError.details['field'], 'opset');
});
