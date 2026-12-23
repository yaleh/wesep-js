#!/usr/bin/env node
/**
 * Pure metric + arm-construction helpers for the P0–P3 target-absence /
 * overlap evaluation (task `gap-p0-p3-evidence-runner`).
 *
 * This module deliberately imports nothing: every function is a deterministic
 * transform over sample arrays, so `test/target-absent-evidence.test.ts` can
 * exercise the arithmetic without a model, a manifest or private audio.
 *
 * Arm vocabulary (see `run-target-absent.mjs` for the I/O side):
 *
 *   P0_C_ONLY            target (C) presented alone — retention/no-op reading.
 *   P1_B_ONLY            interferer (B) alone, enrolled target ABSENT — the
 *                        verdict is residual energy / false-keep. SI-SDRi is
 *                        never computed here: an SI-SDR against an absent
 *                        target is undefined, not a quality reading.
 *   P2_B_TO_C            B then a silence gap then C, sequentially — B
 *                        suppression, C retention, partition, gap/boundary.
 *   P3_SYNTHETIC_OVERLAP B and C summed after each is scaled to the SAME RMS —
 *                        explicitly synthetic (not the round1 corpus mixes,
 *                        which use pre-registered SNR levels).
 *
 * All arrays are treated as mono 16 kHz sample streams. Functions never mutate
 * their inputs.
 */

/** Evidence schema tag written by the runner. */
export const SCHEMA = 'wesep-target-absent/evaluation@1';

/** The four required arms, in report order. */
export const ARM_IDS = Object.freeze([
  'P0_C_ONLY',
  'P1_B_ONLY',
  'P2_B_TO_C',
  'P3_SYNTHETIC_OVERLAP',
]);

/**
 * P1 false-keep threshold on the residual RMS ratio `rms(output) / rms(input)`.
 *
 * A target-absent arm that keeps >= 10 % of the absent signal's RMS (i.e. less
 * than ~20 dB of attenuation) is recorded as a false-keep sample. This is the
 * pre-registered decision value; the observed ratio is always recorded too, so
 * a reader can re-judge at any threshold instead of trusting the verdict.
 */
export const FALSE_KEEP_ENERGY_RATIO = 0.1;

/** Gap between the B segment and the C segment in the P2 sequential arm. */
export const SEQUENTIAL_GAP_SECONDS = 0.5;

/** Default per-component RMS used by the P3 equal-RMS construction. */
export const EQUAL_RMS_LEVEL = 0.05;

/** Ceiling for the summed P3 mixture; the common RMS is lowered to respect it. */
export const EQUAL_RMS_PEAK_CEILING = 0.9;

/** Segment length of each half of the P2 sequential arm. */
export const SEQUENTIAL_SEGMENT_SECONDS = 4;

const EPSILON = 1e-12;
const HEX64 = /^[0-9a-f]{64}$/;

function asFloat32(samples, label) {
  if (samples === null || samples === undefined || typeof samples.length !== 'number') {
    throw new TypeError(`${label} must be array-like, got ${String(samples)}`);
  }
  if (samples.length === 0) {
    throw new TypeError(`${label} must not be empty`);
  }
  const copy = new Float32Array(samples.length);
  for (let index = 0; index < samples.length; index += 1) {
    const value = samples[index];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new TypeError(`${label} contains a non-finite sample at index ${index}`);
    }
    copy[index] = value;
  }
  return copy;
}

/** Root-mean-square of a sample stream. */
export function rms(samples) {
  const values = asFloat32(samples, 'rms input');
  let sum = 0;
  for (let index = 0; index < values.length; index += 1) {
    sum += values[index] * values[index];
  }
  return Math.sqrt(sum / values.length);
}

/** Total energy (sum of squares) of a sample stream. */
export function energy(samples) {
  const values = asFloat32(samples, 'energy input');
  let sum = 0;
  for (let index = 0; index < values.length; index += 1) {
    sum += values[index] * values[index];
  }
  return sum;
}

/** Signed least-squares gain `alpha` minimising `||estimate - alpha * reference||`. */
export function leastSquaresGain(estimate, reference) {
  const a = asFloat32(estimate, 'estimate');
  const b = asFloat32(reference, 'reference');
  const length = Math.min(a.length, b.length);
  let cross = 0;
  let referenceEnergy = 0;
  for (let index = 0; index < length; index += 1) {
    cross += a[index] * b[index];
    referenceEnergy += b[index] * b[index];
  }
  if (referenceEnergy <= EPSILON) {
    return null;
  }
  return cross / referenceEnergy;
}

