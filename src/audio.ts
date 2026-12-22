/**
 * Audio conversion and validation for the WeSep runtime.
 *
 * The runtime contract is 16 kHz mono float32 (docs/PLAN.md §4.1/§5). Anything
 * else is rejected with `InvalidAudioError` — there is no resampling and no
 * silent coercion. Out-of-range values are still legal (they are clamped by
 * {@link float32ToPcm16} when writing WAV), but NaN/Infinity are not.
 *
 * The length contract (`referenceMinSeconds`, `referenceMaxSeconds`,
 * `maxInputSeconds`) is read from model metadata through
 * {@link resolveLengthContract}; no bound is hard-coded here. Over-long
 * mixtures are rejected, never truncated.
 */

import { InputTooLongError, InvalidAudioError, ReferenceLengthError } from './errors.ts';

/** Fixed sample rate of every WeSep model supported by this library. */
export const WESEP_SAMPLE_RATE = 16_000;
/** Fixed channel count (mono) of every WeSep model supported by this library. */
export const WESEP_CHANNELS = 1;
/** Bytes per 16-bit PCM sample. */
const PCM16_BYTES = 2;
/** Bytes per 32-bit float sample. */
const FLOAT32_BYTES = 4;
/** Size of the canonical PCM WAV header emitted by {@link encodeWav}. */
const WAV_HEADER_BYTES = 44;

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

// ── Length contract (read from model metadata) ───────────────────────────

/**
 * The reference/mixture length contract. Every field originates from verified
 * model metadata (`metadata.json`), optionally overridden by the caller —
 * never from a hard-coded assumption about the model.
 */
export interface LengthContract {
  /** Inclusive lower bound for the reference, in seconds. */
  readonly referenceMinSeconds: number;
  /** Inclusive upper bound for the reference, in seconds. */
  readonly referenceMaxSeconds: number;
  /** Exclusive upper bound for the mixture, in seconds. */
  readonly maxInputSeconds: number;
}

/** The metadata subset the length contract is read from. */
export interface LengthContractSource {
  readonly referenceMinSeconds: number;
  readonly referenceMaxSeconds: number;
  readonly maxInputSeconds: number;
}

/** Optional per-call overrides, mirroring `WeSepExtractor.load` options. */
export interface LengthContractOverrides {
  readonly referenceMinSeconds?: number;
  readonly referenceMaxSeconds?: number;
  readonly maxInputSeconds?: number;
}

/**
 * Resolve the effective length contract from model metadata plus overrides.
 *
 * Throws {@link ReferenceLengthError} for an empty/invalid reference window and
 * {@link InputTooLongError} for a non-positive `maxInputSeconds`; a metadata
 * file that cannot express a contract is a fail-closed condition.
 */
export function resolveLengthContract(
  source: LengthContractSource,
  overrides: LengthContractOverrides = {},
): LengthContract {
  const contract: LengthContract = {
    referenceMinSeconds: overrides.referenceMinSeconds ?? source.referenceMinSeconds,
    referenceMaxSeconds: overrides.referenceMaxSeconds ?? source.referenceMaxSeconds,
    maxInputSeconds: overrides.maxInputSeconds ?? source.maxInputSeconds,
  };

  if (
    typeof contract.referenceMinSeconds !== 'number' ||
    typeof contract.referenceMaxSeconds !== 'number' ||
    !Number.isFinite(contract.referenceMinSeconds) ||
    !Number.isFinite(contract.referenceMaxSeconds) ||
    contract.referenceMinSeconds < 0
  ) {
    throw new ReferenceLengthError(
      `reference window from metadata is invalid: ` +
        `[${String(contract.referenceMinSeconds ?? source.referenceMinSeconds)}, ` +
        `${String(contract.referenceMaxSeconds ?? source.referenceMaxSeconds)}] s`,
      { details: { ...contract } },
    );
  }
  if (contract.referenceMinSeconds > contract.referenceMaxSeconds) {
    throw new ReferenceLengthError(
      `configured reference window is empty: [${contract.referenceMinSeconds}, ${contract.referenceMaxSeconds}] s`,
      { details: { ...contract } },
    );
  }
  if (
    typeof contract.maxInputSeconds !== 'number' ||
    !Number.isFinite(contract.maxInputSeconds) ||
    !(contract.maxInputSeconds > 0)
  ) {
    throw new InputTooLongError(
      `maxInputSeconds from metadata must be a positive number, got ${String(contract.maxInputSeconds)}`,
      { details: { maxInputSeconds: contract.maxInputSeconds as number } },
    );
  }
  return contract;
}

/**
 * Enforce the inclusive reference window.
 *
 * Throws {@link InvalidAudioError} for a non-finite duration (a data error) and
 * {@link ReferenceLengthError} when the duration is outside the contract.
 */
