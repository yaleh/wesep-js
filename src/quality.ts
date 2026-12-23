/**
 * Separation-quality diagnostics for `WeSepExtractor.extract()`.
 *
 * These readings describe *what the extractor actually produced* relative to the
 * input mixture. They are **diagnostic evidence**, not a separation verdict:
 *
 *   - output/input similarity (signed Pearson/cosine correlation and the
 *     least-squares gain) — including a explicit no-op reading for an output
 *     that is merely a scaled copy of the mixture (`residualFraction`, `noOp`),
 *   - the polarity of the output relative to the mixture,
 *   - output energy versus input energy (`energyRatio`, `attenuated`), which is
 *     how "overall attenuation" is distinguished from real separation,
 *   - a `targetPresence` state of `present | absent | unknown`.
 *
 * This library ships **no calibrated target-presence evaluator**. An amplitude,
 * energy, or single-threshold rule cannot decide whether the target speaker was
 * present, so the default path always reports `targetPresence: 'unknown'` — it
 * does **not** silently ask the extractor to claim presence or absence. An
 * embedder may plug in a calibrated {@link PresenceEvaluator}; without one the
 * state stays `unknown`.
 *
 * The analysis is a pure, total function over validated finite buffers of equal
 * length: it never mutates its inputs, never touches the raw audio that is
 * returned to the caller, and is deterministic for a given input. The result is
 * a plain, versioned, JSON-serializable object.
 */

/** Version of the quality-diagnostics schema below. */
export const SEPARATION_QUALITY_VERSION = 1;

/**
 * RMS at or below this value is treated as absolute silence. Any real signal is
 * far above it; this only separates "no signal at all" from "very quiet".
 */
export const SILENT_RMS = 1e-12;

/**
 * Default threshold for {@link SeparationQuality.attenuated}: an output RMS below
 * this fraction of the input RMS is "overall attenuation", not separation.
 */
export const ATTENUATION_RATIO = 1e-3;

/**
 * Default threshold for {@link SimilarityReading.noOp}: a residual energy
 * fraction at or below this value means the output is (numerically) a scaled
 * copy of the mixture, i.e. no separation happened.
 */
export const NO_OP_RESIDUAL_FRACTION = 1e-3;

/** |Pearson correlation| at or below this is reported as `undetermined` polarity. */
export const POLARITY_EPS = 1e-9;

/**
 * Polarity of the extracted output relative to the input mixture. `positive`
 * means the output follows the mixture sign, `negative` means it is inverted,
 * and `undetermined` means the correlation is null or effectively zero.
 */
export type OutputPolarity = 'positive' | 'negative' | 'undetermined';

/**
 * Target-presence state. `present` / `absent` are only meaningful when a
 * calibrated evaluator produced them; the default path always yields `unknown`,
 * which means "not judged", never "absent".
 */
export type TargetPresence = 'present' | 'absent' | 'unknown';

/** Signed, scale-invariant output/input similarity readings. */
export interface SimilarityReading {
  /** Pearson correlation in `[-1, 1]`, or `null` when either buffer is silent. */
  readonly pearson: number | null;
  /** Cosine similarity in `[-1, 1]` (scale-invariant), or `null` when either buffer is silent. */
  readonly cosine: number | null;
  /** Polarity derived from {@link SimilarityReading.pearson}. */
  readonly polarity: OutputPolarity;
  /** Least-squares gain `g` with `output ≈ g * mixture`, or `null` when the mixture is silent. */
  readonly leastSquaresGain: number | null;
  /**
   * Relative residual energy after subtracting the best-fit gain, in `[0, 1]`:
   * `‖output - g·mixture‖ / ‖output‖`. Near zero means the output is a scaled
   * copy of the mixture (no separation). `null` when the mixture is silent.
   */
  readonly residualFraction: number | null;
  /** True when the output is a scaled copy of the mixture (no real separation). */
  readonly noOp: boolean;
}

/**
 * Everything the diagnostics know before a presence verdict is attached. This is
 * the shape handed to a {@link PresenceEvaluator}.
 */