function meanOf(values) {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

/**
 * Similarity / polarity diagnostics for two equal-purpose streams.
 *
 * `polarity` is the sign of the least-squares gain: `positive`, `negative` or
 * `zero` (either stream silent, or the fitted gain is numerically zero).
 * `noOp` marks a near-identity positive pass-through (|pearson| >= 0.99 and
 * gain within [0.9, 1.1]); a polarity-inverted pass-through is NOT a no-op.
 */
export function similarity(estimate, reference) {
  const a = asFloat32(estimate, 'estimate');
  const b = asFloat32(reference, 'reference');
  const length = Math.min(a.length, b.length);
  const meanA = meanOf(Array.from(a.subarray(0, length)));
  const meanB = meanOf(Array.from(b.subarray(0, length)));
  let dot = 0;
  let centeredDot = 0;
  let energyA = 0;
  let energyB = 0;
  let centeredA = 0;
  let centeredB = 0;
  for (let index = 0; index < length; index += 1) {
    const x = a[index];
    const y = b[index];
    dot += x * y;
    energyA += x * x;
    energyB += y * y;
    const cx = x - meanA;
    const cy = y - meanB;
    centeredDot += cx * cy;
    centeredA += cx * cx;
    centeredB += cy * cy;
  }
  const cosine = energyA > EPSILON && energyB > EPSILON ? dot / Math.sqrt(energyA * energyB) : null;
  const pearson = centeredA > EPSILON && centeredB > EPSILON ? centeredDot / Math.sqrt(centeredA * centeredB) : null;
  const gain = leastSquaresGain(a, b);
  let polarity = 'zero';
  if (gain !== null && Math.abs(gain) > EPSILON) {
    polarity = gain > 0 ? 'positive' : 'negative';
  }
  let residualFraction = null;
  if (gain !== null) {
    let residualEnergy = 0;
    let outputEnergy = 0;
    for (let index = 0; index < length; index += 1) {
      const residual = a[index] - gain * b[index];
      residualEnergy += residual * residual;
      outputEnergy += a[index] * a[index];
    }
    residualFraction = outputEnergy > EPSILON ? residualEnergy / outputEnergy : null;
  }
  const noOp =
    pearson !== null &&
    Math.abs(pearson) >= 0.99 &&
    gain !== null &&
    gain >= 0.9 &&
    gain <= 1.1;
  return { cosine, pearson, leastSquaresGain: gain, polarity, residualFraction, noOp };
}

/** Scale-invariant SI-SDR (dB) of `estimate` against `reference`. */
export function siSdrDb(estimate, reference) {
  const a = asFloat32(estimate, 'estimate');
  const b = asFloat32(reference, 'reference');
  const length = Math.min(a.length, b.length);
  let projection = 0;
  let referenceEnergy = 0;
  for (let index = 0; index < length; index += 1) {
    projection += a[index] * b[index];
    referenceEnergy += b[index] * b[index];
  }
  if (referenceEnergy <= EPSILON) {
    throw new Error('si-sdr: reference energy is zero');
  }
  const scale = projection / referenceEnergy;
  let targetEnergy = 0;
  let noiseEnergy = 0;
  for (let index = 0; index < length; index += 1) {
    const target = scale * b[index];
    const noise = a[index] - target;
    targetEnergy += target * target;
    noiseEnergy += noise * noise;
  }
  if (noiseEnergy <= EPSILON) {
    return null;
  }
  return 10 * Math.log10(targetEnergy / noiseEnergy);
}

/** SI-SDR improvement of `estimate` over `mixture`, both against `reference`. */
export function siSdrImprovementDb(estimate, mixture, reference) {
  const before = siSdrDb(mixture, reference);
  const after = siSdrDb(estimate, reference);
  if (before === null || after === null) {
    return before === null && after === null ? 0 : null;
  }
  return after - before;
}

/** 20*log10(ratio), or null when the ratio is zero/non-finite. */
export function amplitudeRatioDb(ratio) {
  if (!Number.isFinite(ratio) || ratio <= 0) return null;
  return 20 * Math.log10(ratio);
}

/**
 * P1 summary: the target is absent, so the ONLY verdicts are residual energy
 * and false-keep. `siSdriDb` is pinned to `null` on purpose; the arm never
 * computes an SI-SDR against a target that is not in the mixture.
 */
export function summarizeTargetAbsent({ output, input }) {
  const inputRms = rms(input);
  const outputRms = rms(output);
  if (inputRms <= EPSILON) {
    throw new Error('P1 target-absent input is silent; residual energy is undefined');
  }
  const residualEnergyRatio = outputRms / inputRms;
  return {
    inputRms,
    residualRms: outputRms,
    residualEnergyRatio,
    suppressionDb: amplitudeRatioDb(residualEnergyRatio),
    falseKeep: residualEnergyRatio >= FALSE_KEEP_ENERGY_RATIO,
    falseKeepThreshold: FALSE_KEEP_ENERGY_RATIO,
    outputInputSimilarity: similarity(output, input),
    siSdriDb: null,
    siSdriPolicy: 'not-computed-target-absent',
  };
}

/**
 * Build the P2 sequential arm: interferer (B), a silent gap, then target (C).
 * `partition` carries the half-open sample ranges used to score each region.
 */
export function buildSequential({
  interferer,
  target,
  sampleRate,
  seconds = SEQUENTIAL_SEGMENT_SECONDS,
  gapSeconds = SEQUENTIAL_GAP_SECONDS,
}) {
  const b = asFloat32(interferer, 'interferer');
  const c = asFloat32(target, 'target');
  const segment = Math.round(seconds * sampleRate);
  const gap = Math.round(gapSeconds * sampleRate);
  if (b.length < segment || c.length < segment) {
    throw new Error(
      `P2 needs >= ${segment} samples per component at ${sampleRate} Hz; got B=${b.length}, C=${c.length}`,
    );
  }
  const samples = new Float32Array(segment + gap + segment);
  samples.set(b.subarray(0, segment), 0);
  // gap samples stay zero
  samples.set(c.subarray(0, segment), segment + gap);
  const partition = {
    bStart: 0,
    bEnd: segment,
    gapStart: segment,
    gapEnd: segment + gap,
    cStart: segment + gap,
    cEnd: segment + gap + segment,
  };
  return {
    samples,
    partition,
    seconds: { segment: segment / sampleRate, gap: gap / sampleRate, total: samples.length / sampleRate },
    rule:
      `sequential B->C: interferer first ${segment} samples, ${gap} zero samples (${gap / sampleRate} s gap), ` +
      `target next ${segment} samples; no overlap between the two source windows.`,
  };
}

/** Energy/RMS readings per P2 partition region, plus gap/boundary readings. */
export function regionReadings(output, partition) {
  const values = asFloat32(output, 'output');
  const { bStart, bEnd, gapStart, gapEnd, cStart, cEnd } = partition;
  const slice = (start, end) => values.subarray(start, end);
  const bEnergy = energy(slice(bStart, bEnd));
  const gapEnergy = energy(slice(gapStart, gapEnd));
  const cEnergy = energy(slice(cStart, cEnd));
  const total = bEnergy + gapEnergy + cEnergy;
  const fraction = (part) => (total > EPSILON ? part / total : null);
  const bRms = Math.sqrt(bEnergy / Math.max(1, bEnd - bStart));
  const gapRms = Math.sqrt(gapEnergy / Math.max(1, gapEnd - gapStart));
  const cRms = Math.sqrt(cEnergy / Math.max(1, cEnd - cStart));
  return {
    regions: {
      b: { samples: bEnd - bStart, energy: bEnergy, rms: bRms, energyFraction: fraction(bEnergy) },
      gap: { samples: gapEnd - gapStart, energy: gapEnergy, rms: gapRms, energyFraction: fraction(gapEnergy) },
      c: { samples: cEnd - cStart, energy: cEnergy, rms: cRms, energyFraction: fraction(cEnergy) },
    },
    gapRms,
    boundary: {
      bToGapStep: bStart < bEnd ? values[bEnd - 1] - values[gapStart] : null,
      gapToCStep: gapStart < gapEnd && cStart < cEnd ? values[cStart - 1] - values[cStart] : null,
      bRmsToGapRmsDb: amplitudeRatioDb(bRms > EPSILON ? gapRms / bRms : 0),
      gapRmsToCRmsDb: amplitudeRatioDb(gapRms > EPSILON ? cRms / gapRms : null),
    },
  };
}

/** P2 summary: B suppression, C retention, partition and gap/boundary. */
export function summarizeSequential({ output, interferer, target, partition }) {
  const values = asFloat32(output, 'output');
  const b = asFloat32(interferer, 'interferer').subarray(0, partition.bEnd - partition.bStart);
  const c = asFloat32(target, 'target').subarray(0, partition.cEnd - partition.cStart);
  const outputB = values.subarray(partition.bStart, partition.bEnd);
  const outputC = values.subarray(partition.cStart, partition.cEnd);
  const inputBRms = rms(b);
  const outputBRms = rms(outputB);
  if (inputBRms <= EPSILON) {
    throw new Error('P2 interferer segment is silent; suppression is undefined');
  }
  const outputCRms = rms(outputC);
  const inputCRms = rms(c);
  return {
    bSuppressionDb: amplitudeRatioDb(inputBRms / outputBRms),
    bResidualEnergyRatio: outputBRms / inputBRms,
    cRetention: {
      inputRms: inputCRms,
      outputRms: outputCRms,
      energyRatio: inputCRms > EPSILON ? outputCRms / inputCRms : null,
      similarity: similarity(outputC, c),
      siSdrDb: inputCRms > EPSILON ? siSdrDb(outputC, c) : null,
    },
    partition: regionReadings(values, partition),
    siSdriPolicy: 'computed-per-region-retention-not-end-to-end',
  };
}

/** Scale a stream to a target RMS; returns the scaled copy and the gain used. */
export function scaleToRms(samples, targetRms) {
  const values = asFloat32(samples, 'scale input');
  if (!(targetRms > 0) || !Number.isFinite(targetRms)) {
    throw new TypeError(`targetRms must be a positive finite number, got ${String(targetRms)}`);
  }
  const sourceRms = rms(values);
  if (sourceRms <= EPSILON) {
    throw new Error('cannot scale a silent stream to a non-zero RMS');
  }
  const gain = targetRms / sourceRms;
  const scaled = new Float32Array(values.length);
  for (let index = 0; index < values.length; index += 1) {
    scaled[index] = values[index] * gain;
  }
  return { samples: scaled, gain, sourceRms, targetRms };
}

/**
 * Build the P3 synthetic equal-RMS overlap.
 *
 * Both components are scaled to the SAME RMS level, then summed sample by
 * sample. The common level is `min(targetRms, peakCeiling / (crestTarget +
 * crestInterferer))`, so the sum stays inside +/- peakCeiling without any
 * post-hoc peak normalisation (which would break the equal-RMS relation). The
 * full scaling rule (both gains, both source RMS values and the chosen level)
 * is part of the result so the evidence can never present this as a round1
 * corpus mix.
 */
export function buildEqualRmsOverlap({
  target,
  interferer,
  sampleRate,
  targetRms = EQUAL_RMS_LEVEL,
  peakCeiling = EQUAL_RMS_PEAK_CEILING,
}) {
  const c = asFloat32(target, 'target');
  const b = asFloat32(interferer, 'interferer');
  const length = Math.min(c.length, b.length);
  if (length === 0) {
    throw new Error('P3 components must have at least one sample');
  }
  const targetSlice = c.subarray(0, length);
  const interfererSlice = b.subarray(0, length);
  const targetSourceRms = rms(targetSlice);
  const interfererSourceRms = rms(interfererSlice);
  if (targetSourceRms <= EPSILON || interfererSourceRms <= EPSILON) {
    throw new Error('P3 components must both be non-silent');
  }
  let targetPeak = 0;
  let interfererPeak = 0;
  for (let index = 0; index < length; index += 1) {
    targetPeak = Math.max(targetPeak, Math.abs(targetSlice[index]));
    interfererPeak = Math.max(interfererPeak, Math.abs(interfererSlice[index]));
  }
  const crestTarget = targetPeak / targetSourceRms;
  const crestInterferer = interfererPeak / interfererSourceRms;
  const peakSafeLevel = peakCeiling / (crestTarget + crestInterferer);
  const level = Math.min(targetRms, peakSafeLevel);
  if (!(level > 0) || !Number.isFinite(level)) {
    throw new Error('P3 equal-RMS level resolved to a non-positive number');
  }
  const targetScaled = scaleToRms(targetSlice, level);
  const interfererScaled = scaleToRms(interfererSlice, level);
  const samples = new Float32Array(length);
  let peak = 0;
  for (let index = 0; index < length; index += 1) {
    const value = targetScaled.samples[index] + interfererScaled.samples[index];
    samples[index] = value;
    const magnitude = Math.abs(value);
    if (magnitude > peak) peak = magnitude;
  }
  return {
    samples,
    synthetic: true,
    sampleRate,
    samplesUsed: length,
    requestedTargetRms: targetRms,
    targetRms: level,
    peakCeiling,
    peakSafeLevel,
    rule:
      `synthetic equal-rms overlap: target scaled by ${targetScaled.gain} from rms ${targetSourceRms} and ` +
      `interferer scaled by ${interfererScaled.gain} from rms ${interfererSourceRms}, both to rms ${level} ` +
      `(requested ${targetRms}; peak-safe level ${peakSafeLevel} from crest factors ${crestTarget} and ` +
      `${crestInterferer}, ceiling ${peakCeiling}), then summed sample-by-sample; no peak normalisation and ` +
      `no round1 SNR level is used.`,
    target: { sourceRms: targetSourceRms, crest: crestTarget, gain: targetScaled.gain, rmsAfter: level },
    interferer: {
      sourceRms: interfererSourceRms,
      crest: crestInterferer,
      gain: interfererScaled.gain,
      rmsAfter: level,
    },
    mixtureRms: rms(samples),
    mixturePeak: peak,
  };
}

/**
 * P3 summary: target SI-SDRi, target retention, interference leakage and
 * polarity. The construction record (equal-RMS rule + gains) travels with it.
 */
export function summarizeSyntheticOverlap({ output, mixture, target, interferer, construction }) {
  const values = asFloat32(output, 'output');
  const reference = asFloat32(target, 'target');
  const interference = asFloat32(interferer, 'interferer');
  const againstTarget = similarity(values, reference);
  const againstInterferer = similarity(values, interference);
  const leakage = againstInterferer.cosine === null ? null : Math.abs(againstInterferer.cosine);
  return {
    synthetic: true,
    targetSiSdriDb: siSdrImprovementDb(values, mixture, reference),
    inputSiSdrDb: siSdrDb(mixture, reference),
    outputSiSdrDb: siSdrDb(values, reference),
    targetRetention: {
      similarity: againstTarget,
      energyRatio: (() => {
        const inRms = rms(reference);
        return inRms > EPSILON ? rms(values) / inRms : null;
      })(),
    },
    interferenceLeakage: {
      cosine: leakage,
      db: leakage === null || leakage === 0 ? null : 20 * Math.log10(leakage),
    },
    polarity: againstTarget.polarity,
    construction: {
      synthetic: true,
      rule: construction.rule,
      targetGain: construction.target.gain,
      interfererGain: construction.interferer.gain,
      targetSourceRms: construction.target.sourceRms,
      interfererSourceRms: construction.interferer.sourceRms,
      targetCrest: construction.target.crest,
      interfererCrest: construction.interferer.crest,
      equalRmsLevel: construction.targetRms,
      requestedEqualRmsLevel: construction.requestedTargetRms,
      peakCeiling: construction.peakCeiling,
      peakSafeLevel: construction.peakSafeLevel,
      mixtureRms: construction.mixtureRms,
      mixturePeak: construction.mixturePeak,
    },
  };
}

/** Arithmetic mean over the finite numeric values produced by `select`. */
export function mean(values) {
  const finite = values.filter((value) => typeof value === 'number' && Number.isFinite(value));
  return finite.length === 0 ? null : finite.reduce((sum, value) => sum + value, 0) / finite.length;
}

/** Count of polarity labels across per-sample similarity readings. */
export function polaritySummary(polarities) {
  const summary = { positive: 0, negative: 0, zero: 0 };
  for (const polarity of polarities) {
    if (polarity === 'positive' || polarity === 'negative' || polarity === 'zero') {
      summary[polarity] += 1;
    }
  }
  const dominant =
    summary.positive === 0 && summary.negative === 0 && summary.zero === 0
      ? null
      : summary.positive >= summary.negative && summary.positive >= summary.zero
        ? 'positive'
        : summary.negative >= summary.zero
          ? 'negative'
          : 'zero';
  return { ...summary, dominant };
}

/** Validate a declared sha256 identity string (64 lowercase hex). */
export function isSha256Hex(value) {
  return typeof value === 'string' && HEX64.test(value);
}