export function assertReferenceLength(
  referenceSeconds: number,
  contract: LengthContract,
  options: { readonly label?: string } = {},
): void {
  const label = options.label ?? 'reference';
  if (!Number.isFinite(referenceSeconds) || referenceSeconds < 0) {
    throw new InvalidAudioError(`${label} duration must be a finite, non-negative number of seconds`, {
      details: { label, referenceSeconds },
    });
  }
  if (referenceSeconds < contract.referenceMinSeconds || referenceSeconds > contract.referenceMaxSeconds) {
    throw new ReferenceLengthError(
      `${label} is ${formatSeconds(referenceSeconds)} s; must be within ` +
        `[${contract.referenceMinSeconds}, ${contract.referenceMaxSeconds}] s`,
      {
        details: {
          label,
          referenceSeconds,
          referenceSamples: Math.round(referenceSeconds * WESEP_SAMPLE_RATE),
          referenceMinSeconds: contract.referenceMinSeconds,
          referenceMaxSeconds: contract.referenceMaxSeconds,
        },
      },
    );
  }
}

/**
 * Enforce the mixture cap (`maxInputSeconds`). The bound is exclusive: a
 * mixture whose duration equals the cap is accepted; anything longer is
 * rejected with {@link InputTooLongError} and is never sliced.
 */
export function assertMixtureLength(
  mixtureSamples: number,
  contract: LengthContract,
  options: { readonly label?: string } = {},
): void {
  const label = options.label ?? 'mixture';
  if (!Number.isInteger(mixtureSamples) || mixtureSamples < 0) {
    throw new InvalidAudioError(`${label} sample count must be a non-negative integer`, {
      details: { label, mixtureSamples },
    });
  }
  const maxMixtureSamples = Math.floor(contract.maxInputSeconds * WESEP_SAMPLE_RATE);
  if (mixtureSamples > maxMixtureSamples) {
    throw new InputTooLongError(
      `${label} is ${formatSeconds(durationSeconds(mixtureSamples))} s (${mixtureSamples} samples); ` +
        `maxInputSeconds=${contract.maxInputSeconds} (${maxMixtureSamples} samples). ` +
        `Slicing is the caller's responsibility; this library never truncates.`,
      {
        details: {
          label,
          mixtureSeconds: durationSeconds(mixtureSamples),
          mixtureSamples,
          maxInputSeconds: contract.maxInputSeconds,
          maxMixtureSamples,
        },
      },
    );
  }
}

// ── Float32 / PCM conversion ─────────────────────────────────────────────

/**
 * Convert validated float samples to signed 16-bit PCM.
 *
 * Out-of-range values are clamped to `[-1, 1]` (the documented caller-side
 * gain/clamp rule), then scaled: negative values by 2^15 and positive values by
 * 2^15 - 1. NaN/Infinity are rejected before clamping — they are data errors,
 * not loud samples.
 */
export function float32ToPcm16(
  samples: ArrayLike<number>,
  options: { readonly label?: string } = {},
): Int16Array {
  const label = options.label ?? 'audio';
  const floatSamples = validateAudio(samples, { label });
  const pcm = new Int16Array(floatSamples.length);
  for (let i = 0; i < floatSamples.length; i += 1) {
    const value = floatSamples[i]!;
    const clamped = value <= -1 ? -1 : value >= 1 ? 1 : value;
    pcm[i] = Math.round(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff);
  }
  return pcm;
}

/**
 * Convert signed 16-bit PCM to float samples.
 *
 * Every value is divided by 2^15 (the conventional PCM scale), so `-32768`
 * maps to `-1` and `32767` maps to `0.999969…`. Values that do not fit a signed
 * 16-bit integer are rejected rather than silently wrapped.
 */
export function pcm16ToFloat32(
  pcm: ArrayLike<number> | null | undefined,
  options: { readonly label?: string } = {},
): Float32Array {
  const label = options.label ?? 'pcm';
  if (pcm === null || pcm === undefined || typeof (pcm as ArrayLike<number>).length !== 'number') {
    throw new InvalidAudioError(`${label} must be an array-like of 16-bit integers, got ${describe(pcm)}`, {
      details: { label, kind: describe(pcm) },
    });
  }
  if (pcm.length === 0) {
    throw new InvalidAudioError(`${label} must not be empty (0 PCM samples)`, { details: { label, length: 0 } });
  }
  const samples = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i += 1) {
    const value = pcm[i];
    if (value === undefined || !Number.isInteger(value) || value < -0x8000 || value > 0x7fff) {
      throw new InvalidAudioError(
        `${label} contains a value outside the signed 16-bit range at index ${i} (${String(value)})`,
        { details: { label, index: i, value: value === undefined ? 'undefined' : String(value) } },
      );
    }
    samples[i] = value / 0x8000;
  }
  return samples;
}

// ── WAV encoding / decoding ──────────────────────────────────────────────