export interface SeparationEvidence {
  /** Version of the quality-diagnostics schema. */
  readonly version: number;
  /** Signed output/input similarity readings. */
  readonly similarity: SimilarityReading;
  /** `outputRms / mixtureRms`, or `null` when the mixture is silent. */
  readonly energyRatio: number | null;
  /** RMS of the extracted output. */
  readonly outputRms: number;
  /** RMS of the input mixture. */
  readonly mixtureRms: number;
  /** True when the output energy is a negligible fraction of the mixture. */
  readonly attenuated: boolean;
}

/** A calibrated presence verdict produced by a {@link PresenceEvaluator}. */
export interface PresenceEvaluation {
  readonly state: TargetPresence;
  /** Why the evaluator reached this state (recorded verbatim in the result). */
  readonly basis: string;
}

/**
 * A caller-supplied, calibrated target-presence evaluator. Return `null` to fall
 * back to `unknown`. This library ships none: presence cannot be inferred from
 * amplitude or a single similarity threshold, so embedders must calibrate one
 * against their own data before claiming `present` / `absent`.
 */
export type PresenceEvaluator = (evidence: SeparationEvidence) => PresenceEvaluation | null;

/** Options for {@link analyzeSeparationQuality}. */
export interface QualityOptions {
  /**
   * Optional calibrated presence evaluator. When absent — the default, and the
   * only path used by `extract()` — `targetPresence` is `'unknown'`.
   */
  readonly presenceEvaluator?: PresenceEvaluator;
}

/** Full versioned separation-quality diagnostics attached to `ExtractResult`. */
export interface SeparationQuality extends SeparationEvidence {
  /** Target-presence state; `'unknown'` unless a calibrated evaluator runs. */
  readonly targetPresence: TargetPresence;
  /** Machine-readable reason for {@link SeparationQuality.targetPresence}. */
  readonly targetPresenceBasis: string;
}

/** Basis recorded when no calibrated evaluator is available. */
export const DEFAULT_PRESENCE_BASIS =
  'no calibrated target-presence evaluator is bundled; amplitude and similarity ' +
  'readings are evidence only, so presence is unknown (not absent)';

/**
 * Compute separation-quality diagnostics from a validated mixture and output.
 *
 * `mixture` and `output` must be finite, non-empty, array-like buffers of the
 * same length (the extractor guarantees this after validation). This function
 * never mutates or returns the raw audio; it only returns the serializable
 * diagnostics object.
 *
 * Throws `TypeError` for a call-shape violation (non-array-like, empty, unequal
 * length, or a non-finite sample). The extractor only calls it with validated
 * data, so it cannot turn a real inference failure into a different error class.
 */
export function analyzeSeparationQuality(
  mixture: ArrayLike<number>,
  output: ArrayLike<number>,
  options: QualityOptions = {},
): SeparationQuality {
  const input = readBuffer(mixture, 'mixture');
  const extracted = readBuffer(output, 'output');
  if (input.length !== extracted.length) {
    throw new TypeError(
      `mixture and output must have the same length, got ${input.length} and ${extracted.length}`,
    );
  }

  return evaluate(readBufferStats(input, extracted), options);
}

interface BufferStats {
  readonly similarity: SimilarityReading;
  readonly energyRatio: number | null;
  readonly outputRms: number;
  readonly mixtureRms: number;
  readonly attenuated: boolean;
}

function evaluate(stats: BufferStats, options: QualityOptions): SeparationQuality {
  const evidence: SeparationEvidence = {
    version: SEPARATION_QUALITY_VERSION,
    similarity: stats.similarity,
    energyRatio: stats.energyRatio,
    outputRms: stats.outputRms,
    mixtureRms: stats.mixtureRms,
    attenuated: stats.attenuated,
  };
  const evaluation = options.presenceEvaluator?.(evidence) ?? null;
  return {
    ...evidence,
    targetPresence: evaluation?.state ?? 'unknown',
    targetPresenceBasis: evaluation?.basis ?? DEFAULT_PRESENCE_BASIS,
  };
}

