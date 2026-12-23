/**
 * Unit contracts for the P0–P3 target-absence / overlap evidence runner
 * (task `gap-p0-p3-evidence-runner`).
 *
 * These tests exercise the pure arithmetic in
 * `tools/evidence/target_absent.mjs` only: no model, no manifest, no private
 * audio. The evidence runner's real-model run is recorded separately in
 * `evidence/cli/target-absent-evaluation.json`.
 *
 * Coverage required by the task's first Acceptance Criterion:
 *   - P1 target-absent never reports SI-SDRi (it reports residual energy /
 *     false-keep instead);
 *   - P2 partition (B / gap / C) readings;
 *   - P3 equal-RMS overlap construction is recorded as synthetic;
 *   - polarity is a first-class field on similarity readings.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

interface SimilarityReading {
  readonly cosine: number | null;
  readonly pearson: number | null;
  readonly leastSquaresGain: number | null;
  readonly polarity: 'positive' | 'negative' | 'zero';
  readonly residualFraction: number | null;
  readonly noOp: boolean;
}

interface Partition {
  readonly bStart: number;
  readonly bEnd: number;
  readonly gapStart: number;
  readonly gapEnd: number;
  readonly cStart: number;
  readonly cEnd: number;
}

interface TargetAbsentReading {
  readonly inputRms: number;
  readonly residualRms: number;
  readonly residualEnergyRatio: number;
  readonly suppressionDb: number | null;
  readonly falseKeep: boolean;
  readonly falseKeepThreshold: number;
  readonly outputInputSimilarity: SimilarityReading;
  readonly siSdriDb: null;
  readonly siSdriPolicy: string;
}

interface RegionReading {
  readonly regions: {
    readonly b: { readonly samples: number; readonly energy: number; readonly rms: number; readonly energyFraction: number | null };
    readonly gap: { readonly samples: number; readonly energy: number; readonly rms: number; readonly energyFraction: number | null };
    readonly c: { readonly samples: number; readonly energy: number; readonly rms: number; readonly energyFraction: number | null };
  };
  readonly gapRms: number;
  readonly boundary: {
    readonly bToGapStep: number | null;
    readonly gapToCStep: number | null;
    readonly bRmsToGapRmsDb: number | null;
    readonly gapRmsToCRmsDb: number | null;
  };
}

interface SequentialArm {
  readonly samples: Float32Array;
  readonly partition: Partition;
  readonly seconds: { readonly segment: number; readonly gap: number; readonly total: number };
  readonly rule: string;
}

interface SequentialReading {
  readonly bSuppressionDb: number | null;
  readonly bResidualEnergyRatio: number;
  readonly cRetention: {
    readonly inputRms: number;
    readonly outputRms: number;
    readonly energyRatio: number | null;
    readonly similarity: SimilarityReading;
    readonly siSdrDb: number | null;
  };
  readonly partition: RegionReading;
  readonly siSdriPolicy: string;
}

interface EqualRmsOverlap {
  readonly samples: Float32Array;
  readonly synthetic: true;
  readonly sampleRate: number;
  readonly samplesUsed: number;
  readonly targetRms: number;
  readonly rule: string;
  readonly target: { readonly sourceRms: number; readonly gain: number; readonly rmsAfter: number };
  readonly interferer: { readonly sourceRms: number; readonly gain: number; readonly rmsAfter: number };
  readonly mixtureRms: number;
  readonly mixturePeak: number;
}

interface SyntheticReading {
  readonly synthetic: true;
  readonly targetSiSdriDb: number | null;
  readonly inputSiSdrDb: number | null;
  readonly outputSiSdrDb: number | null;
  readonly targetRetention: {
    readonly similarity: SimilarityReading;
    readonly energyRatio: number | null;
  };
  readonly interferenceLeakage: { readonly cosine: number | null; readonly db: number | null };
  readonly polarity: 'positive' | 'negative' | 'zero';
  readonly construction: {
    readonly synthetic: true;
    readonly rule: string;
    readonly targetGain: number;
    readonly interfererGain: number;
    readonly equalRmsLevel: number;
  };
}

interface TargetAbsentModule {
  readonly ARM_IDS: readonly string[];
  readonly SCHEMA: string;
  readonly FALSE_KEEP_ENERGY_RATIO: number;
  rms(samples: ArrayLike<number>): number;
  similarity(estimate: ArrayLike<number>, reference: ArrayLike<number>): SimilarityReading;
  siSdrDb(estimate: ArrayLike<number>, reference: ArrayLike<number>): number | null;
  summarizeTargetAbsent(options: { output: Float32Array; input: Float32Array }): TargetAbsentReading;
  buildSequential(options: {
    interferer: ArrayLike<number>;
    target: ArrayLike<number>;
    sampleRate: number;
    seconds?: number;
    gapSeconds?: number;
  }): SequentialArm;
  regionReadings(output: Float32Array, partition: Partition): RegionReading;
  summarizeSequential(options: {
    output: Float32Array;
    interferer: ArrayLike<number>;
    target: ArrayLike<number>;
    partition: Partition;
  }): SequentialReading;
  buildEqualRmsOverlap(options: {
    target: ArrayLike<number>;
    interferer: ArrayLike<number>;
    sampleRate: number;
    targetRms?: number;
  }): EqualRmsOverlap;
  summarizeSyntheticOverlap(options: {
    output: Float32Array;
    mixture: Float32Array;
    target: ArrayLike<number>;
    interferer: ArrayLike<number>;
    construction: EqualRmsOverlap;
  }): SyntheticReading;
  polaritySummary(polarities: readonly string[]): { positive: number; negative: number; zero: number; dominant: string | null };
}

// The module under test is plain ESM (.mjs) outside the TypeScript program.
// A non-literal specifier keeps `tsc` from trying to resolve it, while runtime
// (tsx / Node type stripping) resolves it relative to this test file.
const modulePath: string = '../tools/evidence/target_absent.mjs';
const targetAbsent = (await import(modulePath)) as TargetAbsentModule;

function fill(length: number, value: number): Float32Array {
  return new Float32Array(length).fill(value);
}

function alternating(length: number, amplitude: number): Float32Array {
  const samples = new Float32Array(length);
  for (let index = 0; index < length; index += 1) {
    samples[index] = index % 2 === 0 ? amplitude : -amplitude;
  }
  return samples;
}

const closeTo = (actual: number | null, expected: number, tolerance = 1e-6): boolean =>
  actual !== null && Math.abs(actual - expected) <= tolerance;

test('the four required arms are declared in P0..P3 order', () => {
  assert.deepEqual([...targetAbsent.ARM_IDS], [
    'P0_C_ONLY',
    'P1_B_ONLY',
    'P2_B_TO_C',
    'P3_SYNTHETIC_OVERLAP',
  ]);
});

test('similarity exposes polarity: positive, negative and zero', () => {
  const reference = alternating(64, 0.2);

  const positive = targetAbsent.similarity(Float32Array.from(reference, (value) => value * 2), reference);
  assert.equal(positive.polarity, 'positive');
  assert.ok(closeTo(positive.leastSquaresGain, 2));
  assert.equal(positive.noOp, false, 'a 2x pass-through is not a no-op');

  const inverted = Float32Array.from(reference, (value) => -value);
  const negative = targetAbsent.similarity(inverted, reference);
  assert.equal(negative.polarity, 'negative');
  assert.ok(closeTo(negative.pearson, -1));
  assert.equal(negative.noOp, false, 'a polarity-inverted pass-through must not be called a no-op');

  const identity = targetAbsent.similarity(Float32Array.from(reference), reference);
  assert.equal(identity.polarity, 'positive');
  assert.equal(identity.noOp, true, 'a true identity pass-through is a no-op');

  const silent = targetAbsent.similarity(new Float32Array(64), reference);
  assert.equal(silent.polarity, 'zero');
  assert.equal(silent.cosine, null);
  assert.equal(silent.pearson, null);
});

test('P1 target-absent reports residual energy / false-keep and NEVER SI-SDRi', () => {
  const input = alternating(128, 0.3);

  const suppressed = targetAbsent.summarizeTargetAbsent({
    output: Float32Array.from(input, (value) => value * 0.05),
    input,
  });
  assert.ok(closeTo(suppressed.residualEnergyRatio, 0.05));
  assert.ok(closeTo(suppressed.suppressionDb, 20 * Math.log10(0.05)));
  assert.equal(suppressed.falseKeep, false, 'a 0.05 residual ratio is below the 0.1 false-keep bar');
  assert.equal(suppressed.falseKeepThreshold, targetAbsent.FALSE_KEEP_ENERGY_RATIO);

  const leaked = targetAbsent.summarizeTargetAbsent({
    output: Float32Array.from(input, (value) => value * 0.5),
    input,
  });
  assert.ok(closeTo(leaked.residualEnergyRatio, 0.5));
  assert.equal(leaked.falseKeep, true, 'keeping half of the absent signal is a false keep');

  for (const reading of [suppressed, leaked]) {
    assert.equal(reading.siSdriDb, null, 'P1 must not report an SI-SDRi number');
    assert.equal(reading.siSdriPolicy, 'not-computed-target-absent');
    assert.equal(
      Object.values(reading).some((value) => typeof value === 'number' && value > 90),
      false,
      'no SI-SDRi-shaped large reading may sneak into the P1 record',
    );
  }
});

test('P2 sequential construction and B/gap/C partition readings', () => {
  const sampleRate = 100;
  const interferer = fill(200, 0.5);
  const target = fill(200, 0.2);
  const arm = targetAbsent.buildSequential({
    interferer,
    target,
    sampleRate,
    seconds: 1,
    gapSeconds: 0.5,
  });

  assert.equal(arm.samples.length, 250, '1 s B + 0.5 s gap + 1 s C at 100 Hz');
  assert.deepEqual(
    { ...arm.partition },
    { bStart: 0, bEnd: 100, gapStart: 100, gapEnd: 150, cStart: 150, cEnd: 250 },
  );
  assert.ok(closeTo(arm.seconds.segment, 1));
  assert.ok(closeTo(arm.seconds.gap, 0.5));
  assert.match(arm.rule, /sequential B->C/);
  assert.ok(closeTo(arm.samples[0]!, 0.5));
  assert.ok(closeTo(arm.samples[124]!, 0), 'the gap is silent');
  assert.ok(closeTo(arm.samples[200]!, 0.2));

  const readings = targetAbsent.regionReadings(arm.samples, arm.partition);
  assert.ok(closeTo(readings.regions.b.energy, 100 * 0.25));
  assert.ok(closeTo(readings.regions.gap.energy, 0));
  assert.ok(closeTo(readings.regions.c.energy, 100 * 0.04));
  assert.ok(closeTo(readings.regions.b.energyFraction, 25 / 29));
  assert.ok(closeTo(readings.regions.gap.energyFraction, 0));
  assert.ok(closeTo(readings.regions.c.energyFraction, 4 / 29));
  assert.ok(closeTo(readings.boundary.bToGapStep, 0.5), 'B->gap boundary step is recorded');
  assert.ok(closeTo(readings.boundary.gapToCStep, -0.2), 'gap->C boundary step is recorded');

  // Now score a synthetic "model output" on non-constant signals (a constant
  // region has no defined Pearson correlation): B attenuated 10x, C kept at 0.5x.
  const scoredArm = targetAbsent.buildSequential({
    interferer: alternating(200, 0.5),
    target: alternating(200, 0.2),
    sampleRate,
    seconds: 1,
    gapSeconds: 0.5,
  });
  const output = Float32Array.from(scoredArm.samples);
  for (let index = scoredArm.partition.bStart; index < scoredArm.partition.bEnd; index += 1) output[index] = (output[index] ?? 0) * 0.1;
  for (let index = scoredArm.partition.cStart; index < scoredArm.partition.cEnd; index += 1) output[index] = (output[index] ?? 0) * 0.5;

  const summary = targetAbsent.summarizeSequential({
    output,
    interferer: alternating(200, 0.5),
    target: alternating(200, 0.2),
    partition: scoredArm.partition,
  });
  assert.ok(closeTo(summary.bSuppressionDb, 20), '10x B attenuation is 20 dB suppression');
  assert.ok(closeTo(summary.bResidualEnergyRatio, 0.1));
  assert.ok(closeTo(summary.cRetention.energyRatio, 0.5));
  assert.ok(closeTo(summary.cRetention.similarity.pearson, 1));
  assert.equal(summary.cRetention.similarity.polarity, 'positive');
  assert.equal(summary.partition.regions.gap.energy, 0);

  // A silent interferer makes B suppression undefined: refused, not guessed.
  assert.throws(
    () =>
      targetAbsent.summarizeSequential({
        output,
        interferer: new Float32Array(200),
        target: alternating(200, 0.2),
        partition: scoredArm.partition,
      }),
    /interferer segment is silent/,
  );
});

test('P3 equal-RMS overlap scales both components to the same RMS and is synthetic', () => {
  const sampleRate = 100;
  const target = alternating(200, 0.02); // rms 0.02
  const interferer = alternating(200, 0.5); // rms 0.5
  const equalRmsLevel = 0.1;
  const overlap = targetAbsent.buildEqualRmsOverlap({ target, interferer, sampleRate, targetRms: equalRmsLevel });

  assert.equal(overlap.synthetic, true);
  assert.match(overlap.rule, /synthetic equal-rms overlap/);
  assert.match(overlap.rule, /no round1 SNR level/);
  assert.ok(closeTo(overlap.target.gain, equalRmsLevel / 0.02));
  assert.ok(closeTo(overlap.interferer.gain, equalRmsLevel / 0.5));
  assert.ok(closeTo(overlap.target.rmsAfter, equalRmsLevel));
  assert.ok(closeTo(overlap.interferer.rmsAfter, equalRmsLevel));
  assert.ok(overlap.mixturePeak <= 0.9 + 1e-6, 'the peak ceiling keeps the synthetic sum representable');

  // Each scaled component really carries the same RMS.
  const scaledTarget = Float32Array.from(target, (value) => value * overlap.target.gain);
  const scaledInterferer = Float32Array.from(interferer, (value) => value * overlap.interferer.gain);
  assert.ok(closeTo(targetAbsent.rms(scaledTarget), equalRmsLevel));
  assert.ok(closeTo(targetAbsent.rms(scaledInterferer), equalRmsLevel));

  // Orthogonal-ish components: their sum has the expected RMS.
  const quadratureTarget = Float32Array.from({ length: 200 }, (_, index) => (index % 4 < 2 ? 0.02 : -0.02));
  const quadratureInterferer = Float32Array.from({ length: 200 }, (_, index) => (index % 4 === 0 || index % 4 === 3 ? 0.5 : -0.5));
  assert.ok(closeTo(targetAbsent.rms(quadratureTarget), 0.02));
  assert.ok(closeTo(targetAbsent.rms(quadratureInterferer), 0.5));
  const orthogonal = targetAbsent.buildEqualRmsOverlap({
    target: quadratureTarget,
    interferer: quadratureInterferer,
    sampleRate,
    targetRms: equalRmsLevel,
  });
  assert.ok(
    closeTo(orthogonal.mixtureRms, Math.SQRT2 * equalRmsLevel, 1e-5),
    'two equal-RMS uncorrelated signals sum to sqrt(2) times that RMS',
  );
  assert.ok(orthogonal.mixturePeak <= 0.9 + 1e-6);

  const summary = targetAbsent.summarizeSyntheticOverlap({
    output: overlap.samples,
    mixture: overlap.samples,
    target,
    interferer,
    construction: overlap,
  });
  assert.equal(summary.synthetic, true);
  assert.ok(closeTo(summary.targetSiSdriDb, 0), 'an unchanged pass-through has zero SI-SDRi');
  assert.equal(summary.construction.synthetic, true);
  assert.equal(summary.construction.rule, overlap.rule);
  assert.ok(closeTo(summary.construction.targetGain, overlap.target.gain));
  assert.ok(closeTo(summary.construction.interfererGain, overlap.interferer.gain));
  assert.ok(['positive', 'negative', 'zero'].includes(summary.polarity));
  assert.equal(summary.polarity, 'positive');
});

test('polaritySummary counts each label and reports a dominant value', () => {
  assert.deepEqual(targetAbsent.polaritySummary(['negative', 'negative', 'positive', 'zero']), {
    positive: 1,
    negative: 2,
    zero: 1,
    dominant: 'negative',
  });
  assert.equal(targetAbsent.polaritySummary([]).dominant, null);
});