/** Decoded 16 kHz mono WAV audio. */
export interface WavAudio {
  readonly sampleRate: number;
  readonly channels: number;
  readonly samples: Float32Array;
}

/**
 * Encode validated 16 kHz mono float samples as a canonical 16-bit PCM WAV
 * (44-byte RIFF header + little-endian samples). Non-16 kHz / non-mono input
 * is rejected with {@link InvalidAudioError}; no resampling is attempted.
 */
export function encodeWav(
  samples: ArrayLike<number> | null | undefined,
  options: ValidateAudioOptions = {},
): Uint8Array {
  const label = options.label ?? 'audio';
  const sampleRate = options.sampleRate ?? WESEP_SAMPLE_RATE;
  const channels = options.channels ?? WESEP_CHANNELS;
  const floatSamples = validateAudio(samples, { label, sampleRate, channels });
  const pcm = float32ToPcm16(floatSamples, { label });

  const dataBytes = pcm.length * PCM16_BYTES;
  const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataBytes);
  const view = new DataView(buffer);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, WAV_HEADER_BYTES - 8 + dataBytes, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM format chunk size
  view.setUint16(20, 1, true); // format 1 = PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * PCM16_BYTES, true); // byte rate
  view.setUint16(32, channels * PCM16_BYTES, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < pcm.length; i += 1) {
    view.setInt16(WAV_HEADER_BYTES + i * PCM16_BYTES, pcm[i]!, true);
  }
  return new Uint8Array(buffer);
}

/**
 * Decode a WAV file to 16 kHz mono float samples.
 *
 * Accepts canonical RIFF chunks with either 16-bit PCM (format 1) or 32-bit
 * IEEE float (format 3). Any other encoding, a foreign sample rate/channel
 * count, a truncated file, or an empty data chunk is rejected with
 * {@link InvalidAudioError} — decoding never guesses.
 */
export function decodeWav(
  bytes: Uint8Array,
  options: { readonly label?: string } = {},
): WavAudio {
  const label = options.label ?? 'wav';
  if (!(bytes instanceof Uint8Array)) {
    throw new InvalidAudioError(`${label} must be a Uint8Array, got ${describe(bytes)}`, {
      details: { label, kind: describe(bytes) },
    });
  }
  if (bytes.byteLength < 12) {
    throw new InvalidAudioError(`${label} is too short to be a RIFF/WAVE file (${bytes.byteLength} bytes)`, {
      details: { label, byteLength: bytes.byteLength },
    });
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (readAscii(view, 0, 4) !== 'RIFF' || readAscii(view, 8, 4) !== 'WAVE') {
    throw new InvalidAudioError(`${label} is not a RIFF/WAVE file`, { details: { label } });
  }

  let format: WavFormat | null = null;
  let data: { readonly offset: number; readonly length: number } | null = null;
  let offset = 12;
  while (offset + 8 <= view.byteLength) {
    const id = readAscii(view, offset, 4);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (body + size > view.byteLength) {
      throw new InvalidAudioError(
        `${label} chunk ${JSON.stringify(id)} overruns the file (${size} bytes at ${body}, file is ${view.byteLength} bytes)`,
        { details: { label, chunk: id, chunkBytes: size, bodyOffset: body, byteLength: view.byteLength } },
      );
    }
    if (id === 'fmt ' && format === null) {
      format = parseWavFormat(view, body, size, label);
    } else if (id === 'data' && data === null) {
      data = { offset: body, length: size };
    }
    // Chunks are word-aligned; odd-sized payloads carry one pad byte.
    offset = body + size + (size % 2);
  }

  if (format === null) {
    throw new InvalidAudioError(`${label} has no fmt chunk`, { details: { label } });
  }
  if (data === null) {
    throw new InvalidAudioError(`${label} has no data chunk`, { details: { label } });
  }
  const fmt: WavFormat = format;
  const payload = data;
  if (fmt.sampleRate !== WESEP_SAMPLE_RATE) {
    throw new InvalidAudioError(
      `${label} is ${fmt.sampleRate} Hz; WeSep requires ${WESEP_SAMPLE_RATE} Hz`,
      { details: { label, sampleRate: fmt.sampleRate, expectedSampleRate: WESEP_SAMPLE_RATE } },
    );
  }
  if (fmt.channels !== WESEP_CHANNELS) {
    throw new InvalidAudioError(
      `${label} has ${fmt.channels} channels; WeSep requires mono`,
      { details: { label, channels: fmt.channels, expectedChannels: WESEP_CHANNELS } },
    );
  }
  if (payload.length === 0) {
    throw new InvalidAudioError(`${label} has an empty data chunk`, { details: { label } });
  }
  if (payload.length % fmt.blockAlign !== 0) {
    throw new InvalidAudioError(
      `${label} data chunk (${payload.length} bytes) is not a whole number of ${fmt.blockAlign}-byte frames`,
      { details: { label, dataBytes: payload.length, frameBytes: fmt.blockAlign } },
    );
  }

  let samples: Float32Array;
  if (fmt.audioFormat === 1 && fmt.bitsPerSample === 16) {
    samples = readPcm16(view, payload.offset, payload.length);
  } else if (fmt.audioFormat === 3 && fmt.bitsPerSample === 32) {
    samples = readFloat32(view, payload.offset, payload.length, label);
  } else {
    throw new InvalidAudioError(
      `${label} uses unsupported WAV encoding (format ${fmt.audioFormat}, ${fmt.bitsPerSample} bits); ` +
        `supported: PCM 16-bit, IEEE float 32-bit`,
      { details: { label, audioFormat: fmt.audioFormat, bitsPerSample: fmt.bitsPerSample } },
    );
  }

  return { sampleRate: WESEP_SAMPLE_RATE, channels: WESEP_CHANNELS, samples };
}

interface WavFormat {
  readonly audioFormat: number;
  readonly channels: number;
  readonly sampleRate: number;
  readonly byteRate: number;
  readonly blockAlign: number;
  readonly bitsPerSample: number;
}

function parseWavFormat(view: DataView, body: number, size: number, label: string): WavFormat {
  if (size < 16) {
    throw new InvalidAudioError(`${label} fmt chunk is only ${size} bytes (need at least 16)`, {
      details: { label, fmtBytes: size },
    });
  }
  const format: WavFormat = {
    audioFormat: view.getUint16(body, true),
    channels: view.getUint16(body + 2, true),
    sampleRate: view.getUint32(body + 4, true),
    byteRate: view.getUint32(body + 8, true),
    blockAlign: view.getUint16(body + 12, true),
    bitsPerSample: view.getUint16(body + 14, true),
  };
  const expectedFrameBytes = format.channels * (format.bitsPerSample / 8);
  if (
    format.blockAlign !== expectedFrameBytes ||
    format.byteRate !== format.sampleRate * format.blockAlign ||
    expectedFrameBytes <= 0
  ) {
    throw new InvalidAudioError(
      `${label} fmt chunk is self-inconsistent (channels=${format.channels}, ` +
        `sampleRate=${format.sampleRate}, blockAlign=${format.blockAlign}, bits=${format.bitsPerSample})`,
      { details: { label, ...format } },
    );
  }
  return format;
}

function readPcm16(view: DataView, offset: number, length: number): Float32Array {
  const samples = new Float32Array(length / PCM16_BYTES);
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] = view.getInt16(offset + i * PCM16_BYTES, true) / 0x8000;
  }
  return samples;
}

