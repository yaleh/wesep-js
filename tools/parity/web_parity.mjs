#!/usr/bin/env node
/**
 * Browser parity runner — `onnxruntime-web` (WASM) vs `onnxruntime-node`.
 *
 * Task wesep-web-runtime / GOAL-006 AC-011. The browser binding is exercised on
 * a *frozen* private sample set and compared with the Node binding running the
 * same exported ONNX and the same pre-registered criteria:
 *
 *   - identity is fail-closed: the sample-set id is recomputed from the
 *     manifest, every sample file hash is re-checked, and the ONNX bytes and
 *     checkpoint identity must equal the values pinned in
 *     `evidence/parity/parity-criteria.json`;
 *   - per-sample readings are the waveform difference and the closed-form
 *     SI-SDR / target-retention / interference-leakage scores (the same
 *     formulas as `tools/parity/metrics.py`), aggregated per bucket;
 *   - a threshold violation or a changed model ordering is reported as red
 *     (exit 1) and is never relaxed here;
 *   - the report is written to `evidence/demo/browser-parity.json` and records
 *     the real WASM thread/memory envelope. It does not claim that the browser
 *     backend has Node's resource limits.
 *
 * Nothing is downloaded: the ONNX and the private samples are local inputs, and
 * the WASM assets come from the installed `onnxruntime-web` package.
 *
 * Reproduce (private inputs stay outside the repository):
 *
 *   export WESEP_ONNX=/path/to/exported/model.onnx
 *   export WESEP_SAMPLES=/private/frozen-samples
 *   node tools/parity/web_parity.mjs \
 *       --onnx "$WESEP_ONNX" --samples "$WESEP_SAMPLES" \
 *       --criteria evidence/parity/parity-criteria.json \
 *       --out evidence/demo/browser-parity.json
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { NodeRuntime } from '../../src/runtime/node.ts';
import { WebRuntime } from '../../src/runtime/web.ts';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SAMPLE_RATE = 16_000;
const SAMPLE_MANIFEST_NAME = 'samples.json';
const SAMPLE_SET_SCHEMA = 'wesep-parity-samples@1';
const REPORT_SCHEMA_VERSION = 1;
const TASK_ID = 'wesep-web-runtime';

/** Fields that define a sample's identity; must mirror tools/parity/parity.py. */
const SAMPLE_ID_FIELDS = [
  'id',
  'bucket',
  'mixtureSeconds',
  'referenceSeconds',
  'snrDb',
  'mixtureSha256',
  'referenceSha256',
  'targetSha256',
  'interfererSha256',
];
const SAMPLE_FILES = ['mixture', 'reference', 'target', 'interferer'];
const BUCKETS = ['ref3s', 'ref5s', 'ref10s', 'inputLong'];

const EPS = 1e-30;
const MIN_ENERGY = 1e-12;

class IdentityError extends Error {}

// ---------------------------------------------------------------------------
// small IO helpers
// ---------------------------------------------------------------------------
function readJsonSync(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function sha256File(path) {
  const hash = createHash('sha256');
  hash.update(readFileSync(path));
  return hash.digest('hex');
}

function sha256Text(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function utcNow() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function gitHead() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

function fail(message) {
  throw new IdentityError(message);
}

// ---------------------------------------------------------------------------
// criteria + sample-set identity (mirrors tools/parity/parity.py)
// ---------------------------------------------------------------------------
function validateCriteria(criteria) {
  if (criteria === null || typeof criteria !== 'object' || Array.isArray(criteria)) {
    fail('criteria must be a JSON object');
  }
  const thresholds = criteria.thresholds;
  if (thresholds === null || typeof thresholds !== 'object') {
    fail('criteria.thresholds is missing');
  }
  for (const name of ['maxAbsDiff', 'meanAbsDiff', 'sisdrDelta']) {
    const value = thresholds[name];
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      fail(`threshold ${name} must be a positive number, got ${JSON.stringify(value)}`);
    }
  }
  if (criteria.sampleSetId === undefined || criteria.checkpointSha256 === undefined) {
    fail('criteria must pin sampleSetId and checkpointSha256');
  }
  if (criteria.sourceRevision === undefined) {
    fail('criteria must pin sourceRevision');
  }
  return criteria;
}

/**
 * Python's json.dumps renders an integral float with a trailing `.0` while
 * JavaScript renders `3`. The sample-set id is a SHA over Python's rendering,
 * so integral durations must keep the `.0`.
 */
function pythonNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(`sample identity field is not a finite number: ${JSON.stringify(value)}`);
  }
  if (Object.is(value, -0)) {
    return '-0.0';
  }
  if (Number.isInteger(value)) {
    return `${value}.0`;
  }
  return String(value);
}