function readBuffer(samples: ArrayLike<number>, label: string): Float64Array {
  if (
    samples === null ||
    samples === undefined ||
    typeof (samples as ArrayLike<number>).length !== 'number'
  ) {
    throw new TypeError(`${label} must be an array-like of finite samples`);
  }
  const length = samples.length;
  if (length === 0) {
    throw new TypeError(`${label} must not be empty`);
  }
  const copy = new Float64Array(length);
  for (let i = 0; i < length; i += 1) {
    const value = samples[i];
    if (value === undefined || typeof value !== 'number' || !Number.isFinite(value)) {
      throw new TypeError(
        `${label} contains a non-finite sample at index ${i} (${String(value)})`,
      );
    }
    copy[i] = value;
  }
  return copy;
}

function readBufferStats(mixture: Float64Array, output: Float64Array): BufferStats {
  const length = mixture.length;
  let sumMixture = 0;
  let sumOutput = 0;
  let mixtureSquares = 0;
  let outputSquares = 0;
  let crossProduct = 0;
  for (let i = 0; i < length; i += 1) {
    const m = mixture[i]!;
    const y = output[i]!;
    sumMixture += m;
    sumOutput += y;
    mixtureSquares += m * m;
    outputSquares += y * y;
    crossProduct += m * y;
  }

  const mixtureMean = sumMixture / length;
  const outputMean = sumOutput / length;
  let covariance = 0;
  let mixtureVariance = 0;
  let outputVariance = 0;
  for (let i = 0; i < length; i += 1) {
    const dm = mixture[i]! - mixtureMean;
    const dy = output[i]! - outputMean;
    covariance += dm * dy;
    mixtureVariance += dm * dm;
    outputVariance += dy * dy;
  }

  const mixtureRms = Math.sqrt(mixtureSquares / length);
  const outputRms = Math.sqrt(outputSquares / length);
  const mixtureSilent = mixtureRms <= SILENT_RMS;
  const outputSilent = outputRms <= SILENT_RMS;

  const pearson =
    mixtureVariance > 0 && outputVariance > 0
      ? clamp(covariance / Math.sqrt(mixtureVariance * outputVariance), -1, 1)
      : null;
  const cosine =
    mixtureSquares > 0 && outputSquares > 0
      ? clamp(crossProduct / Math.sqrt(mixtureSquares * outputSquares), -1, 1)
      : null;
  const leastSquaresGain = mixtureSquares > 0 ? crossProduct / mixtureSquares : null;

  const residualFraction =
    leastSquaresGain === null
      ? null
      : residualFractionOf(mixture, output, leastSquaresGain, outputSquares);

  const polarity: OutputPolarity =
    pearson === null
      ? 'undetermined'
      : pearson > POLARITY_EPS
        ? 'positive'
        : pearson < -POLARITY_EPS
          ? 'negative'
          : 'undetermined';

  const noOp =
    !outputSilent && residualFraction !== null && residualFraction <= NO_OP_RESIDUAL_FRACTION;

  const energyRatio = mixtureSilent ? null : outputRms / mixtureRms;
  const attenuated = energyRatio !== null && energyRatio < ATTENUATION_RATIO;

  return {
    similarity: { pearson, cosine, polarity, leastSquaresGain, residualFraction, noOp },
    energyRatio,
    outputRms,
    mixtureRms,
    attenuated,
  };
}

function residualFractionOf(
  mixture: Float64Array,
  output: Float64Array,
  gain: number,
  outputSquares: number,
): number | null {
  if (outputSquares <= 0) {
    return null;
  }
  let residualSquares = 0;
  for (let i = 0; i < mixture.length; i += 1) {
    const residual = output[i]! - gain * mixture[i]!;
    residualSquares += residual * residual;
  }
  return Math.sqrt(residualSquares / outputSquares);
}

function clamp(value: number, low: number, high: number): number {
  return value < low ? low : value > high ? high : value;
}
