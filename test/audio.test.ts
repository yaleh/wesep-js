/**
 * Audio conversion, format validation and length-contract tests
 * (docs/PLAN.md §4.1/§5): Float32 <-> PCM16 <-> WAV, 16 kHz mono enforcement,
 * NaN/Infinity/empty rejection, metadata-driven length contract, and
 * zero-padding alignment that never truncates.
 *
 * Every length bound is read from metadata through `resolveLengthContract`;
 * a model that declares a different `maxInputSeconds` is proven to change the
 * accepted mixture length.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  alignToLength,
  assertMixtureLength,
  assertReferenceLength,
  decodeWav,
  durationSeconds,
  encodeWav,
  float32ToPcm16,
  pcm16ToFloat32,
  resolveLengthContract,
  validateAudio,
  WESEP_SAMPLE_RATE,
} from '../src/audio.ts';
import { InputTooLongError, InvalidAudioError, ReferenceLengthError } from '../src/errors.ts';

const METADATA_CONTRACT = {
  referenceMinSeconds: 3,
  referenceMaxSeconds: 10,
  maxInputSeconds: 60,
} as const;

function tone(seconds: number, frequency = 220, amplitude = 0.25): Float32Array {
  const samples = Math.round(seconds * WESEP_SAMPLE_RATE);
  const out = new Float32Array(samples);
  for (let i = 0; i < samples; i += 1) {
    out[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / WESEP_SAMPLE_RATE);
  }
  return out;
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

// ── Length contract comes from metadata ───────────────────────────────────
test('length contract is resolved from metadata, not a hard-coded bound', () => {
  const contract = resolveLengthContract(METADATA_CONTRACT);
  assert.deepEqual(contract, {
    referenceMinSeconds: 3,
    referenceMaxSeconds: 10,
    maxInputSeconds: 60,
  });

  // 61 s is over the fixture metadata's cap...
  const sixtyOneSeconds = 61 * WESEP_SAMPLE_RATE;
  assert.throws(
    () => assertMixtureLength(sixtyOneSeconds, contract),
    (error: unknown) => {
      assert.ok(error instanceof InputTooLongError, `expected InputTooLongError, got ${String(error)}`);
      assert.equal(error.code, 'INPUT_TOO_LONG');
      assert.equal(error.details['mixtureSamples'], sixtyOneSeconds);
      assert.equal(error.details['maxMixtureSamples'], 60 * WESEP_SAMPLE_RATE);
      return true;
    },
  );

  // ...but a model whose metadata declares 90 s accepts it, proving the bound
  // tracks metadata instead of a literal 60.
  const longer = resolveLengthContract({ ...METADATA_CONTRACT, maxInputSeconds: 90 });
  assert.equal(longer.maxInputSeconds, 90);
  assert.doesNotThrow(() => assertMixtureLength(sixtyOneSeconds, longer));
  assert.throws(
    () => assertMixtureLength(91 * WESEP_SAMPLE_RATE, longer),
    (error: unknown) => error instanceof InputTooLongError && error.code === 'INPUT_TOO_LONG',
  );

  const overridden = resolveLengthContract(METADATA_CONTRACT, { maxInputSeconds: 120 });
  assert.equal(overridden.maxInputSeconds, 120);
  assert.equal(overridden.referenceMinSeconds, 3, 'unspecified overrides keep the metadata values');
});

test('reference window is inclusive at both edges and rejects 2 s / 11 s', () => {
  const contract = resolveLengthContract(METADATA_CONTRACT);
  assert.doesNotThrow(() => assertReferenceLength(3, contract));
  assert.doesNotThrow(() => assertReferenceLength(10, contract));

  for (const seconds of [2, 2.999, 10.001, 11]) {
    assert.throws(
      () => assertReferenceLength(seconds, contract),
      (error: unknown) => {
        assert.ok(error instanceof ReferenceLengthError, `expected ReferenceLengthError, got ${String(error)}`);
        assert.equal(error.code, 'REFERENCE_LENGTH');
        assert.equal(error.details['referenceSeconds'], seconds);
        assert.equal(error.details['referenceMinSeconds'], 3);
        assert.equal(error.details['referenceMaxSeconds'], 10);
        return true;
      },
    );
  }

  assert.throws(
    () => resolveLengthContract({ ...METADATA_CONTRACT, referenceMinSeconds: 11 }),
    (error: unknown) => error instanceof ReferenceLengthError && error.code === 'REFERENCE_LENGTH',
  );
  assert.throws(
    () => resolveLengthContract({ ...METADATA_CONTRACT, maxInputSeconds: 0 }),
    (error: unknown) => error instanceof InputTooLongError && error.code === 'INPUT_TOO_LONG',
  );
});

// ── Invalid audio: 44.1 kHz, stereo, NaN, empty ───────────────────────────
test('InvalidAudioError: 44.1 kHz, stereo, NaN and empty audio are rejected', () => {
  assert.throws(
    () => validateAudio(tone(0.05), { sampleRate: 44_100, label: 'mixture' }),
    (error: unknown) => {
      assert.ok(error instanceof InvalidAudioError, `expected InvalidAudioError, got ${String(error)}`);
      assert.equal(error.code, 'INVALID_AUDIO');
      assert.equal(error.details['sampleRate'], 44_100);
      return true;
    },
  );
  assert.throws(
    () => validateAudio(tone(0.05), { channels: 2, label: 'reference' }),
    (error: unknown) => {
      assert.ok(error instanceof InvalidAudioError, `expected InvalidAudioError, got ${String(error)}`);
      assert.equal(error.code, 'INVALID_AUDIO');
      assert.equal(error.details['channels'], 2);
      return true;
    },
  );
  const withNaN = tone(0.05);
  withNaN[3] = Number.NaN;
  assert.throws(
    () => validateAudio(withNaN, { label: 'mixture' }),
    (error: unknown) => {
      assert.ok(error instanceof InvalidAudioError, `expected InvalidAudioError, got ${String(error)}`);
      assert.equal(error.code, 'INVALID_AUDIO');
      assert.equal(error.details['index'], 3);
      return true;
    },
  );
  assert.throws(
    () => validateAudio(new Float32Array(0), { label: 'mixture' }),
    (error: unknown) => {
      assert.ok(error instanceof InvalidAudioError, `expected InvalidAudioError, got ${String(error)}`);
      assert.equal(error.code, 'INVALID_AUDIO');
      assert.equal(error.details['length'], 0);
      return true;
    },
  );
});

// ── Float32 / PCM16 conversion ───────────────────────────────────────────
test('float32ToPcm16 clamps out-of-range samples and quantizes', () => {
  const pcm = float32ToPcm16(new Float32Array([-2, -1, -0.5, 0, 0.5, 1, 2]));
  assert.deepEqual(Array.from(pcm), [-32_768, -32_768, -16_384, 0, 16_384, 32_767, 32_767]);

  const roundTrip = pcm16ToFloat32(float32ToPcm16(new Float32Array([-1, -0.5, -0.25, 0, 0.25, 0.5])));
  assert.deepEqual(Array.from(roundTrip), [-1, -0.5, -0.25, 0, 0.25, 0.5]);

  assert.throws(
    () => float32ToPcm16(new Float32Array([0, Number.POSITIVE_INFINITY])),
    (error: unknown) => error instanceof InvalidAudioError && error.code === 'INVALID_AUDIO',
  );
});

test('pcm16ToFloat32 rejects non-integer and out-of-range values', () => {
  assert.throws(
    () => pcm16ToFloat32([0, 40_000]),
    (error: unknown) => {
      assert.ok(error instanceof InvalidAudioError, `expected InvalidAudioError, got ${String(error)}`);
      assert.equal(error.details['index'], 1);
      return true;
    },
  );
  assert.throws(
    () => pcm16ToFloat32([0, 0.5]),
    (error: unknown) => error instanceof InvalidAudioError && error.code === 'INVALID_AUDIO',
  );
  assert.throws(
    () => pcm16ToFloat32([]),
    (error: unknown) => error instanceof InvalidAudioError && error.code === 'INVALID_AUDIO',
  );
});

// ── WAV encode / decode ─────────────────────────────────────────────────
test('encodeWav produces a canonical 16 kHz mono PCM WAV that decodes back', () => {
  const samples = new Float32Array([-0.5, -0.25, 0, 0.25, 0.5]);
  const wav = encodeWav(samples);

  assert.equal(ascii(wav, 0, 4), 'RIFF');
  assert.equal(ascii(wav, 8, 4), 'WAVE');
  assert.equal(ascii(wav, 12, 4), 'fmt ');
  assert.equal(ascii(wav, 36, 4), 'data');
  assert.equal(wav.byteLength, 44 + samples.length * 2);
  const view = new DataView(wav.buffer);
  assert.equal(view.getUint32(24, true), WESEP_SAMPLE_RATE);
  assert.equal(view.getUint16(22, true), 1);

  const decoded = decodeWav(wav);
  assert.equal(decoded.sampleRate, WESEP_SAMPLE_RATE);
  assert.equal(decoded.channels, 1);
  assert.deepEqual(Array.from(decoded.samples), [-0.5, -0.25, 0, 0.25, 0.5]);
});

test('decodeWav accepts 32-bit IEEE float WAVs and rejects non-finite float samples', () => {
  const samples = [-0.75, -0.5, 0, 0.5, 0.75];
  const dataBytes = samples.length * 4;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  const asciiAt = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  asciiAt(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  asciiAt(8, 'WAVE');
  asciiAt(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 3, true); // IEEE float
  view.setUint16(22, 1, true);
  view.setUint32(24, WESEP_SAMPLE_RATE, true);
  view.setUint32(28, WESEP_SAMPLE_RATE * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 32, true);
  asciiAt(36, 'data');
  view.setUint32(40, dataBytes, true);
  samples.forEach((value, index) => view.setFloat32(44 + index * 4, value, true));

  assert.deepEqual(Array.from(decodeWav(bytes).samples), samples);

  view.setFloat32(44 + 2 * 4, Number.NaN, true);
  assert.throws(
    () => decodeWav(bytes),
    (error: unknown) => error instanceof InvalidAudioError && error.code === 'INVALID_AUDIO',
  );
});

test('decodeWav rejects non-WAV, truncated, foreign-format and empty inputs', () => {
  assert.throws(
    () => decodeWav(new Uint8Array([0x52, 0x49, 0x46, 0x46])),
    (error: unknown) => error instanceof InvalidAudioError && error.code === 'INVALID_AUDIO',
  );
  assert.throws(
    () => decodeWav(new TextEncoder().encode('this is definitely not a wav file')),
    (error: unknown) => {
      assert.ok(error instanceof InvalidAudioError, `expected InvalidAudioError, got ${String(error)}`);
      assert.equal(error.code, 'INVALID_AUDIO');
      return true;
    },
  );

  const wav = encodeWav(new Float32Array([0.1, 0.2, 0.3, 0.4]));
  assert.throws(
    () => decodeWav(wav.subarray(0, wav.byteLength - 3)),
    (error: unknown) => {
      assert.ok(error instanceof InvalidAudioError, `expected InvalidAudioError, got ${String(error)}`);
      assert.match(error.message, /overruns/);
      return true;
    },
  );

  const foreignRate = wav.slice();
  new DataView(foreignRate.buffer).setUint32(24, 44_100, true);
  assert.throws(
    () => decodeWav(foreignRate),
    (error: unknown) => {
      assert.ok(error instanceof InvalidAudioError, `expected InvalidAudioError, got ${String(error)}`);
      assert.equal(error.details['sampleRate'], 44_100);
      return true;
    },
  );

  const stereo = wav.slice();
  const stereoView = new DataView(stereo.buffer);
  stereoView.setUint16(22, 2, true);
  stereoView.setUint32(28, WESEP_SAMPLE_RATE * 2 * 2, true);
  stereoView.setUint16(32, 4, true);
  assert.throws(
    () => decodeWav(stereo),
    (error: unknown) => {
      assert.ok(error instanceof InvalidAudioError, `expected InvalidAudioError, got ${String(error)}`);
      assert.equal(error.details['channels'], 2);
      return true;
    },
  );

  const emptyData = wav.slice(0, 44);
  new DataView(emptyData.buffer).setUint32(40, 0, true);
  assert.throws(
    () => decodeWav(emptyData),
    (error: unknown) => {
      assert.ok(error instanceof InvalidAudioError, `expected InvalidAudioError, got ${String(error)}`);
      assert.match(error.message, /empty data chunk/);
      return true;
    },
  );

  const partialFrame = wav.slice(0, 44 + 3);
  new DataView(partialFrame.buffer).setUint32(40, 3, true);
  assert.throws(
    () => decodeWav(partialFrame),
    (error: unknown) => error instanceof InvalidAudioError && error.code === 'INVALID_AUDIO',
  );

  assert.throws(
    () => encodeWav(tone(0.05), { sampleRate: 8_000 }),
    (error: unknown) => error instanceof InvalidAudioError && error.code === 'INVALID_AUDIO',
  );
});

// ── Length alignment never truncates ────────────────────────────────────
test('alignToLength zero-pads short buffers and refuses to truncate', () => {
  const short = new Float32Array([0.1, 0.2, 0.3]);
  const aligned = alignToLength(short, 6);
  assert.equal(aligned.length, 6);
  assert.deepEqual(aligned, new Float32Array([0.1, 0.2, 0.3, 0, 0, 0]));

  const exact = alignToLength(short, 3);
  assert.deepEqual(exact, short);
  assert.notEqual(exact, short, 'alignment returns a private copy');

  assert.throws(
    () => alignToLength(short, 2),
    (error: unknown) => {
      assert.ok(error instanceof InvalidAudioError, `expected InvalidAudioError, got ${String(error)}`);
      assert.equal(error.details['reason'], 'would-truncate');
      assert.equal(error.details['sourceSamples'], 3);
      assert.equal(error.details['targetLength'], 2);
      return true;
    },
  );
});

test('durationSeconds converts samples at the fixed 16 kHz rate', () => {
  assert.equal(durationSeconds(WESEP_SAMPLE_RATE), 1);
  assert.equal(durationSeconds(WESEP_SAMPLE_RATE * 61), 61);
  assert.equal(durationSeconds(0), 0);
});