function canonicalSampleSetId(entries) {
  const ordered = [...entries].sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
  const blocks = ordered.map((entry) => {
    const keys = [...SAMPLE_ID_FIELDS].sort();
    const fields = keys.map((key) => {
      if (!(key in entry)) {
        fail(`sample ${JSON.stringify(entry.id)} is missing ${key}`);
      }
      const value = entry[key];
      const serialized = typeof value === 'string' ? JSON.stringify(value) : pythonNumber(value);
      return `${JSON.stringify(key)}:${serialized}`;
    });
    return `{${fields.join(',')}}`;
  });
  return sha256Text(`[${blocks.join(',')}]`);
}

function checkSampleFile(root, entry, field, verifyHashes) {
  const relative = entry[field];
  if (typeof relative !== 'string' || isAbsolute(relative) || relative.split('/').includes('..')) {
    fail(`sample ${JSON.stringify(entry.id)}: ${field} must be a relative path`);
  }
  const path = join(root, relative);
  let bytes;
  try {
    bytes = readFileSync(path);
  } catch (cause) {
    fail(`sample ${JSON.stringify(entry.id)}: missing ${field} file ${path} (${cause.message})`);
  }
  if (verifyHashes) {
    const actual = createHash('sha256').update(bytes).digest('hex');
    const expected = entry[`${field}Sha256`];
    if (actual !== expected) {
      fail(`sample ${JSON.stringify(entry.id)}: ${field} hash mismatch (${actual} != ${expected})`);
    }
  }
  return bytes;
}

function loadSamples(root, verifyHashes) {
  const manifestPath = join(root, SAMPLE_MANIFEST_NAME);
  const manifest = readJsonSync(manifestPath);
  if (manifest.schema !== SAMPLE_SET_SCHEMA) {
    fail(`sample manifest schema must be ${JSON.stringify(SAMPLE_SET_SCHEMA)}, got ${JSON.stringify(manifest.schema)}`);
  }
  const entries = manifest.samples;
  if (!Array.isArray(entries) || entries.length === 0) {
    fail('sample manifest has no samples');
  }
  const ids = new Set();
  const audioBySample = new Map();
  for (const entry of entries) {
    if (typeof entry.id !== 'string' || ids.has(entry.id)) {
      fail(`duplicate or missing sample id ${JSON.stringify(entry.id)}`);
    }
    ids.add(entry.id);
    for (const field of SAMPLE_ID_FIELDS) {
      if (!(field in entry)) {
        fail(`sample ${JSON.stringify(entry.id)} is missing ${field}`);
      }
    }
    if (!BUCKETS.includes(entry.bucket)) {
      fail(`sample ${JSON.stringify(entry.id)}: unknown bucket ${JSON.stringify(entry.bucket)}`);
    }
    if (!(entry.mixtureSeconds > 0) || !(entry.referenceSeconds > 0)) {
      fail(`sample ${JSON.stringify(entry.id)}: non-positive duration`);
    }
    if (entry.bucket === 'inputLong') {
      if (entry.mixtureSeconds < 50) {
        fail(`sample ${JSON.stringify(entry.id)}: inputLong must be >=50 s, got ${entry.mixtureSeconds}`);
      }
    } else {
      const expected = { ref3s: 3, ref5s: 5, ref10s: 10 }[entry.bucket];
      if (Math.abs(entry.referenceSeconds - expected) > 1e-6) {
        fail(`sample ${JSON.stringify(entry.id)}: bucket ${entry.bucket} requires a ${expected} s reference`);
      }
    }
    const audio = {};
    for (const field of SAMPLE_FILES) {
      audio[field] = checkSampleFile(root, entry, field, verifyHashes);
    }
    audioBySample.set(entry.id, audio);
  }
  const recomputed = canonicalSampleSetId(entries);
  if (recomputed !== manifest.sampleSetId) {
    fail(`sampleSetId mismatch: manifest says ${manifest.sampleSetId}, recomputed ${recomputed}`);
  }
  for (const bucket of BUCKETS) {
    if (!entries.some((entry) => entry.bucket === bucket)) {
      fail(`sample set has no ${bucket} samples`);
    }
  }
  return {
    entries,
    audioBySample,
    sampleSetId: manifest.sampleSetId,
    manifestSha256: sha256File(manifestPath),
  };
}

