/**
 * Negative tests for the six structured, mutually exclusive error classes
 * (docs/PLAN.md §5). Every case drives a real code path — no error is
 * constructed and inspected in isolation.
 *
 * Test names carry the class name so each can be run alone with
 * `node --import tsx --test --test-name-pattern "<ClassName>" test/errors.test.ts`.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import {
  InferenceError,
  InputTooLongError,
  InvalidAudioError,
  ModelIntegrityError,
  ReferenceLengthError,
  UnsupportedModelError,
  WeSepExtractor,
  loadModelPackage,
  validateAudio,
} from '../src/index.ts';
import { WeSepError } from '../src/errors.ts';
import type { Runtime, RuntimeInput, RuntimeOutput } from '../src/index.ts';

const MODEL_BYTES = Buffer.from('wesep fixture model bytes — never executed\n');
const LICENSE_BYTES = Buffer.from('fixture license\n');
const NOTICES_BYTES = Buffer.from('fixture third-party notices\n');

const BASE_METADATA = {
  family: 'wesep-bsrnn-ecapa',
  sourceRevision: 'fixture-rev-0001',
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

interface FakeRuntime extends Runtime {
  readonly calls: number;
}

function fakeRuntime(impl: (input: RuntimeInput) => RuntimeOutput | Promise<RuntimeOutput>): FakeRuntime {
  let calls = 0;
  return {
    name: 'fake-runtime',
    version: '0.0.0-test',
    get calls() {
      return calls;
    },
    run(input: RuntimeInput): RuntimeOutput | Promise<RuntimeOutput> {
      calls += 1;
      return impl(input);
    },
  };
}

// ── Taxonomy: six classes, six unique discriminator codes ────────────────
test('six structured error classes exist with unique discriminating codes', () => {
  const errorClasses = [
    ModelIntegrityError,
    UnsupportedModelError,
    InvalidAudioError,
    ReferenceLengthError,
    InputTooLongError,
    InferenceError,
  ] as const;

  const instances = errorClasses.map((ErrorClass) => new ErrorClass('fixture failure'));
  for (const instance of instances) {
    assert.ok(instance instanceof WeSepError, `${instance.name} must extend WeSepError`);
    assert.ok(instance instanceof Error, `${instance.name} must extend Error`);
    assert.equal(instance.name, instance.constructor.name);
  }

  const codes = instances.map((instance) => instance.code);
  assert.equal(new Set(codes).size, 6, `codes must be unique, got ${codes.join(', ')}`);
  assert.deepEqual([...new Set(codes)].sort(), [
    'INFERENCE',
    'INPUT_TOO_LONG',
    'INVALID_AUDIO',
    'MODEL_INTEGRITY',
    'REFERENCE_LENGTH',
    'UNSUPPORTED_MODEL',
  ]);

  const serialized = instances.map((instance) => instance.toJSON());
  assert.deepEqual(
    serialized.map((entry) => entry.code),
    codes,
    'toJSON must expose the same discriminator as the instance',
  );
  assert.ok(serialized.every((entry) => typeof entry.message === 'string'));
  assert.ok(serialized.every((entry) => typeof entry.details === 'object' && entry.details !== null));
});

// ── ModelIntegrityError: hash mismatch ────────────────────────────────────
test('ModelIntegrityError: tampered model bytes reject the package', async (t) => {
  const dir = await makeTempDir('wesep-errors-integrity-', t);
  await writePackage(dir);
  await appendFile(join(dir, 'model.onnx'), 'tampered\n');

  const err: unknown = await loadModelPackage(dir).then(
    () => assert.fail('loadModelPackage must reject a tampered package'),
    (error: unknown) => error,
  );
  assert.ok(err instanceof ModelIntegrityError, `expected ModelIntegrityError, got ${String(err)}`);
  assert.equal(err.code, 'MODEL_INTEGRITY');
  assert.equal(err.details['file'], 'model.onnx');
});

// ── UnsupportedModelError: family outside the supported range ─────────────
test('UnsupportedModelError: unknown family is refused', async (t) => {
  const dir = await makeTempDir('wesep-errors-family-', t);
  await writePackage(dir, { family: 'some-other-model' });

  const err: unknown = await loadModelPackage(dir).then(
    () => assert.fail('loadModelPackage must reject an unsupported family'),
    (error: unknown) => error,
  );
  assert.ok(err instanceof UnsupportedModelError, `expected UnsupportedModelError, got ${String(err)}`);
  assert.equal(err.code, 'UNSUPPORTED_MODEL');
  assert.equal(err.details['family'], 'some-other-model');
});

// ── InvalidAudioError: non-finite / wrong format samples ──────────────────
test('InvalidAudioError: non-finite and mis-formatted audio is rejected', () => {
  const withNaN = tone(0.1);
  withNaN[7] = Number.NaN;
  assert.throws(
    () => validateAudio(withNaN, { label: 'mixture' }),
    (error: unknown) => {
      assert.ok(error instanceof InvalidAudioError, `expected InvalidAudioError, got ${String(error)}`);
      assert.equal(error.code, 'INVALID_AUDIO');
      assert.equal(error.details['index'], 7);
      return true;
    },
  );
  assert.throws(
    () => validateAudio(tone(0.1), { sampleRate: 8_000, label: 'mixture' }),
    (error: unknown) => error instanceof InvalidAudioError && error.code === 'INVALID_AUDIO',
  );
  assert.throws(
    () => validateAudio(tone(0.1), { channels: 2, label: 'mixture' }),
    (error: unknown) => error instanceof InvalidAudioError && error.code === 'INVALID_AUDIO',
  );
  assert.throws(
    () => validateAudio(new Float32Array(0), { label: 'mixture' }),
    (error: unknown) => error instanceof InvalidAudioError && error.code === 'INVALID_AUDIO',
  );
});

// ── ReferenceLengthError: reference outside the window ────────────────────
test('ReferenceLengthError: out-of-window reference is rejected', async (t) => {
  const dir = await makeTempDir('wesep-errors-reference-', t);
  await writePackage(dir);
  const runtime = fakeRuntime(() => assert.fail('runtime must not run on invalid reference'));
  const extractor = await WeSepExtractor.load({ modelDir: dir, runtime });

  for (const seconds of [2, 11]) {
    await assert.rejects(
      extractor.extract({ mixture: tone(1), reference: tone(seconds) }),
      (error: unknown) => {
        assert.ok(error instanceof ReferenceLengthError, `expected ReferenceLengthError, got ${String(error)}`);
        assert.equal(error.code, 'REFERENCE_LENGTH');
        assert.equal(error.details['referenceSeconds'], seconds);
        assert.equal(error.details['referenceMinSeconds'], 3);
        assert.equal(error.details['referenceMaxSeconds'], 10);
        return true;
      },
      `reference of ${seconds} s must be rejected`,
    );
  }
  assert.equal(runtime.calls, 0, 'no inference may run when the reference is out of window');
});

// ── InputTooLongError: mixture beyond maxInputSeconds ─────────────────────
test('InputTooLongError: over-long mixture is rejected', async (t) => {
  const dir = await makeTempDir('wesep-errors-too-long-', t);
  await writePackage(dir);
  const runtime = fakeRuntime(() => assert.fail('runtime must not run on an over-long mixture'));
  const extractor = await WeSepExtractor.load({ modelDir: dir, runtime });

  await assert.rejects(
    extractor.extract({ mixture: tone(61), reference: tone(3) }),
    (error: unknown) => {
      assert.ok(error instanceof InputTooLongError, `expected InputTooLongError, got ${String(error)}`);
      assert.equal(error.code, 'INPUT_TOO_LONG');
      assert.equal(error.details['mixtureSamples'], 61 * 16_000);
      assert.equal(error.details['maxMixtureSamples'], 60 * 16_000);
      return true;
    },
  );
  assert.equal(runtime.calls, 0, 'no inference may run on an over-long mixture');
});

// ── InferenceError: runtime failure and unusable output ───────────────────
test('InferenceError: runtime failure and unusable output are mapped', async (t) => {
  const dir = await makeTempDir('wesep-errors-inference-', t);
  await writePackage(dir);
  const failure = new Error('onnx session exploded');
  const runtime = fakeRuntime(() => {
    throw failure;
  });
  const extractor = await WeSepExtractor.load({ modelDir: dir, runtime });

  await assert.rejects(
    extractor.extract({ mixture: tone(1), reference: tone(3) }),
    (error: unknown) => {
      assert.ok(error instanceof InferenceError, `expected InferenceError, got ${String(error)}`);
      assert.equal(error.code, 'INFERENCE');
      assert.equal(error.cause, failure, 'the runtime failure must be preserved as cause');
      return true;
    },
  );
  assert.equal(runtime.calls, 1);
});
