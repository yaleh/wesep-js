/**
 * Audio validation for the WeSep runtime.
 *
 * The runtime contract is 16 kHz mono float32 (docs/PLAN.md §4.1/§5). Anything
 * else is rejected with `InvalidAudioError` — there is no resampling and no
 * silent coercion. Out-of-range values are still legal (they are clamped by the
 * consumer when writing WAV), but NaN/Infinity are not.
 */

import { InvalidAudioError } from './errors.ts';

/** Fixed sample rate of every WeSep model supported by this library. */
export const WESEP_SAMPLE_RATE = 16_000;
/** Fixed channel count (mono) of every WeSep model supported by this library. */
export const WESEP_CHANNELS = 1;

export interface ValidateAudioOptions {
  /** Declared sample rate of the buffer; defaults to 16 kHz. */
  sampleRate?: number;
  /** Declared channel count of the buffer; defaults to mono. */
  channels?: number;
  /** Field name used in messages/context, e.g. `mixture` or `reference`. */
  label?: string;
}

/**
 * Validate a sample buffer and return a private Float32 copy.
 *
 * Throws {@link InvalidAudioError} when the buffer is absent, not array-like,
 * empty, non-finite, or declared with a format other than 16 kHz mono.
 */
export function validateAudio(
  samples: ArrayLike<number> | null | undefined,
  options: ValidateAudioOptions = {},
): Float32Array {
  const label = options.label ?? 'audio';
  const sampleRate = options.sampleRate ?? WESEP_SAMPLE_RATE;
  const channels = options.channels ?? WESEP_CHANNELS;

  if (sampleRate !== WESEP_SAMPLE_RATE) {
    throw new InvalidAudioError(
      `${label} must be ${WESEP_SAMPLE_RATE} Hz, got sampleRate=${String(sampleRate)}`,
      { details: { label, expectedSampleRate: WESEP_SAMPLE_RATE, sampleRate } },
    );
  }
  if (channels !== WESEP_CHANNELS) {
    throw new InvalidAudioError(
      `${label} must be mono, got channels=${String(channels)}`,
      { details: { label, expectedChannels: WESEP_CHANNELS, channels } },
    );
  }
  if (samples === null || samples === undefined || typeof (samples as ArrayLike<number>).length !== 'number') {
    throw new InvalidAudioError(`${label} must be an array-like of finite samples, got ${describe(samples)}`, {
      details: { label, kind: describe(samples) },
    });
  }

  const length = samples.length;
  if (length === 0) {
    throw new InvalidAudioError(`${label} must not be empty (0 samples at ${WESEP_SAMPLE_RATE} Hz)`, {
      details: { label, length },
    });
  }

  const copy = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const value = samples[i];
    if (value === undefined || typeof value !== 'number' || !Number.isFinite(value)) {
      throw new InvalidAudioError(
        `${label} contains a non-finite sample at index ${i} (${String(value)})`,
        { details: { label, index: i, value: value === undefined ? 'undefined' : String(value) } },
      );
    }
    copy[i] = value;
  }
  return copy;
}

/** Seconds covered by `sampleCount` samples at 16 kHz. */
export function durationSeconds(sampleCount: number): number {
  return sampleCount / WESEP_SAMPLE_RATE;
}

function describe(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  return typeof value;
}