// ---------------------------------------------------------------------------
// WAV (16-bit PCM, 16 kHz mono) — the frozen samples' committed format
// ---------------------------------------------------------------------------
function decodeWavBytes(buffer, label) {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    fail(`${label}: not a RIFF/WAVE file`);
  }
  let offset = 12;
  let format;
  let data;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === 'fmt ') {
      format = {
        audioFormat: buffer.readUInt16LE(start),
        channels: buffer.readUInt16LE(start + 2),
        sampleRate: buffer.readUInt32LE(start + 4),
        bitsPerSample: buffer.readUInt16LE(start + 14),
      };
    } else if (id === 'data') {
      data = buffer.subarray(start, Math.min(start + size, buffer.length));
    }
    offset = start + size + (size % 2);
  }
  if (format === undefined || data === undefined) {
    fail(`${label}: missing fmt/data chunk`);
  }
  if (format.audioFormat !== 1 || format.channels !== 1 || format.sampleRate !== SAMPLE_RATE || format.bitsPerSample !== 16) {
    fail(
      `${label}: expected 16 kHz mono 16-bit PCM, got format=${format.audioFormat} ` +
        `channels=${format.channels} rate=${format.sampleRate} bits=${format.bitsPerSample}`,
    );
  }
  if (data.length % 2 !== 0) {
    fail(`${label}: odd data length ${data.length}`);
  }
  const samples = new Float32Array(data.length / 2);
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] = data.readInt16LE(i * 2) / 32768;
  }
  return samples;
}

/** Convenience path-based reader (the tool uses the in-memory bytes). */
function readWav(path) {
  return decodeWavBytes(readFileSync(path), path);
}

// ---------------------------------------------------------------------------
// metrics (closed-form, mirroring tools/parity/metrics.py)
// ---------------------------------------------------------------------------
function round6(value) {
  return Number(value.toFixed(6));
}

