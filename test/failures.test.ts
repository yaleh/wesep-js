/**
 * Fail-closed integration tests for the six structured failure classes
 * (docs/PLAN.md §5, Phase B item 4).
 *
 * Every case enters through the public API — `WeSepExtractor.load()` for
 * package-level failures, `WeSepExtractor.extract()` for data/runtime failures —
 * and asserts both layers of the contract:
 *
 *   1. the exact error class and its stable `code`, and
 *   2. fail-closed behaviour: nothing is returned, and validation failures never
 *      create a session or run inference.
 *
 * Fixtures: `test/fixtures/corrupt-model/` is a committed package whose
 * `model.onnx` is one byte off its pinned hash (rebuild with
 * `node test/fixtures/corrupt-model/generate.mjs`). Every waveform is
 * synthesized here — no network access, no real user audio, no model weights.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  InferenceError,
  InputTooLongError,
  InvalidAudioError,
  ModelIntegrityError,
  ReferenceLengthError,
  UnsupportedModelError,
  WeSepExtractor,
  sha256Hex,
} from '../src/index.ts';
import type { ExtractOptions, Runtime } from '../src/index.ts';
import { stubRuntime } from './fixtures/stub-runtime.ts';
import {
  assertExtractRejects,
  assertNoInference,
  rejectsWithCode,
  type InferenceCounters,
} from './helpers/assert-error.ts';

const CORRUPT_MODEL_DIR = fileURLToPath(new URL('./fixtures/corrupt-model/', import.meta.url));

const MODEL_BYTES = Buffer.from('failure fixture model bytes — never executed\n');
const LICENSE_BYTES = Buffer.from('fixture license\n');
const NOTICES_BYTES = Buffer.from('fixture third-party notices\n');

const BASE_METADATA = {
  family: 'wesep-bsrnn-ecapa',
  sourceRevision: 'fixture-failure-0001',
  checkpointSha256: 'a'.repeat(64),
  opset: 17,
  sampleRate: 16_000,
  channels: 1,
  referenceRequired: true,
  referenceMinSeconds: 3,
  referenceMaxSeconds: 10,
  maxInputSeconds: 60,
  outputNormalization: 'raw',
  inputNames: { mixture: 'mixture', reference: 'reference' },
  outputName: 'output',
};

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function makeTempDir(prefix: string, t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  return dir;
}

/** Write a self-consistent model package from synthetic, never-executed bytes. */
async function writePackage(
  dir: string,
  overrides: Partial<typeof BASE_METADATA> = {},
): Promise<void> {
  await writeFile(join(dir, 'LICENSE'), LICENSE_BYTES);
  await writeFile(join(dir, 'THIRD_PARTY_NOTICES'), NOTICES_BYTES);
  await writeFile(join(dir, 'model.onnx'), MODEL_BYTES);
  const metadata = { ...BASE_METADATA, onnxSha256: sha256(MODEL_BYTES), ...overrides };
  const metadataText = `${JSON.stringify(metadata, null, 2)}\n`;
  await writeFile(join(dir, 'metadata.json'), metadataText);
  const sums = [
    `${sha256(MODEL_BYTES)}  model.onnx`,
    `${sha256(Buffer.from(metadataText))}  metadata.json`,
    `${sha256(LICENSE_BYTES)}  LICENSE`,
    `${sha256(NOTICES_BYTES)}  THIRD_PARTY_NOTICES`,
  ];
  await writeFile(join(dir, 'sha256sums'), `${sums.join('\n')}\n`);
}

function tone(seconds: number, frequency = 220, amplitude = 0.25): Float32Array {
  const samples = Math.round(seconds * 16_000);
  const out = new Float32Array(samples);
  for (let i = 0; i < samples; i += 1) {
    out[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / 16_000);
  }
  return out;
}

function nonFinite(mixture: Float32Array, index = 7): Float32Array {
  const out = mixture.slice();
  out[index] = Number.NaN;
  return out;
}

/** Runtime that fails the way a broken ONNX session does: `run()` throws. */
function throwingRuntime(cause: Error): Runtime & InferenceCounters {
  let runCalls = 0;
  return {
    name: 'throwing-runtime',
    version: '0.0.0-failure-test',
    sessionsCreated: 0,
    get runCalls() {
      return runCalls;
    },
    run(): never {
      runCalls += 1;
      throw cause;
    },
  };
}