function readFloat32(view: DataView, offset: number, length: number, label: string): Float32Array {
  const samples = new Float32Array(length / FLOAT32_BYTES);
  for (let i = 0; i < samples.length; i += 1) {
    const value = view.getFloat32(offset + i * FLOAT32_BYTES, true);
    if (!Number.isFinite(value)) {
      throw new InvalidAudioError(`${label} contains a non-finite float sample at index ${i} (${String(value)})`, {
        details: { label, index: i, value: String(value) },
      });
    }
    samples[i] = value;
  }
  return samples;
}

// ── Length alignment ─────────────────────────────────────────────────────

/**
 * Align a validated buffer to `targetLength` by zero-padding a short buffer
 * (the upstream ISTFT tail semantics). A buffer that is already longer is
 * rejected with {@link InvalidAudioError}: this library never truncates.
 */
export function alignToLength(
  samples: ArrayLike<number> | null | undefined,
  targetLength: number,
  options: { readonly label?: string } = {},
): Float32Array {
  const label = options.label ?? 'audio';
  if (!Number.isInteger(targetLength) || targetLength <= 0) {
    throw new InvalidAudioError(`${label} target length must be a positive integer`, {
      details: { label, targetLength },
    });
  }
  const source = validateAudio(samples, { label });
  if (source.length > targetLength) {
    throw new InvalidAudioError(
      `${label} has ${source.length} samples but the target length is ${targetLength}; refusing to truncate`,
      { details: { label, sourceSamples: source.length, targetLength, reason: 'would-truncate' } },
    );
  }
  if (source.length === targetLength) {
    return source;
  }
  const aligned = new Float32Array(targetLength);
  aligned.set(source);
  return aligned;
}

// ── Internal helpers ─────────────────────────────────────────────────────

function formatSeconds(seconds: number): string {
  return Number.isFinite(seconds) ? seconds.toFixed(3) : String(seconds);
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function readAscii(view: DataView, offset: number, length: number): string {
  let text = '';
  for (let i = 0; i < length; i += 1) {
    text += String.fromCharCode(view.getUint8(offset + i));
  }
  return text;
}

function describe(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  return typeof value;
}
