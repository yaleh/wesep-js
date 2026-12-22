#!/usr/bin/env node
/**
 * Evidence: deterministic output + lazy, revision-keyed session caching.
 *
 * Usage (repo root):
 *   node tools/evidence/run-determinism.mjs --model "$WESEP_MODEL_DIR" --runs 2 \
 *     --out evidence/runtime/determinism.json
 *
 * AC-006 reads this file. It asserts, on one real model package:
 *   - `runs` consecutive extracts of the same input are byte-identical
 *     (`outputSha256` has a single value, `maxAbsDiff === 0`);
 *   - the same revision creates exactly one InferenceSession
 *     (`sessionsCreated.sameRevision === 1`);
 *   - a distinct revision creates a second session
 *     (`sessionsCreated.distinctRevision === 2`);
 *   - `modelSha256` matches the package metadata's `onnxSha256`.
 *
 * The distinct-revision probe is a temporary package that reuses the verified
 * model bytes and only changes `sourceRevision` (re-pinned in `sha256sums`), so
 * the cache key — not the weights — is what is being exercised.
 */

import { createHash } from 'node:crypto';
import { copyFile, link, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { NodeRuntime, WeSepExtractor } from '../../src/index.ts';

const { values } = parseArgs({
  options: {
    model: { type: 'string' },
    runs: { type: 'string', default: '2' },
    threads: { type: 'string', default: '4' },
    out: { type: 'string' },
  },
});

function fail(message) {
  console.error(`run-determinism: ${message}`);
  process.exit(1);
}

if (values.model === undefined || values.model === '') fail('--model is required');
if (values.out === undefined || values.out === '') fail('--out is required');

const modelDir = resolve(values.model);
const outPath = resolve(values.out);
const runs = Number.parseInt(values.runs, 10);
const requestedThreads = Number.parseInt(values.threads, 10);
if (!Number.isInteger(runs) || runs < 2) fail(`--runs must be an integer >= 2, got ${String(values.runs)}`);
if (!Number.isInteger(requestedThreads) || requestedThreads <= 0) {
  fail(`--threads must be a positive integer, got ${String(values.threads)}`);
}

function sha256Bytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function sha256Text(text) {
  return sha256Bytes(Buffer.from(text, 'utf8'));
}

function sha256Float32(samples) {
  return sha256Bytes(Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
}

/** Deterministic pseudo-random waveform (no Math.random, no clock). */
function seededWave(samples, seed) {
  const out = new Float32Array(samples);
  let state = seed >>> 0;
  for (let i = 0; i < samples; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out[i] = (state / 0x1_0000_0000) * 2 - 1;
  }
  // Keep amplitude in a speech-like range without changing determinism.
  for (let i = 0; i < samples; i += 1) out[i] *= 0.1;
  return out;
}

async function buildRevisionProbe(sourceDir, modelSha256) {
  const dir = await mkdtemp(join(tmpdir(), 'wesep-determinism-rev-'));
  const modelPath = join(sourceDir, 'model.onnx');
  const probeModel = join(dir, 'model.onnx');
  try {
    await link(modelPath, probeModel);
  } catch {
    await copyFile(modelPath, probeModel);
  }
  const raw = JSON.parse(await readFile(join(sourceDir, 'metadata.json'), 'utf8'));
  const revision = `${String(raw.sourceRevision)}+determinism-probe`;
  const metadataText = `${JSON.stringify({ ...raw, sourceRevision: revision }, null, 2)}\n`;
  await writeFile(join(dir, 'metadata.json'), metadataText);
  const sums = [`${modelSha256}  model.onnx`, `${sha256Text(metadataText)}  metadata.json`];
  await writeFile(join(dir, 'sha256sums'), `${sums.join('\n')}\n`);
  return { dir, revision };
}

try {
  const runtime = new NodeRuntime();
  const extractor = await WeSepExtractor.load({ modelDir, threads: requestedThreads, runtime });
  const info = extractor.info();
  if (typeof info.runtime.version !== 'string' || info.runtime.version.length === 0) {
    throw new Error('CAUSE=runtime-version-missing — the loaded backend did not report a version');
  }

  const mixture = seededWave(16_000 * 3, 0x5eed_0001);
  const reference = seededWave(16_000 * 4, 0x5eed_0002);

  const outputs = [];
  for (let run = 0; run < runs; run += 1) {
    const result = await extractor.extract({ mixture, reference });
    outputs.push(result.audio);
  }
  const sameRevision = runtime.sessionsCreated;

  const outputSha256 = outputs.map((audio) => sha256Float32(audio));
  const uniqueOutputs = new Set(outputSha256).size;
  const first = outputs[0];
  let maxAbsDiff = 0;
  for (const audio of outputs.slice(1)) {
    for (let i = 0; i < first.length; i += 1) {
      const diff = Math.abs(first[i] - audio[i]);
      if (diff > maxAbsDiff) maxAbsDiff = diff;
    }
  }

  const probe = await buildRevisionProbe(modelDir, info.modelSha256);
  let distinctRevision;
  try {
    const probeExtractor = await WeSepExtractor.load({
      modelDir: probe.dir,
      threads: requestedThreads,
      runtime,
    });
    await probeExtractor.extract({ mixture, reference });
    distinctRevision = runtime.sessionsCreated;
  } finally {
    await rm(probe.dir, { recursive: true, force: true });
  }

  const rawMetadata = JSON.parse(await readFile(join(modelDir, 'metadata.json'), 'utf8'));
  const ok = uniqueOutputs === 1 && maxAbsDiff === 0 && sameRevision === 1 && distinctRevision === 2;
  const report = {
    schemaVersion: 1,
    task: 'wesep-b2-extractor',
    measuredAt: new Date().toISOString(),
    modelDir,
    modelPath: join(modelDir, 'model.onnx'),
    family: info.family,
    modelSha256: info.modelSha256,
    metadataOnnxSha256: rawMetadata.onnxSha256,
    modelRevision: info.sourceRevision,
    opset: info.opset,
    runs,
    outputSha256,
    uniqueOutputs,
    maxAbsDiff,
    outputSamples: first.length,
    outputSampleRate: 16_000,
    sessionsCreated: { sameRevision, distinctRevision },
    revisionProbe: { revision: probe.revision, purpose: 'prove the session cache is keyed by revision' },
    threads: info.threads,
    requestedThreads: info.requestedThreads,
    runtimeName: info.runtime.name,
    runtimeVersion: info.runtime.version,
    nodeVersion: process.version,
    input: {
      mixtureSamples: mixture.length,
      referenceSamples: reference.length,
      mixtureSha256: sha256Float32(mixture),
      referenceSha256: sha256Float32(reference),
    },
    exitCode: ok ? 0 : 1,
    howToReproduce: [
      'WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa',
      'node tools/evidence/run-determinism.mjs --model "$WESEP_MODEL_DIR" --runs 2 --out evidence/runtime/determinism.json',
    ],
  };

  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `run-determinism: ${ok ? 'ok' : 'FAILED'} runs=${runs} uniqueOutputs=${uniqueOutputs} ` +
      `maxAbsDiff=${maxAbsDiff} sessions(sameRevision=${sameRevision}, distinctRevision=${distinctRevision}) ` +
      `modelSha256=${report.modelSha256.slice(0, 12)}`,
  );
  if (!ok) process.exit(1);
} catch (error) {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
}
