/**
 * Separation-quality diagnostics (`ExtractResult.quality`).
 *
 * Two layers are asserted:
 *   1. the pure `analyzeSeparationQuality()` readings — positive/negative
 *      polarity, near-identity no-op, low-energy/attenuated output, silent input,
 *      non-finite rejection, determinism and non-mutation;
 *   2. the real `WeSepExtractor.extract()` entry with a deterministic fake
 *      runtime — the public API returns a serializable versioned `quality`
 *      object whose `targetPresence` is `unknown` by default, and the
 *      diagnostics do not change `audio`, `sampleRate`, `durationSeconds` or the
 *      raw output polarity.
 */

import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  InferenceError,
  SEPARATION_QUALITY_VERSION,
  SILENT_RMS,
  WeSepExtractor,
  analyzeSeparationQuality,
  type ExtractResult,
  type SeparationQuality,
} from '../src/index.ts';
import { stubRuntime } from './fixtures/stub-runtime.ts';

// Compile-time assertions: the public `ExtractResult` exposes the versioned
// quality structure. These fail `npm run typecheck` if the field is dropped or
// the schema loses its version.
type QualityMatchesPublicType = ExtractResult['quality'] extends SeparationQuality ? true : never;
type QualityIsVersioned = SeparationQuality['version'] extends number ? true : never;
const _qualityMatchesPublicType: QualityMatchesPublicType = true;
const _qualityIsVersioned: QualityIsVersioned = true;

const FIXTURE_DIR = fileURLToPath(new URL('./fixtures/model-pkg/', import.meta.url));
const SAMPLE_RATE = 16_000;

function tone(seconds: number, frequency: number, amplitude: number): Float32Array {
  const samples = Math.round(seconds * SAMPLE_RATE);
  const out = new Float32Array(samples);
  for (let i = 0; i < samples; i += 1) {
    out[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / SAMPLE_RATE);
  }
  return out;
}

/** A two-component mixture and its clean target component. */
function mixtureAndTarget(seconds = 1): { mixture: Float32Array; target: Float32Array } {
  const samples = Math.round(seconds * SAMPLE_RATE);
  const mixture = new Float32Array(samples);
  const target = new Float32Array(samples);
  for (let i = 0; i < samples; i += 1) {
    const t = i / SAMPLE_RATE;
    target[i] = 0.4 * Math.sin(2 * Math.PI * 220 * t);
    mixture[i] = target[i]! + 0.2 * Math.sin(2 * Math.PI * 440 * t);
  }
  return { mixture, target };
}

function scale(samples: Float32Array, gain: number): Float32Array {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    out[i] = samples[i]! * gain;
  }
  return out;
}

const near = (actual: number | null, expected: number, tolerance = 1e-6): void => {
  assert.ok(actual !== null, `expected ${expected}, got null`);
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `expected ${expected} ± ${tolerance}, got ${actual}`,
  );
};

// ── Pure readings ────────────────────────────────────────────────────────

test('quality: positive-polarity separation is not flagged as a no-op', () => {
  const { mixture, target } = mixtureAndTarget();
  const quality = analyzeSeparationQuality(mixture, target);

  assert.equal(quality.version, SEPARATION_QUALITY_VERSION);
  assert.equal(quality.targetPresence, 'unknown');
  assert.ok(quality.targetPresenceBasis.length > 0);
  assert.equal(quality.similarity.polarity, 'positive');
  assert.ok(quality.similarity.pearson !== null && quality.similarity.pearson > 0);
  assert.ok(quality.similarity.cosine !== null && quality.similarity.cosine > 0);
  assert.equal(quality.similarity.noOp, false, 'a real target component must not read as a no-op');
  assert.ok(
    quality.similarity.residualFraction !== null && quality.similarity.residualFraction > 0.3,
    'removing the interference leaves a large residual after the best-fit gain',
  );
  assert.equal(quality.attenuated, false);
  assert.equal(quality.mixtureRms > 0, true);
});

test('quality: negative-polarity near-identity output is a no-op with negative polarity', () => {
  const { mixture } = mixtureAndTarget();
  const quality = analyzeSeparationQuality(mixture, scale(mixture, -0.5));

  near(quality.similarity.pearson, -1);
  near(quality.similarity.leastSquaresGain, -0.5);
  assert.equal(quality.similarity.polarity, 'negative');
  assert.equal(quality.similarity.noOp, true, 'an inverted scaled copy is still a no-op');
  near(quality.similarity.residualFraction, 0);
  assert.equal(quality.targetPresence, 'unknown');
});

test('quality: positive near-identity output is a no-op', () => {
  const { mixture } = mixtureAndTarget();
  const quality = analyzeSeparationQuality(mixture, scale(mixture, 0.5));

  near(quality.similarity.pearson, 1);
  near(quality.similarity.leastSquaresGain, 0.5);
  assert.equal(quality.similarity.polarity, 'positive');
  assert.equal(quality.similarity.noOp, true, 'a scaled copy is not separation');
  near(quality.similarity.residualFraction, 0, 1e-9);
  assert.ok(quality.energyRatio !== null);
  near(quality.energyRatio, 0.5, 1e-6);
});

