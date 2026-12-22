/**
 * Fail-closed behaviour of the extraction pipeline (docs/PLAN.md §5):
 *
 *   - an over-long mixture is rejected, never silently truncated, and the
 *     runtime is never invoked;
 *   - a runtime failure or unusable output rejects with InferenceError and
 *     never resolves with the input mixture as a fallback;
 *   - the valid path resolves the runtime output verbatim.
 *
 * Fixtures are written to a fresh temp directory only; nothing is downloaded
 * and no user directory is touched.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import {
  InferenceError,
  InputTooLongError,
  ReferenceLengthError,
  WeSepExtractor,
  loadModelPackage,
  validateAudio,
} from '../src/index.ts';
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

async function writePackage(dir: string, overrides: Partial<typeof BASE_METADATA> = {}): Promise<void> {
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

// ── Silent-truncation arm ─────────────────────────────────────────────────
test('InputTooLongError does not truncate', async (t) => {
  const dir = await makeTempDir('wesep-validation-truncate-', t);
  await writePackage(dir);
  const runtime = fakeRuntime(() => assert.fail('runtime must not be called for an over-long mixture'));
  const extractor = await WeSepExtractor.load({ modelDir: dir, runtime });

  const mixture = tone(61);
  assert.equal(mixture.length, 61 * 16_000, 'fixture mixes 61 s at 16 kHz');

  await assert.rejects(
    extractor.extract({ mixture, reference: tone(3) }),
    (error: unknown) => {
      assert.ok(error instanceof InputTooLongError, `expected InputTooLongError, got ${String(error)}`);
      assert.equal(error.code, 'INPUT_TOO_LONG');
      assert.equal(error.details['mixtureSamples'], 61 * 16_000);
      assert.equal(error.details['maxMixtureSamples'], 60 * 16_000);
      return true;
    },
  );

  assert.equal(runtime.calls, 0, 'truncating would have invoked the runtime; it must not run at all');
  assert.equal(mixture.length, 61 * 16_000, 'the input must not be sliced in place');
});

// ── No-fallback arm ──────────────────────────────────────────────────────
test('InferenceError does not fall back', async (t) => {
  const dir = await makeTempDir('wesep-validation-fallback-', t);
  await writePackage(dir);

  const boom = new Error('onnx session exploded');
  const failures: ReadonlyArray<readonly [string, (input: RuntimeInput) => RuntimeOutput | Promise<RuntimeOutput>]> = [
    [
      'runtime throws',
      () => {
        throw boom;
      },
    ],
    [
      'output too short',
      (input) => ({ audio: new Float32Array(input.mixture.length - 1) }),
    ],
    [
      'output too long',
      (input) => ({ audio: new Float32Array(input.mixture.length + 1) }),
    ],
    [
      'output contains NaN',
      (input) => {
        const audio = new Float32Array(input.mixture.length);
        audio[10] = Number.NaN;
        return { audio };
      },
    ],
    [
      'output contains Infinity',
      (input) => {
        const audio = new Float32Array(input.mixture.length);
        audio[10] = Number.POSITIVE_INFINITY;
        return { audio };
      },
    ],
    [
      'output declares a foreign sample rate',
      (input) => ({ audio: new Float32Array(input.mixture.length), sampleRate: 8_000 }),
    ],
    ['output is null', () => null as unknown as RuntimeOutput],
  ];

  for (const [label, impl] of failures) {
    const runtime = fakeRuntime(impl);
    const extractor = await WeSepExtractor.load({ modelDir: dir, runtime });
    const mixture = tone(1);
    let resolved: unknown;

    await assert.rejects(
      async () => {
        resolved = await extractor.extract({ mixture, reference: tone(3) });
      },
      (error: unknown) => {
        assert.ok(error instanceof InferenceError, `${label}: expected InferenceError, got ${String(error)}`);
        assert.equal(error.code, 'INFERENCE');
        return true;
      },
      label,
    );
    assert.equal(resolved, undefined, `${label}: extract() must never resolve with a fallback audio`);
  }
});

// ── Valid path: the runtime output is returned verbatim ───────────────────
test('valid input resolves the runtime output', async (t) => {
  const dir = await makeTempDir('wesep-validation-success-', t);
  await writePackage(dir);

  const mixture = tone(2, 220);
  const expected = mixture.map((sample) => sample * 0.5);
  const runtime = fakeRuntime((input) => ({ audio: input.mixture.map((sample) => sample * 0.5) }));
  const extractor = await WeSepExtractor.load({ modelDir: dir, runtime });

  const result = await extractor.extract({ mixture, reference: tone(3, 330) });

  assert.equal(runtime.calls, 1);
  assert.equal(result.sampleRate, 16_000);
  assert.equal(result.audio.length, mixture.length);
  assert.deepEqual(result.audio, expected, 'the extracted waveform must be the runtime output');
  assert.notEqual(result.audio, mixture, 'the result must not alias the input mixture');
});

// ── Reference window bounds are enforced, inclusive at the edges ──────────
test('configured reference window is enforced at both edges', async (t) => {
  const dir = await makeTempDir('wesep-validation-window-', t);
  await writePackage(dir);
  const runtime = fakeRuntime((input) => ({ audio: input.mixture }));
  const extractor = await WeSepExtractor.load({
    modelDir: dir,
    runtime,
    referenceMinSeconds: 2,
    referenceMaxSeconds: 4,
  });

  await assert.rejects(
    extractor.extract({ mixture: tone(1), reference: tone(5) }),
    (error: unknown) => error instanceof ReferenceLengthError && error.code === 'REFERENCE_LENGTH',
  );
  const result = await extractor.extract({ mixture: tone(1), reference: tone(4) });
  assert.equal(result.audio.length, 16_000);
});

// ── Audio validation is reachable through the public entry point ──────────
test('validateAudio copies and preserves finite audio', () => {
  const input = tone(0.25);
  const validated = validateAudio(input);
  assert.notEqual(validated, input, 'validation returns a private copy');
  assert.deepEqual(validated, input);
});

test('loadModelPackage exposes the verified identity', async (t) => {
  const dir = await makeTempDir('wesep-validation-identity-', t);
  await writePackage(dir);
  const pkg = await loadModelPackage(dir);
  assert.equal(pkg.family, 'wesep-bsrnn-ecapa');
  assert.equal(pkg.sha256['model.onnx'], sha256(MODEL_BYTES));
  assert.equal(pkg.metadata.opset, 17);
});
