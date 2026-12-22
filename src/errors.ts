/**
 * Structured, fail-closed error taxonomy — docs/PLAN.md §5.
 *
 * Exactly six mutually exclusive error classes, discriminated by a stable
 * `code`. Code names are copied verbatim from docs/PLAN.md §4.2/§5; there is
 * deliberately no seventh class.
 *
 *   ModelIntegrityError    package missing / hash mismatch / invalid metadata
 *   UnsupportedModelError  family outside the WeSep supported range
 *   InvalidAudioError      sample rate / channels / empty audio / non-finite value
 *   ReferenceLengthError   reference shorter than the minimum or longer than the maximum
 *   InputTooLongError      mixture longer than maxInputSeconds
 *   InferenceError         inference failure (including output length / non-finite output)
 *
 * Fail-closed contract: callers catch these and decide whether to fail open.
 * The library itself never truncates, never swallows, and never falls back to
 * the original mixture.
 */

/** Stable discriminator values; each class owns exactly one. */
export type WeSepErrorCode =
  | 'MODEL_INTEGRITY'
  | 'UNSUPPORTED_MODEL'
  | 'INVALID_AUDIO'
  | 'REFERENCE_LENGTH'
  | 'INPUT_TOO_LONG'
  | 'INFERENCE';

export interface WeSepErrorOptions {
  /** Underlying failure (preserved verbatim on `Error.cause`). */
  cause?: unknown;
  /** Machine-readable context (paths, lengths, hashes, …) for triage. */
  details?: Record<string, unknown>;
}

/** Base class for every error this library throws. */
export abstract class WeSepError extends Error {
  /** Stable, class-specific discriminator. */
  abstract readonly code: WeSepErrorCode;

  /** Reproducible context (paths, expected/actual values, hashes). */
  readonly details: Readonly<Record<string, unknown>>;

  constructor(message: string, options: WeSepErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = new.target.name;
    this.details = Object.freeze({ ...options.details });
    // Keep `instanceof` working when the target is transpiled down.
    Object.setPrototypeOf(this, new.target.prototype);
  }

  toJSON(): { name: string; code: WeSepErrorCode; message: string; details: Record<string, unknown> } {
    return { name: this.name, code: this.code, message: this.message, details: { ...this.details } };
  }
}

/** The model package is missing, incomplete, corrupted, or self-inconsistent. */
export class ModelIntegrityError extends WeSepError {
  override readonly code = 'MODEL_INTEGRITY' as const;
}

/** The package declares a model family (or audio format) outside the supported range. */
export class UnsupportedModelError extends WeSepError {
  override readonly code = 'UNSUPPORTED_MODEL' as const;
}

/** Audio is not 16 kHz mono, is empty, or contains a non-finite sample. */
export class InvalidAudioError extends WeSepError {
  override readonly code = 'INVALID_AUDIO' as const;
}

/** Reference audio falls outside `[referenceMinSeconds, referenceMaxSeconds]`. */
export class ReferenceLengthError extends WeSepError {
  override readonly code = 'REFERENCE_LENGTH' as const;
}

/** Mixture exceeds `maxInputSeconds`; it is rejected, never truncated. */
export class InputTooLongError extends WeSepError {
  override readonly code = 'INPUT_TOO_LONG' as const;
}

/** The runtime failed or produced unusable output; no audio fallback is returned. */
export class InferenceError extends WeSepError {
  override readonly code = 'INFERENCE' as const;
}

/** Narrowing helper for callers that must branch on the taxonomy. */
export function isWeSepError(value: unknown): value is WeSepError {
  return value instanceof WeSepError;
}