test('quality: low-energy output reads as attenuation, not separation', () => {
  const { mixture } = mixtureAndTarget();
  const quality = analyzeSeparationQuality(mixture, scale(mixture, 1e-5));

  assert.ok(quality.energyRatio !== null);
  near(quality.energyRatio, 1e-5, 1e-9);
  assert.equal(quality.attenuated, true, 'output energy far below input is overall attenuation');
  assert.equal(quality.similarity.noOp, true, 'a tiny scaled copy is still a no-op');
  assert.ok(quality.outputRms > SILENT_RMS, 'a scaled copy is quiet but not absolutely silent');
  assert.equal(quality.targetPresence, 'unknown');
});

test('quality: silent mixture/output yields null similarity and unknown presence, not a verdict', () => {
  const silent = new Float32Array(SAMPLE_RATE);
  const quality = analyzeSeparationQuality(silent, new Float32Array(SAMPLE_RATE));

  assert.equal(quality.mixtureRms, 0);
  assert.equal(quality.outputRms, 0);
  assert.equal(quality.energyRatio, null);
  assert.equal(quality.similarity.pearson, null);
  assert.equal(quality.similarity.cosine, null);
  assert.equal(quality.similarity.leastSquaresGain, null);
  assert.equal(quality.similarity.residualFraction, null);
  assert.equal(quality.similarity.polarity, 'undetermined');
  assert.equal(quality.similarity.noOp, false);
  assert.equal(quality.attenuated, false);
  assert.equal(quality.targetPresence, 'unknown');
});

test('quality: non-finite or mismatched buffers are rejected as call-shape errors', () => {
  assert.throws(() => analyzeSeparationQuality([0, Number.NaN, 0], [0, 0, 0]), TypeError);
  assert.throws(() => analyzeSeparationQuality([0, 1, 0], [0, 0]), TypeError);
  assert.throws(() => analyzeSeparationQuality([], []), TypeError);
});

test('quality: readings are deterministic and never mutate the input buffers', () => {
  const { mixture, target } = mixtureAndTarget();
  const mixtureCopy = Float32Array.from(mixture);
  const targetCopy = Float32Array.from(target);

  const first = analyzeSeparationQuality(mixture, target);
  const second = analyzeSeparationQuality(mixture, target);

  assert.deepEqual(first, second);
  assert.deepEqual(mixture, mixtureCopy, 'mixture must not be mutated');
  assert.deepEqual(target, targetCopy, 'output must not be mutated');
});

// ── Real public entry: WeSepExtractor.extract() ──────────────────────────

test('extract: attaches a serializable versioned quality object without changing raw audio', async () => {
  const { mixture } = mixtureAndTarget(1);
  const reference = tone(3, 180, 0.2);
  const runtime = stubRuntime({
    transform: (input) => {
      const out = new Float32Array(input.mixture.length);
      for (let i = 0; i < input.mixture.length; i += 1) {
        out[i] = input.mixture[i]! * 0.5;
      }
      return out;
    },
  });
  const extractor = await WeSepExtractor.load({ modelDir: FIXTURE_DIR, runtime });

  const result = await extractor.extract({ mixture, reference });
  const rawOutput = scale(mixture, 0.5);

  // Diagnostics must not change the returned audio, its format, or its polarity.
  assert.deepEqual(result.audio, rawOutput, 'quality diagnostics must not alter audio samples');
  assert.equal(result.sampleRate, SAMPLE_RATE);
  assert.equal(result.durationSeconds, mixture.length / SAMPLE_RATE);
  assert.equal(result.audio.length, mixture.length, 'output length must be unchanged');
  assert.equal(signAgreement(result.audio, rawOutput), 1, 'raw output polarity must be unchanged');

  assert.equal(result.quality.version, SEPARATION_QUALITY_VERSION);
  assert.equal(result.quality.targetPresence, 'unknown');
  assert.equal(typeof result.quality.targetPresenceBasis, 'string');
  assert.equal(result.quality.similarity.polarity, 'positive');
  assert.equal(result.quality.similarity.noOp, true, 'a 0.5× copy of the mixture is a no-op');

  // The public value is plain JSON: an API consumer can serialize it as-is.
  const wire = JSON.parse(JSON.stringify(result.quality)) as SeparationQuality;
  assert.deepEqual(wire, result.quality);
});

test('extract: a non-finite runtime output is an InferenceError, not a quality verdict', async () => {
  const { mixture } = mixtureAndTarget(1);
  const reference = tone(3, 180, 0.2);
  const runtime = stubRuntime({
    transform: (input) => {
      const out = new Float32Array(input.mixture.length);
      out[0] = Number.NaN;
      return out;
    },
  });
  const extractor = await WeSepExtractor.load({ modelDir: FIXTURE_DIR, runtime });

  await assert.rejects(
    extractor.extract({ mixture, reference }),
    (error: unknown) => error instanceof InferenceError && error.code === 'INFERENCE',
  );
});

/** Fraction of samples whose signs agree (both zero counts as agreement). */
function signAgreement(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let agree = 0;
  for (let i = 0; i < a.length; i += 1) {
    const left = Math.sign(a[i]!);
    const right = Math.sign(b[i]!);
    if (left === right) agree += 1;
  }
  return agree / a.length;
}