// ── 1. ModelIntegrityError: tampered package bytes ───────────────────────
test('failure: ModelIntegrityError — a tampered package byte rejects load with no session', async () => {
  // The committed fixture must be internally inconsistent: metadata/sums pin the
  // pristine bytes, the file itself is one byte off. This also pins the
  // generator's deterministic output rather than a hand-edited blob.
  const sumsText = await readFile(join(CORRUPT_MODEL_DIR, 'sha256sums'), 'utf8');
  const pinnedModelHash = sumsText
    .split(/\r?\n/)
    .find((line) => line.endsWith('  model.onnx'))
    ?.slice(0, 64);
  assert.match(String(pinnedModelHash), /^[0-9a-f]{64}$/, 'fixture must pin model.onnx');
  const metadata = JSON.parse(await readFile(join(CORRUPT_MODEL_DIR, 'metadata.json'), 'utf8')) as {
    onnxSha256: string;
  };
  assert.equal(metadata.onnxSha256, pinnedModelHash, 'fixture metadata must pin the pristine bytes');
  const actualModelHash = sha256Hex(await readFile(join(CORRUPT_MODEL_DIR, 'model.onnx')));
  assert.notEqual(actualModelHash, pinnedModelHash, 'fixture model.onnx must be byte-tampered');

  const runtime = stubRuntime();
  const error = await rejectsWithCode(
    WeSepExtractor.load({ modelDir: CORRUPT_MODEL_DIR, runtime }),
    'MODEL_INTEGRITY',
  );

  assert.ok(error instanceof ModelIntegrityError, `expected ModelIntegrityError, got ${error.name}`);
  assert.equal(error.code, 'MODEL_INTEGRITY');
  assert.equal(error.details['file'], 'model.onnx', 'the tampered file must be named for triage');
  assert.equal(error.details['expectedHash'], pinnedModelHash);
  assert.equal(error.details['actualHash'], actualModelHash);
  // load() rejected, so no extractor exists: extract() can never return audio.
  assertNoInference(runtime);
});

// ── 2. UnsupportedModelError: family outside the supported range ──────────
test('failure: UnsupportedModelError — an unsupported family rejects load with no session', async (t) => {
  const dir = await makeTempDir('wesep-failures-family-', t);
  await writePackage(dir, { family: 'some-other-model' });

  const runtime = stubRuntime();
  const error = await rejectsWithCode(
    WeSepExtractor.load({ modelDir: dir, runtime }),
    'UNSUPPORTED_MODEL',
  );

  assert.ok(error instanceof UnsupportedModelError, `expected UnsupportedModelError, got ${error.name}`);
  assert.equal(error.code, 'UNSUPPORTED_MODEL');
  assert.equal(error.details['family'], 'some-other-model');
  assertNoInference(runtime);
});

// ── 3. InvalidAudioError: sample rate / channels / non-finite / empty ─────
test('failure: InvalidAudioError — bad audio format or non-finite samples rejects extract with no output', async (t) => {
  const dir = await makeTempDir('wesep-failures-audio-', t);
  await writePackage(dir);
  const runtime = stubRuntime();
  const extractor = await WeSepExtractor.load({ modelDir: dir, runtime });

  const invalidInputs: readonly ExtractOptions[] = [
    { mixture: tone(1), reference: tone(3), sampleRate: 8_000 },
    { mixture: tone(1), reference: tone(3), channels: 2 },
    { mixture: nonFinite(tone(1)), reference: tone(3) },
    { mixture: new Float32Array(0), reference: tone(3) },
  ];

  for (const [index, options] of invalidInputs.entries()) {
    const error = await assertExtractRejects(extractor, options, 'INVALID_AUDIO');
    assert.ok(
      error instanceof InvalidAudioError,
      `case ${index}: expected InvalidAudioError, got ${error.name}`,
    );
    assert.equal(error.code, 'INVALID_AUDIO');
  }
  assertNoInference(runtime);
});

