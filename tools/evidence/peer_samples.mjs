#!/usr/bin/env node
/**
 * Shared helpers for verifying `wesep-js` against the consumer-confirmed
 * `voice-tse-round1` sample set (task `wesep-validate-peer-samples`).
 *
 * The authority for every reading here is the peer manifest plus the artifacts
 * on disk — nothing is hard-coded from a previous run:
 *
 *   manifest        /home/yale/.local/share/claudecodeui/voice-tse-round1/manifest.json
 *                   sha256 e89dff7e648908c69140dbea68e3eeebd2955151d717417a2ed0ac2a0b603b54
 *   mixtures        `audio/mix/<target>__snr<N>.wav` (never a full source file)
 *   references      3 s enrollment WAVs under `audio/enrollment/` (cross-recording
 *                   targets only; same-recording targets are out of the required scope)
 *   python side     /home/yale/.local/share/claudecodeui/voice-tse-model-compare/same-corpus-v1/wesep/
 *                   `signals/<id>.npy` (float32 raw, output_norm:false),
 *                   `outputs/<id>.wav` (listening artifact, peak-normalised), `samples/<id>.json`
 *
 * Comparison contract (mirrors the task's Proposal step 5):
 *   - `maxAbsDiff` is measured on the 16-bit PCM grid: the CLI/demo WAV's stored
 *     PCM codes vs the python raw signal quantised with the SAME canonical rule
 *     `src/audio.ts` uses (negative ×0x8000, positive ×0x7fff, rounded, clamped).
 *     Both sides are therefore 16-bit PCM and the threshold is 1 LSB.
 *   - `dequantizedMaxAbsDiff` is the strict numeric reading (our WAV decoded back
 *     to float vs python's float32 raw, expressed in LSB units). 16-bit
 *     quantisation alone contributes up to 0.5 LSB; that floor is disclosed and
 *     never mixed into the PCM-grid number.
 *   - The python `outputs/<id>.wav` listening artifact is peak-normalised to 0.9
 *     by the python harness. Its scale relative to the raw signal is measured
 *     (`listeningScaleToRaw`) and reported, so a raw-vs-listening comparison is
 *     never presented as byte parity.
 */

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { decodeWav, WESEP_SAMPLE_RATE } from '../../src/audio.ts';

/** Repository root, resolved from this module's location (never `process.cwd()`). */
export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** Peer-confirmed manifest: identity is pinned by sha256, not by path length. */
export const PEER_MANIFEST_PATH = '/home/yale/.local/share/claudecodeui/voice-tse-round1/manifest.json';
export const PEER_MANIFEST_SHA256 = 'e89dff7e648908c69140dbea68e3eeebd2955151d717417a2ed0ac2a0b603b54';
export const PEER_MANIFEST_SAMPLE_RATE = 16000;
export const PEER_MANIFEST_TARGETS = 5;
export const PEER_MANIFEST_MIXTURES = 20;
export const PEER_MANIFEST_CROSS_TARGETS = 2;

/** Python WeSep run the peer produced on the same sample set. */
export const PEER_PYTHON_ROOT = '/home/yale/.local/share/claudecodeui/voice-tse-model-compare/same-corpus-v1/wesep';

/** Private output root for every audio artifact this task writes (0700/0600). */
export const PEER_OUTPUT_ROOT = '/home/yale/.local/share/claudecodeui/voice-tse-cli-demo';

/** One 16-bit PCM quantisation step, in the normalised float domain. */
export const PCM16_SCALE = 0x8000;

/** Requested inference thread count used for every run. */
export const DEFAULT_THREADS = 1;

/** Fail closed with a stable, greppable cause tag. */
export function peerError(cause, message) {
  throw new Error(`CAUSE=${cause} — ${message}`);
}

export function checkPeer(condition, cause, message) {
  if (!condition) peerError(cause, message);
}

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Repo-internal paths stay repo-relative; external (peer/model) paths stay absolute. */
export function repoRelative(path) {
  const rel = relative(REPO_ROOT, resolve(path));
  return rel.startsWith('..') ? resolve(path) : rel;
}

/** Resolve a manifest-relative artifact path against the manifest's own directory. */
export function manifestPath(manifestFilePath, relativePath) {
  return resolve(dirname(manifestFilePath), relativePath);
}

/** Absolute path of the peer manifest; override for ports/fixtures via `--manifest`. */
export function defaultManifestPath() {
  return PEER_MANIFEST_PATH;
}