function mean(values) {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function waveformDiff(reference, estimate) {
  if (reference.length !== estimate.length) {
    fail(`waveform length mismatch: ${estimate.length} vs ${reference.length}`);
  }
  let maxAbsDiff = 0;
  let sumAbsDiff = 0;
  for (let i = 0; i < reference.length; i += 1) {
    const diff = Math.abs(estimate[i] - reference[i]);
    if (diff > maxAbsDiff) {
      maxAbsDiff = diff;
    }
    sumAbsDiff += diff;
  }
  return {
    samples: reference.length,
    elementCount: reference.length,
    maxAbsDiff,
    meanAbsDiff: reference.length === 0 ? Number.NaN : sumAbsDiff / reference.length,
    sumAbsDiff,
  };
}

function scoreEstimate(estimate, target, interferer) {
  if (estimate.length !== target.length || (interferer !== null && interferer.length !== target.length)) {
    fail('score inputs have different lengths');
  }
  let ss = 0;
  let xx = 0;
  let xs = 0;
  let xi = 0;
  let ii = 0;
  for (let i = 0; i < target.length; i += 1) {
    const s = target[i];
    const x = estimate[i];
    ss += s * s;
    xx += x * x;
    xs += x * s;
    if (interferer !== null) {
      const noise = interferer[i];
      xi += x * noise;
      ii += noise * noise;
    }
  }
  if (ss <= MIN_ENERGY) {
    fail('clean target has no usable energy');
  }
  const a = xs / ss;
  const projected = a * a * ss;
  const residual = Math.max(xx - projected, EPS);
  const siSdrDb = 10 * Math.log10(Math.max(projected, EPS) / residual);
  const retentionDb = 20 * Math.log10(Math.max(Math.abs(a), EPS));
  const leakageDb = ii > MIN_ENERGY ? 20 * Math.log10(Math.max(Math.abs(xi / ii), EPS)) : null;
  return {
    siSdrDb: round6(siSdrDb),
    targetRetentionDb: round6(retentionDb),
    interferenceLeakageDb: leakageDb === null ? null : round6(leakageDb),
  };
}

function ranking(readings, key) {
  return [...readings]
    .sort((a, b) => {
      if (b[key] !== a[key]) {
        return b[key] - a[key];
      }
      return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;
    })
    .map((reading) => reading.id);
}

function aggregate(readings, thresholds) {
  if (readings.length === 0) {
    return {
      count: 0,
      maxAbsDiff: null,
      meanAbsDiff: null,
      sisdrDelta: null,
      orderChanged: false,
      targetRetentionDeltaDb: null,
      interferenceLeakageDeltaDb: null,
      pass: false,
      failures: ['empty-bucket'],
    };
  }
  const failures = [];
  const maxAbsDiff = Math.max(...readings.map((reading) => reading.maxAbsDiff));
  const totalAbsDiff = readings.reduce((sum, reading) => sum + reading.sumAbsDiff, 0);
  const totalElements = readings.reduce((sum, reading) => sum + reading.elementCount, 0);
  const meanAbsDiff = totalElements === 0 ? Number.NaN : totalAbsDiff / totalElements;
  const sisdrDelta = mean(readings.map((reading) => reading.siSdrWeb - reading.siSdrNode));
  const targetRetentionDeltaDb = mean(
    readings.map((reading) => reading.targetRetentionWeb - reading.targetRetentionNode),
  );
  const leakagePairs = readings
    .filter((reading) => reading.interferenceLeakageWeb !== null && reading.interferenceLeakageNode !== null)
    .map((reading) => reading.interferenceLeakageWeb - reading.interferenceLeakageNode);
  const interferenceLeakageDeltaDb = leakagePairs.length === 0 ? null : mean(leakagePairs);
  const orderChanged = ranking(readings, 'siSdrNode').join('\u0000') !== ranking(readings, 'siSdrWeb').join('\u0000');

  if (!(maxAbsDiff <= thresholds.maxAbsDiff)) {
    failures.push(`max-abs-diff-over-threshold: ${maxAbsDiff} > ${thresholds.maxAbsDiff}`);
  }
  if (!(meanAbsDiff <= thresholds.meanAbsDiff)) {
    failures.push(`mean-abs-diff-over-threshold: ${meanAbsDiff} > ${thresholds.meanAbsDiff}`);
  }
  if (!(Math.abs(sisdrDelta) <= thresholds.sisdrDelta)) {
    failures.push(`sisdr-delta-over-threshold: ${Math.abs(sisdrDelta)} > ${thresholds.sisdrDelta}`);
  }
  if (orderChanged) {
    failures.push('model-order-changed');
  }
  return {
    count: readings.length,
    maxAbsDiff,
    meanAbsDiff,
    sisdrDelta,
    orderChanged,
    targetRetentionDeltaDb,
    interferenceLeakageDeltaDb,
    pass: failures.length === 0,
    failures,
  };
}

function lengthHistogram(seconds, step = 0.1) {
  const counts = {};
  for (const value of seconds) {
    const key = (Math.round(value / step) * step).toFixed(1);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return Object.fromEntries(Object.keys(counts).sort((a, b) => Number(a) - Number(b)).map((key) => [key, counts[key]]));
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    switch (flag) {
      case '--onnx':
        args.onnx = argv[++i];
        break;
      case '--samples':
        args.samples = argv[++i];
        break;
      case '--criteria':
        args.criteria = argv[++i];
        break;
      case '--out':
        args.out = argv[++i];
        break;
      case '--wasm-paths':
        args.wasmPaths = argv[++i];
        break;
      case '--threads': {
        const raw = argv[++i];
        const value = Number.parseInt(raw ?? '', 10);
        if (!Number.isInteger(value) || value <= 0) {
          fail(`--threads must be a positive integer, got ${JSON.stringify(raw)}`);
        }
        args.threads = value;
        break;
      }
      case '--help':
      case '-h':
        args.help = true;
        break;
      default:
        fail(`unknown argument: ${flag}`);
    }
  }
  return args;
}

const USAGE = `web_parity.mjs — onnxruntime-web (WASM) vs onnxruntime-node parity

usage:
  node tools/parity/web_parity.mjs --onnx <model.onnx> --samples <frozen-root> \\
      --criteria <parity-criteria.json> --out <browser-parity.json> [--threads N] [--wasm-paths DIR]

The ONNX and the private frozen samples are local inputs; nothing is downloaded.
Exit: 0 = parity met, 1 = parity violated (report written), 2 = bad input.`;

async function runOne(entry, audio, sessions, template) {
  const mixture = decodeWavBytes(audio.mixture, `${entry.id}.mixture`);
  const reference = decodeWavBytes(audio.reference, `${entry.id}.reference`);
  const target = decodeWavBytes(audio.target, `${entry.id}.target`);
  const interferer = decodeWavBytes(audio.interferer, `${entry.id}.interferer`);

  const request = { ...template, mixture, reference };
  const nodeOutput = await sessions.node.run(request);
  const webOutput = await sessions.web.run(request);
  const nodeAudio = Float32Array.from(nodeOutput.audio);
  const webAudio = Float32Array.from(webOutput.audio);
  if (nodeAudio.length !== mixture.length || webAudio.length !== mixture.length) {
    fail(
      `sample ${JSON.stringify(entry.id)}: output length mismatch ` +
        `mixture=${mixture.length} node=${nodeAudio.length} web=${webAudio.length}`,
    );
  }

  const diff = waveformDiff(nodeAudio, webAudio);
  const nodeScore = scoreEstimate(nodeAudio, target, interferer);
  const webScore = scoreEstimate(webAudio, target, interferer);
  return {
    id: entry.id,
    bucket: entry.bucket,
    mixtureSeconds: entry.mixtureSeconds,
    referenceSeconds: entry.referenceSeconds,
    mixtureSha256: entry.mixtureSha256,
    referenceSha256: entry.referenceSha256,
    outputLength: nodeAudio.length,
    maxAbsDiff: diff.maxAbsDiff,
    meanAbsDiff: diff.meanAbsDiff,
    sumAbsDiff: diff.sumAbsDiff,
    elementCount: diff.elementCount,
    siSdrNode: nodeScore.siSdrDb,
    siSdrWeb: webScore.siSdrDb,
    sisdrDelta: round6(webScore.siSdrDb - nodeScore.siSdrDb),
    targetRetentionNode: nodeScore.targetRetentionDb,
    targetRetentionWeb: webScore.targetRetentionDb,
    interferenceLeakageNode: nodeScore.interferenceLeakageDb,
    interferenceLeakageWeb: webScore.interferenceLeakageDb,
  };
}

async function main(argv) {
  const args = parseArgs(argv);
  if (args.help === true) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  for (const name of ['onnx', 'samples', 'criteria', 'out']) {
    if (typeof args[name] !== 'string' || args[name].length === 0) {
      process.stderr.write(`web_parity: --${name} is required\n${USAGE}\n`);
      return 2;
    }
  }

  const onnxPath = resolve(args.onnx);
  const samplesRoot = resolve(args.samples);
  const criteria = validateCriteria(readJsonSync(args.criteria));
  const samples = loadSamples(samplesRoot, true);

  if (samples.sampleSetId !== criteria.sampleSetId) {
    fail(`sample-set mismatch: criteria ${criteria.sampleSetId} vs manifest ${samples.sampleSetId}`);
  }
  const onnxSha256 = sha256File(onnxPath);
  if (onnxSha256 !== criteria.onnxSha256) {
    fail(`ONNX hash mismatch: ${onnxPath} is ${onnxSha256}, criteria pin ${criteria.onnxSha256}`);
  }
  const onnxMetadata = readJsonSync(join(dirname(onnxPath), 'metadata.json'));
  if (onnxMetadata.checkpointSha256 !== criteria.checkpointSha256) {
    fail(
      `checkpoint mismatch: criteria ${criteria.checkpointSha256} vs ONNX metadata ${onnxMetadata.checkpointSha256}`,
    );
  }
  if (onnxMetadata.inputNames === undefined || onnxMetadata.outputName === undefined) {
    fail('ONNX export metadata must declare inputNames and outputName');
  }

  const threads = args.threads ?? 1;
  // The runtime only consumes tensor names + limits from metadata; the rest of
  // the package fields are carried so the object is a complete ModelMetadata.
  const metadata = {
    ...onnxMetadata,
    family: 'wesep-bsrnn-ecapa',
    sourceRevision: criteria.sourceRevision,
    checkpointSha256: criteria.checkpointSha256,
    onnxSha256,
    sampleRate: SAMPLE_RATE,
    channels: 1,
    referenceRequired: true,
    referenceMinSeconds: 0,
    referenceMaxSeconds: 0,
    maxInputSeconds: onnxMetadata.maxInputSeconds ?? 60,
    opset: onnxMetadata.opset,
    outputNormalization: onnxMetadata.outputNormalization ?? 'raw',
  };

  const modelBytes = readFileSync(onnxPath);
  const nodeRuntime = new NodeRuntime({ executionProviders: ['cpu'] });
  const webOptions = {
    executionProviders: ['wasm'],
    loadModelBytes: () => modelBytes,
    ...(args.wasmPaths === undefined ? {} : { wasmPaths: resolve(args.wasmPaths) }),
  };
  const webRuntime = new WebRuntime(webOptions);
  await nodeRuntime.initialize();
  await webRuntime.initialize();

  process.stdout.write(
    `web_parity: node=${nodeRuntime.version ?? 'unknown'} web=${webRuntime.version ?? 'unknown'} ` +
      `samples=${samples.entries.length} onnxSha256=${onnxSha256.slice(0, 12)}…\n`,
  );

  const request = {
    modelPath: onnxPath,
    revision: criteria.sourceRevision,
    threads,
    metadata,
  };
  const nodeSession = await nodeRuntime.createSession(request);
  const webSession = await webRuntime.createSession(request);
  const sessions = { node: nodeSession, web: webSession };
  const template = {
    sampleRate: SAMPLE_RATE,
    metadata,
    threads,
    modelPath: onnxPath,
    revision: criteria.sourceRevision,
  };

  const readings = [];
  const errors = [];
  for (const entry of [...samples.entries].sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1))) {
    try {
      const reading = await runOne(entry, samples.audioBySample.get(entry.id), sessions, template);
      readings.push(reading);
      process.stdout.write(
        `web_parity: ${entry.id} [${entry.bucket}] maxAbsDiff=${reading.maxAbsDiff.toExponential(3)} ` +
          `meanAbsDiff=${reading.meanAbsDiff.toExponential(3)} sisdrDelta=${reading.sisdrDelta.toExponential(3)} dB\n`,
      );
    } catch (cause) {
      errors.push(`${entry.id}: ${cause.name}: ${cause.message}`);
    }
  }

  const buckets = {};
  const overallFailures = [...errors];
  for (const bucket of BUCKETS) {
    const bucketReadings = readings.filter((reading) => reading.bucket === bucket);
    const aggregateReport = { count: bucketReadings.length, ...aggregate(bucketReadings, criteria.thresholds) };
    if (bucket === 'inputLong' && bucketReadings.length > 0) {
      const seconds = bucketReadings.map((reading) => reading.mixtureSeconds);
      aggregateReport.lengthHistogram = lengthHistogram(seconds);
      aggregateReport.minInputSeconds = Math.min(...seconds);
      aggregateReport.maxInputSeconds = Math.max(...seconds);
    }
    buckets[bucket] = aggregateReport;
    if (!aggregateReport.pass) {
      overallFailures.push(`${bucket}: ${aggregateReport.failures.join('; ')}`);
    }
  }
  if (readings.length !== samples.entries.length) {
    overallFailures.push(`missing-readings: ${samples.entries.length - readings.length}`);
  }
  const overall = aggregate(readings, criteria.thresholds);
  if (!overall.pass) {
    overallFailures.push(...overall.failures);
  }

  const report = {
    schemaVersion: REPORT_SCHEMA_VERSION,
    task: TASK_ID,
    generatedAt: utcNow(),
    commit: gitHead(),
    sampleSetId: samples.sampleSetId,
    sampleSetManifestSha256: samples.manifestSha256,
    samplesRoot: samplesRoot,
    onnxPath,
    onnxSha256,
    checkpointSha256: criteria.checkpointSha256,
    onnxMetadata: {
      sourceRevision: onnxMetadata.sourceRevision ?? criteria.sourceRevision,
      opset: onnxMetadata.opset,
      maxInputSeconds: onnxMetadata.maxInputSeconds ?? null,
      outputNormalization: onnxMetadata.outputNormalization ?? null,
      inputNames: onnxMetadata.inputNames,
      outputName: onnxMetadata.outputName,
    },
    // `runtime` is the stable identity string AC-011 pins; details live in `runtimeInfo`.
    runtime: 'onnxruntime-web',
    runtimeInfo: {
      name: 'onnxruntime-web',
      version: webRuntime.version,
      executionProviders: [...webRuntime.executionProviders],
      device: 'wasm32 (CPU)',
      architecture: 'BSRNN',
      networkAccess: false,
      modelBytesSource: 'caller-supplied file bytes; the binding never downloads a model',
      web: {
        sessionFactory: 'onnxruntime-web InferenceSession.create',
        wasmThreads: threads,
        wasmProxy: false,
        wasmPaths: args.wasmPaths === undefined ? 'package-default' : resolve(args.wasmPaths),
      },
      node: {
        name: nodeRuntime.name,
        version: nodeRuntime.version,
        executionProviders: [...nodeRuntime.executionProviders],
        threads,
      },
      limits: {
        wasmThreads: threads,
        nodeThreads: threads,
        note:
          'Thread and memory limits are backend-specific (WASM linear memory / wasm32, no native threads ' +
          'unless the page is cross-origin isolated). This report compares outputs only and does not claim ' +
          'resource parity with Node.',
      },
    },
    criteria: {
      path: args.criteria,
      lockedAt: criteria.lockedAt ?? null,
      commit: criteria.commit ?? null,
      thresholds: criteria.thresholds,
    },
    thresholds: criteria.thresholds,
    // `samples` is the integer count (goal AC-011); the per-sample rows are in `readings`.
    samples: readings.length,
    readings,
    buckets,
    maxAbsDiff: overall.maxAbsDiff,
    meanAbsDiff: overall.meanAbsDiff,
    sisdrDelta: overall.sisdrDelta,
    orderChanged: overall.orderChanged,
    overall: {
      pass: overallFailures.length === 0,
      failures: overallFailures,
      red: overallFailures.length > 0,
    },
    howToReproduce: [
      'export WESEP_ONNX=<exported model.onnx>',
      'export WESEP_SAMPLES=<private frozen sample root>',
      'node tools/parity/web_parity.mjs --onnx "$WESEP_ONNX" --samples "$WESEP_SAMPLES" ' +
        '--criteria evidence/parity/parity-criteria.json --out evidence/demo/browser-parity.json',
    ],
  };

  const outPath = resolve(args.out);
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  if (report.overall.pass) {
    process.stdout.write(
      `web_parity: PASS maxAbsDiff=${overall.maxAbsDiff.toExponential(3)} ` +
        `sisdrDelta=${overall.sisdrDelta.toExponential(3)} dB orderChanged=${overall.orderChanged} ` +
        `→ ${outPath}\n`,
    );
    return 0;
  }
  process.stderr.write(`web_parity: RED ${overallFailures.join(' | ')}\n→ ${outPath}\n`);
  return 1;
}

const isDirectEntry = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectEntry) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      if (error instanceof IdentityError) {
        process.stderr.write(`web_parity: ${error.message}\n`);
        process.exitCode = 2;
      } else {
        process.stderr.write(`web_parity: ${error.name}: ${error.stack ?? error.message}\n`);
        process.exitCode = 2;
      }
    });
}

export { aggregate, canonicalSampleSetId, loadSamples, readWav, scoreEstimate, waveformDiff };