// ── 4. ReferenceLengthError: reference outside the metadata window ────────
test('failure: ReferenceLengthError — too short or too long a reference rejects extract with no output', async (t) => {
  const dir = await makeTempDir('wesep-failures-reference-', t);
  await writePackage(dir);
  const runtime = stubRuntime();
  const extractor = await WeSepExtractor.load({ modelDir: dir, runtime });

  for (const seconds of [2, 11]) {
    const options: ExtractOptions = { mixture: tone(1), reference: tone(seconds) };
    const error = await assertExtractRejects(extractor, options, 'REFERENCE_LENGTH');
    assert.ok(
      error instanceof ReferenceLengthError,
      `reference ${seconds} s: expected ReferenceLengthError, got ${error.name}`,
    );
    assert.equal(error.code, 'REFERENCE_LENGTH');
    assert.equal(error.details['referenceSeconds'], seconds);
    assert.equal(error.details['referenceMinSeconds'], 3);
    assert.equal(error.details['referenceMaxSeconds'], 10);
  }
  assertNoInference(runtime);
});

// ── 5. InputTooLongError: mixture beyond maxInputSeconds ─────────────────
test('failure: InputTooLongError — an over-long mixture is rejected, never truncated', async (t) => {
  const dir = await makeTempDir('wesep-failures-too-long-', t);
  await writePackage(dir);
  const runtime = stubRuntime();
  const extractor = await WeSepExtractor.load({ modelDir: dir, runtime });

  const error = await assertExtractRejects(
    extractor,
    { mixture: tone(61), reference: tone(3) },
    'INPUT_TOO_LONG',
  );

  assert.ok(error instanceof InputTooLongError, `expected InputTooLongError, got ${error.name}`);
  assert.equal(error.code, 'INPUT_TOO_LONG');
  assert.equal(error.details['mixtureSamples'], 61 * 16_000);
  assert.equal(error.details['maxMixtureSamples'], 60 * 16_000);
  // No partial/truncated audio may be returned: the runtime is never reached.
  assertNoInference(runtime);
});

// ── 6. InferenceError: runtime failure / unusable output ─────────────────
test('failure: InferenceError — runtime failure and unusable output reject extract with no audio fallback', async (t) => {
  const dir = await makeTempDir('wesep-failures-inference-', t);
  await writePackage(dir);
  const options: ExtractOptions = { mixture: tone(1), reference: tone(3) };

  // (a) the runtime throws: mapped to InferenceError, cause preserved.
  const cause = new Error('onnx session exploded');
  const failingRuntime = throwingRuntime(cause);
  const failingExtractor = await WeSepExtractor.load({ modelDir: dir, runtime: failingRuntime });
  const thrown = await assertExtractRejects(failingExtractor, options, 'INFERENCE');
  assert.ok(thrown instanceof InferenceError, `expected InferenceError, got ${thrown.name}`);
  assert.equal(thrown.code, 'INFERENCE');
  assert.equal(thrown.cause, cause, 'the runtime failure must be preserved as cause');
  assert.equal(failingRuntime.sessionsCreated, 0);
  assert.equal(failingRuntime.runCalls, 1);

  // (b) output length does not match the mixture: no fallback, reject.
  const shortRuntime = stubRuntime({ transform: () => new Float32Array(64) });
  const shortExtractor = await WeSepExtractor.load({ modelDir: dir, runtime: shortRuntime });
  const shortOutput = await assertExtractRejects(shortExtractor, options, 'INFERENCE');
  assert.ok(shortOutput instanceof InferenceError, `expected InferenceError, got ${shortOutput.name}`);
  assert.equal(shortOutput.code, 'INFERENCE');
  assert.equal(shortOutput.details['actualSamples'], 64);
  assert.equal(shortRuntime.runCalls, 1, 'the runtime ran once, then its output was rejected');

  // (c) output contains a non-finite sample: no audio is returned.
  const nonFiniteRuntime = stubRuntime({
    transform: (input) => nonFinite(input.mixture, 3),
  });
  const nonFiniteExtractor = await WeSepExtractor.load({ modelDir: dir, runtime: nonFiniteRuntime });
  const nonFiniteOutput = await assertExtractRejects(nonFiniteExtractor, options, 'INFERENCE');
  assert.ok(
    nonFiniteOutput instanceof InferenceError,
    `expected InferenceError, got ${nonFiniteOutput.name}`,
  );
  assert.equal(nonFiniteOutput.code, 'INFERENCE');
  assert.equal(nonFiniteOutput.details['index'], 3);
});