// ── Manifest loading and structural verification ─────────────────────────

/**
 * Read the peer manifest, verify its pinned sha256, and check the structure the
 * task's first Acceptance Criterion names (5 targets / 20 mixtures / 2
 * cross-recording targets). Throws a `CAUSE=` error on any mismatch.
 */
export async function loadPeerManifest(options = {}) {
  const manifestFilePath = resolve(options.manifestPath ?? PEER_MANIFEST_PATH);
  const expectedSha256 = options.expectedSha256 ?? PEER_MANIFEST_SHA256;
  if (!existsSync(manifestFilePath)) {
    peerError('peer-manifest-missing', manifestFilePath);
  }
  const bytes = await readFile(manifestFilePath);
  const actualSha256 = sha256(bytes);
  if (expectedSha256 !== null && actualSha256 !== expectedSha256) {
    peerError('peer-manifest-sha-mismatch', `expected ${expectedSha256}, got ${actualSha256} (${manifestFilePath})`);
  }
  let manifest;
  try {
    manifest = JSON.parse(bytes.toString('utf8'));
  } catch (error) {
    peerError('peer-manifest-unparsable', `${manifestFilePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { manifest, manifestFilePath, sha256: actualSha256, expectedSha256 };
}

/**
 * Structural checks over the manifest plus its artifact files. Verifies every
 * mixture/clean file sha256 published in the manifest, and for every
 * cross-recording target verifies the enrollment window is reproducible from the
 * declared source file (`source_sha256` on the file, `sample_sha256` on the
 * window's float32 samples). Returns a JSON-ready record.
 */
export async function verifyPeerManifest(loaded, options = {}) {
  const { manifest, manifestFilePath, sha256: manifestSha256 } = loaded;
  const sampleRate = options.sampleRate ?? PEER_MANIFEST_SAMPLE_RATE;
  checkPeer(Array.isArray(manifest.samples), 'peer-manifest-samples-shape', 'manifest.samples is not an array');
  checkPeer(manifest.samples.length === PEER_MANIFEST_TARGETS, 'peer-target-count', `samples=${manifest.samples.length}`);
  const mixtures = manifest.samples.reduce((total, sample) => total + (sample.mixtures?.length ?? 0), 0);
  checkPeer(mixtures === PEER_MANIFEST_MIXTURES, 'peer-mix-count', `mixtures=${mixtures}`);
  const crossTargets = manifest.samples.filter((sample) => sample.enrollment && sample.enrollment.mode !== 'same_recording');
  checkPeer(
    crossTargets.length === PEER_MANIFEST_CROSS_TARGETS,
    'peer-cross-target-count',
    `crossRecordingTargets=${crossTargets.length}`,
  );
  checkPeer(manifest.sample_rate === sampleRate, 'peer-manifest-sample-rate', `sample_rate=${manifest.sample_rate}`);

  const artifactChecks = [];
  for (const sample of manifest.samples) {
    for (const artifact of [sample.clean, ...(sample.mixtures ?? []).map((mixture) => mixture.mix)]) {
      if (artifact === undefined) continue;
      const path = manifestPath(manifestFilePath, artifact.path);
      const bytes = await readFile(path);
      const actual = sha256(bytes);
      checkPeer(
        actual === artifact.sha256,
        'peer-artifact-sha-mismatch',
        `${artifact.path}: manifest ${artifact.sha256}, disk ${actual}`,
      );
      artifactChecks.push({ path: artifact.path, sha256: actual, bytes: bytes.byteLength });
    }
  }

  const enrollmentChecks = [];
  for (const sample of crossTargets) {
    const enrollment = sample.enrollment;
    const sourceBytes = await readFile(enrollment.source_path);
    checkPeer(
      sha256(sourceBytes) === enrollment.source_sha256,
      'peer-enrollment-source-sha-mismatch',
      `${sample.item_id}: source ${enrollment.source_path}`,
    );
    const reference = resolveEnrollmentReference(sample, manifestFilePath);
    const referenceBytes = await readFile(reference.path);
    const sourceWindow = readPcm16(sourceBytes).subarray(
      enrollment.window_start_sample,
      enrollment.window_start_sample + enrollment.seconds * sampleRate,
    );
    const referencePcm = readPcm16(referenceBytes);
    checkPeer(
      sourceWindow.length === referencePcm.length && Buffer.from(sourceWindow.buffer, sourceWindow.byteOffset, sourceWindow.byteLength).equals(Buffer.from(referencePcm.buffer, referencePcm.byteOffset, referencePcm.byteLength)),
      'peer-enrollment-window-mismatch',
      `${sample.item_id}: enrollment WAV does not match the declared source window`,
    );
    const float32 = float32BytesOf(referencePcm);
    checkPeer(
      sha256(float32) === enrollment.sample_sha256,
      'peer-enrollment-sample-sha-mismatch',
      `${sample.item_id}: enrollment float32 sha256 ${sha256(float32)} != manifest ${enrollment.sample_sha256}`,
    );
    enrollmentChecks.push({
      target: sample.item_id,
      mode: enrollment.mode,
      sourcePath: enrollment.source_path,
      sourceSha256: enrollment.source_sha256,
      windowStartSample: enrollment.window_start_sample,
      seconds: enrollment.seconds,
      referencePath: reference.path,
      referenceSha256: sha256(referenceBytes),
      sampleSha256: enrollment.sample_sha256,
    });
  }

  return {
    manifestFilePath,
    sha256: manifestSha256,
    expectedSha256: PEER_MANIFEST_SHA256,
    schema: manifest.schema,
    status: manifest.status,
    sampleRate: manifest.sample_rate,
    enrollSeconds: manifest.enroll_seconds,
    snrLevelsDb: manifest.pre_registered_snr_levels_db,
    targets: manifest.samples.length,
    mixtures,
    crossRecordingTargets: crossTargets.length,
    artifactsVerified: artifactChecks.length,
    artifactChecks,
    enrollmentChecks,
  };
}

/** Absolute path of the 3 s enrollment WAV for a cross-recording target. */
export function resolveEnrollmentReference(sample, manifestFilePath) {
  const prefix = String(sample.item_id).split('-')[0];
  // The peer named the files after the first uuid segment (`02e8fa2d-reference__3s.wav`).
  const path = manifestPath(manifestFilePath, join('audio', 'enrollment', `${prefix}-reference__3s.wav`));
  if (!existsSync(path)) {
    peerError('peer-enrollment-missing', `${sample.item_id}: ${path}`);
  }
  return { path };
}

/**
 * Enumerate the pairs to run. `scope: 'user'` keeps the 8 cross-recording
 * mixtures (2 targets × 4 SNR levels) — the task's required scope. `scope: 'all'`
 * would also include the 12 same-recording corpus mixtures, whose references the
 * manifest does not let us derive reproducibly; it is accepted here only so a
 * caller fails loudly instead of silently widening scope.
 */
export function enumeratePairs(loaded, options = {}) {
  const scope = options.scope ?? 'user';
  const { manifest, manifestFilePath } = loaded;
  if (scope !== 'user') {
    peerError('peer-scope-unsupported', `scope=${scope}; only the required cross-recording scope ('user') is implemented`);
  }
  const pairs = [];
  for (const sample of manifest.samples) {
    if (!sample.enrollment || sample.enrollment.mode === 'same_recording') continue;
    const reference = resolveEnrollmentReference(sample, manifestFilePath);
    for (const mixture of sample.mixtures ?? []) {
      const mixturePath = manifestPath(manifestFilePath, mixture.mix.path);
      pairs.push({
        id: mixture.sample_id,
        target: sample.item_id,
        scope: 'user-cross-recording',
        snrDb: mixture.snr_db,
        language: sample.language,
        evaluationSeconds: sample.evaluation_seconds,
        mixture: {
          path: mixturePath,
          sha256: mixture.mix.sha256,
          relativePath: mixture.mix.path,
        },
        reference: {
          path: reference.path,
          source: 'manifest-enrollment',
          mode: sample.enrollment.mode,
        },
        clean: manifestPath(manifestFilePath, sample.clean.path),
      });
    }
  }
  pairs.sort((left, right) => left.id.localeCompare(right.id));
  if (pairs.length === 0) peerError('peer-no-pairs', 'the manifest yielded no cross-recording pairs');
  return pairs;
}

// ── WAV / npy / comparison primitives ────────────────────────────────────

/** Walk a RIFF/WAVE file and return its `fmt ` fields and `data` bytes. */
export function readWavLayout(bytes) {
  checkPeer(bytes.length >= 12, 'wav-truncated', `only ${bytes.length} bytes`);
  checkPeer(bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE', 'wav-not-riff', 'not RIFF/WAVE');
  let format = null;
  let data = null;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = bytes.toString('ascii', offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const body = offset + 8;
    checkPeer(body + size <= bytes.length, 'wav-chunk-overrun', `${id} overruns the file`);
    if (id === 'fmt ' && format === null) {
      format = {
        audioFormat: bytes.readUInt16LE(body),
        channels: bytes.readUInt16LE(body + 2),
        sampleRate: bytes.readUInt32LE(body + 4),
        bitsPerSample: bytes.readUInt16LE(body + 14),
      };
    } else if (id === 'data' && data === null) {
      data = bytes.subarray(body, body + size);
    }
    offset = body + size + (size % 2);
  }
  checkPeer(format !== null && data !== null, 'wav-missing-chunks', 'missing fmt or data chunk');
  return { format, data };
}

/** Read a canonical 16 kHz mono 16-bit PCM WAV as stored int16 codes. */
export function readPcm16(bytes) {
  const { format, data } = readWavLayout(bytes);
  checkPeer(
    format.audioFormat === 1 && format.channels === 1 && format.bitsPerSample === 16 && format.sampleRate === WESEP_SAMPLE_RATE,
    'wav-format',
    `expected 16 kHz mono PCM16, got ${format.sampleRate} Hz / ${format.channels} ch / ${format.bitsPerSample} bit / format ${format.audioFormat}`,
  );
  const pcm = new Int16Array(data.byteLength / 2);
  for (let index = 0; index < pcm.length; index += 1) pcm[index] = data.readInt16LE(index * 2);
  return pcm;
}

/** Quantise a normalised float sample exactly like `src/audio.ts` (`encodeWav`). */
export function pcm16Code(value) {
  const clamped = Math.max(-1, Math.min(1, value));
  return Math.round(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff);
}

/** Little-endian float32 bytes of a PCM16 signal normalised by 2^15. */
export function float32BytesOf(pcm) {
  const floats = new Float32Array(pcm.length);
  for (let index = 0; index < pcm.length; index += 1) floats[index] = pcm[index] / PCM16_SCALE;
  return Buffer.from(floats.buffer, floats.byteOffset, floats.byteLength);
}

/** Minimal `.npy` reader (v1/v2 headers, C-order 1-D float32/float64). */
export function readNpy(bytes, path = '<npy>') {
  const magic = '\x93NUMPY';
  checkPeer(bytes.length > 10 && bytes.toString('latin1', 0, 6) === magic, 'npy-magic', `${path}: not a .npy file`);
  const major = bytes[6];
  let headerOffset;
  let headerLength;
  if (major === 1) {
    headerLength = bytes.readUInt16LE(8);
    headerOffset = 10;
  } else {
    headerLength = bytes.readUInt32LE(8);
    headerOffset = 12;
  }
  const header = bytes.toString('latin1', headerOffset, headerOffset + headerLength);
  const descriptor = /'descr':\s*'([^']+)'/.exec(header);
  const shapeMatch = /'shape':\s*\(([^)]*)\)/.exec(header);
  const fortran = /'fortran_order':\s*True/.test(header);
  checkPeer(descriptor !== null && shapeMatch !== null, 'npy-header', `${path}: ${header.trim()}`);
  checkPeer(!fortran, 'npy-fortran', `${path}: fortran order is not supported`);
  const shape = shapeMatch[1]
    .split(',')
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((value) => Number.isFinite(value));
  checkPeer(shape.length === 1, 'npy-shape', `${path}: expected 1-D, got (${shape.join(', ')})`);
  const dtype = descriptor[1];
  const floats = dtype.endsWith('f4') ? 4 : dtype.endsWith('f8') ? 8 : 0;
  checkPeer(floats !== 0, 'npy-dtype', `${path}: unsupported dtype ${dtype}`);
  const dataOffset = headerOffset + headerLength;
  checkPeer(dataOffset + shape[0] * floats <= bytes.length, 'npy-truncated', `${path}: payload shorter than shape`);
  const data =
    floats === 4
      ? new Float32Array(bytes.buffer, bytes.byteOffset + dataOffset, shape[0])
      : new Float64Array(bytes.buffer, bytes.byteOffset + dataOffset, shape[0]);
  return { dtype, shape, data };
}

/** Scale-invariant SI-SDR (dB) against a clean reference. */
export function siSdrDb(estimate, reference) {
  const length = Math.min(estimate.length, reference.length);
  checkPeer(length > 0, 'si-sdr-empty', 'no overlapping samples');
  let projection = 0;
  let referenceEnergy = 0;
  for (let index = 0; index < length; index += 1) {
    projection += estimate[index] * reference[index];
    referenceEnergy += reference[index] * reference[index];
  }
  checkPeer(referenceEnergy > 0, 'si-sdr-silent-reference', 'reference energy is zero');
  const scale = projection / referenceEnergy;
  let targetEnergy = 0;
  let noiseEnergy = 0;
  for (let index = 0; index < length; index += 1) {
    const target = scale * reference[index];
    const noise = estimate[index] - target;
    targetEnergy += target * target;
    noiseEnergy += noise * noise;
  }
  if (noiseEnergy === 0) return Number.POSITIVE_INFINITY;
  return 10 * Math.log10(targetEnergy / noiseEnergy);
}

// ── Python comparison ────────────────────────────────────────────────────

/** Paths of the python artifacts for one sample id, or `null` when absent. */
export function pythonArtifacts(id, options = {}) {
  const root = resolve(options.pythonRoot ?? PEER_PYTHON_ROOT);
  const paths = {
    root,
    signal: join(root, 'signals', `${id}.npy`),
    listeningWav: join(root, 'outputs', `${id}.wav`),
    receipt: join(root, 'samples', `${id}.json`),
  };
  const available = existsSync(paths.root) && existsSync(paths.signal) && existsSync(paths.listeningWav) && existsSync(paths.receipt);
  return available ? paths : null;
}

/**
 * Compare one of our WAV buffers against the python raw signal. Both the strict
 * PCM-grid reading and the dequantised reading are returned; the caller decides
 * which one a threshold applies to (the AC threshold is the PCM-grid `maxAbsDiff`).
 */
export async function compareToPython(options) {
  const { wavBytes, id, python, cleanPath, mixturePath } = options;
  if (python === null || python === undefined) return null;
  const ourFloat = decodeWav(wavBytes, { label: `${id}:ours` });
  const ourPcm = readPcm16(wavBytes);
  const pythonSignalBytes = await readFile(python.signal);
  const pythonSignalSha256 = sha256(pythonSignalBytes);
  const raw = readNpy(pythonSignalBytes, python.signal);
  checkPeer(
    raw.shape[0] === ourPcm.length,
    'python-frame-count-mismatch',
    `${id}: ours=${ourPcm.length} python=${raw.shape[0]}`,
  );

  let gridMax = 0;
  let gridArgmax = -1;
  let dequantizedMax = 0;
  let dequantizedArgmax = -1;
  let dequantizedSum = 0;
  let aboveOneLsb = 0;
  for (let index = 0; index < ourPcm.length; index += 1) {
    const grid = Math.abs(ourPcm[index] - pcm16Code(raw.data[index]));
    if (grid > gridMax) {
      gridMax = grid;
      gridArgmax = index;
    }
    const dequantized = Math.abs(ourFloat.samples[index] - raw.data[index]) * PCM16_SCALE;
    if (dequantized > dequantizedMax) {
      dequantizedMax = dequantized;
      dequantizedArgmax = index;
    }
    dequantizedSum += dequantized;
    if (dequantized > 1) aboveOneLsb += 1;
  }

  const listeningBytes = await readFile(python.listeningWav);
  const listening = decodeWav(listeningBytes, { label: `${id}:python-listening` });
  const rawPeak = raw.data.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);
  const listeningPeak = listening.samples.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);
  const listeningScaleToRaw = rawPeak === 0 ? null : listeningPeak / rawPeak;
  let listeningResidualMax = 0;
  if (listeningScaleToRaw !== null) {
    const length = Math.min(listening.samples.length, raw.data.length);
    for (let index = 0; index < length; index += 1) {
      const residual = Math.abs(listening.samples[index] - raw.data[index] * listeningScaleToRaw) * PCM16_SCALE;
      if (residual > listeningResidualMax) listeningResidualMax = residual;
    }
  }

  const receipt = JSON.parse((await readFile(python.receipt, 'utf8')).toString());
  const clean = decodeWav(await readFile(cleanPath), { label: `${id}:clean` });
  const mixture = decodeWav(await readFile(mixturePath), { label: `${id}:mixture` });
  const ourSiSdrDb = siSdrDb(ourFloat.samples, clean.samples);
  const mixSiSdrDb = siSdrDb(mixture.samples, clean.samples);
  const ourSiSdrIncreaseDb = ourSiSdrDb - mixSiSdrDb;
  const pythonSiSdrDb = receipt.metrics_native?.si_sdr_db ?? null;
  const pythonSiSdrIncreaseDb = receipt.metrics_native?.si_sdri_db ?? null;

  return {
    comparedTo: 'signals/<id>.npy (float32 raw, output_norm:false)',
    signalPath: python.signal,
    signalSha256: pythonSignalSha256,
    receiptPath: python.receipt,
    listeningWavPath: python.listeningWav,
    listeningWavSha256: sha256(listeningBytes),
    listeningNormalisation: {
      pythonOutputNorm: receipt.normalization?.output_norm ?? null,
      pythonWavformNorm: receipt.normalization?.wavform_norm ?? null,
      rawPeak,
      listeningPeak,
      listeningScaleToRaw,
      listeningMatchesRawScaledMaxLsb: listeningResidualMax,
      note: 'the python listening WAV is the raw output scaled to a 0.9 peak; it is not byte/scale comparable to a raw run',
    },
    // Strict threshold arm: both sides expressed as 16-bit PCM.
    maxAbsDiff: gridMax,
    maxAbsDiffUnit: 'pcm16-lsb',
    maxAbsDiffAt: gridArgmax,
    // Disclosed numeric residue: our WAV decoded back to float vs python float32 raw.
    dequantizedMaxAbsDiff: Number(dequantizedMax.toFixed(6)),
    dequantizedMeanAbsDiff: Number((dequantizedSum / ourPcm.length).toFixed(6)),
    dequantizedSamplesAbove1Lsb: aboveOneLsb,
    dequantizedMaxAbsDiffAt: dequantizedArgmax,
    quantizationBoundLsb: 0.5,
    frames: ourPcm.length,
    pythonFrames: raw.shape[0],
    pythonDtype: raw.dtype,
    siSdrDb: Number(ourSiSdrDb.toFixed(6)),
    mixSiSdrDb: Number(mixSiSdrDb.toFixed(6)),
    siSdrIncreaseDb: Number(ourSiSdrIncreaseDb.toFixed(6)),
    pythonSiSdrDb,
    pythonSiSdrIncreaseDb,
    siSdrIncreaseDeltaDb:
      pythonSiSdrIncreaseDb === null ? null : Number((ourSiSdrIncreaseDb - pythonSiSdrIncreaseDb).toFixed(6)),
  };
}

/**
 * Re-run attribution: compare our output for the pair with the worst dequantised
 * deviation when the CLI is fed the python reference WAV instead of the
 * manifest's enrollment WAV. Separates "model/runtime divergence" from "the two
 * sides quantised a slightly different reference".
 */
export function referenceDeltaLsb(ourReferencePcm, pythonReferencePcm) {
  if (pythonReferencePcm === null) return null;
  const length = Math.min(ourReferencePcm.length, pythonReferencePcm.length);
  let max = 0;
  for (let index = 0; index < length; index += 1) {
    const delta = Math.abs(ourReferencePcm[index] - pythonReferencePcm[index]);
    if (delta > max) max = delta;
  }
  return { maxAbsDiff: max, length, lengthMatches: ourReferencePcm.length === pythonReferencePcm.length };
}

export function pythonReferencePath(target, options = {}) {
  const root = resolve(options.pythonRoot ?? PEER_PYTHON_ROOT);
  const path = join(dirname(root), 'references', `${target}.wav`);
  return existsSync(path) ? path : null;
}

// ── Private artifact handling (0700 dirs / 0600 files) ───────────────────

export async function ensurePrivateDir(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  return directory;
}

export async function writePrivateFile(path, bytes) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, bytes, { mode: 0o600 });
  await chmod(path, 0o600);
  return path;
}

/** Write a JSON evidence file inside the repo (normal permissions). */
export async function writeEvidenceJson(path, value) {
  const absolute = resolve(path);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, `${JSON.stringify(value, null, 2)}\n`);
  return absolute;
}

/** Stable, human-readable evidence path label (repo-relative when inside the repo). */
export function evidenceLabel(path) {
  return repoRelative(path);
}

/** Basename helper re-exported so callers do not import `node:path` twice. */
export { basename };
