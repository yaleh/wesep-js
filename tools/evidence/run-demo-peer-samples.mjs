#!/usr/bin/env node
/**
 * Evidence: drive the real local Node web demo over the consumer-confirmed
 * `voice-tse-round1` cross-recording sample set (task
 * `wesep-validate-peer-samples`).
 *
 * Usage (repo root):
 *   WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa
 *   node tools/evidence/run-demo-peer-samples.mjs \
 *     --manifest /home/yale/.local/share/claudecodeui/voice-tse-round1/manifest.json \
 *     --model "$WESEP_MODEL_DIR" \
 *     --out evidence/demo/peer-samples-run.json
 *
 * Starts `demo/web/server.mjs` in-process on `127.0.0.1:0` (the kernel assigns
 * the port; the bound host is read back and asserted) and, per pair, uploads the
 * manifest mixture + 3 s enrollment WAV as real `multipart/form-data`:
 *
 *   POST /api/extract  -> 200 `audio/wav`
 *
 * For each response it records the HTTP status, content-type, the SHA-256 of the
 * returned WAV bytes, the decoded frame count, and the same python comparison the
 * CLI evidence records. The returned bytes are hashed in memory and are never
 * written into the repository. Exits non-zero if any response is not a 200 WAV.
 */

import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';

import { startServer } from '../../demo/web/server.mjs';
import { decodeWav } from '../../src/audio.ts';
import {
  PEER_MANIFEST_PATH,
  REPO_ROOT,
  checkPeer,
  compareToPython,
  enumeratePairs,
  loadPeerManifest,
  peerError,
  pythonArtifacts,
  repoRelative,
  sha256,
  verifyPeerManifest,
  writeEvidenceJson,
} from './peer_samples.mjs';

const { values } = parseArgs({
  options: {
    manifest: { type: 'string', default: PEER_MANIFEST_PATH },
    model: { type: 'string' },
    out: { type: 'string', default: 'evidence/demo/peer-samples-run.json' },
    scope: { type: 'string', default: 'user' },
    threads: { type: 'string', default: '1' },
    'timeout-ms': { type: 'string', default: '180000' },
  },
});

if (values.model === undefined || values.model === '') peerError('demo-model-required', '--model is required');
const threads = Number.parseInt(values.threads, 10);
checkPeer(Number.isInteger(threads) && threads > 0, 'demo-threads', `--threads must be a positive integer, got ${values.threads}`);
const timeoutMs = Number.parseInt(values['timeout-ms'], 10);
checkPeer(Number.isInteger(timeoutMs) && timeoutMs > 0, 'demo-timeout', `--timeout-ms must be positive, got ${values['timeout-ms']}`);

const modelDir = resolve(values.model);
const evidenceOut = resolve(values.out);

const loaded = await loadPeerManifest({ manifestPath: values.manifest });
const manifest = await verifyPeerManifest(loaded);
const pairs = enumeratePairs(loaded, { scope: values.scope });
const pythonAvailable = pairs.every((pair) => pythonArtifacts(pair.id) !== null);

const metadata = JSON.parse((await readFile(`${modelDir}/metadata.json`)).toString('utf8'));
const modelBytes = await readFile(`${modelDir}/model.onnx`);
const modelSha256 = sha256(modelBytes);
checkPeer(
  modelSha256 === metadata.onnxSha256,
  'demo-model-sha-mismatch',
  `${modelDir}/model.onnx hashes to ${modelSha256} but metadata.onnxSha256 is ${String(metadata.onnxSha256)}`,
);

await mkdir(dirname(evidenceOut), { recursive: true });

/** Abort a fetch that outlives its watchdog instead of hanging the run. */
async function postExtract(url, formData, watchdogMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), watchdogMs);
  try {
    return await fetch(url, { method: 'POST', body: formData, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const handle = await startServer({ modelDir, threads, port: 0, host: '127.0.0.1' });
const runs = [];
let failures = 0;

try {
  const boundHost = handle.boundHost;
  const port = handle.port;
  checkPeer(boundHost === '127.0.0.1', 'demo-not-loopback', `boundHost=${boundHost}`);
  checkPeer(Number.isInteger(port) && port > 0, 'demo-port-unassigned', `port=${port}`);
  const base = `http://${boundHost}:${port}/`;

  for (const pair of pairs) {
    const mixtureBytes = await readFile(pair.mixture.path);
    checkPeer(
      sha256(mixtureBytes) === pair.mixture.sha256,
      'demo-mixture-sha-mismatch',
      `${pair.id}: mixture hash disagrees with the manifest`,
    );
    const referenceBytes = await readFile(pair.reference.path);
    const body = new FormData();
    body.append('mixture', new Blob([mixtureBytes], { type: 'audio/wav' }), 'mixture.wav');
    body.append('reference', new Blob([referenceBytes], { type: 'audio/wav' }), 'reference.wav');

    const wallStart = performance.now();
    let response;
    let outputBytes = null;
    let error = null;
    try {
      response = await postExtract(`${base}api/extract`, body, timeoutMs);
      outputBytes = new Uint8Array(await response.arrayBuffer());
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
      response = undefined;
    }
    const wallMs = Number((performance.now() - wallStart).toFixed(3));

    const status = response?.status ?? null;
    const contentType = response?.headers.get('content-type') ?? null;
    let output = null;
    let crossChecks = null;
    if (outputBytes !== null) {
      const outputSha256 = sha256(Buffer.from(outputBytes));
      const decoded = decodeWav(outputBytes, { label: `${pair.id}:demo-output` });
      output = {
        sha256: outputSha256,
        bytes: outputBytes.byteLength,
        frames: decoded.samples.length,
        sampleRate: decoded.sampleRate,
        channels: decoded.channels,
        audioFormat: 'pcm16',
      };
      const reference = decodeWav(referenceBytes, { label: `${pair.id}:reference` });
      const mixture = decodeWav(mixtureBytes, { label: `${pair.id}:mixture` });
      crossChecks = {
        status200: status === 200,
        contentTypeWav: (contentType ?? '').includes('audio/wav'),
        outputEmpty: decoded.samples.length === 0,
        framesMatchMixture: decoded.samples.length === mixture.samples.length,
        referenceWithinWindow: reference.samples.length >= decoded.sampleRate * (metadata.referenceMinSeconds ?? 3),
      };
      output.mixtureFrames = mixture.samples.length;
    }

    const pythonPaths = pythonAvailable ? pythonArtifacts(pair.id) : null;
    const pythonComparison =
      pythonPaths !== null && outputBytes !== null
        ? await compareToPython({
            wavBytes: Buffer.from(outputBytes),
            id: pair.id,
            python: pythonPaths,
            cleanPath: pair.clean,
            mixturePath: pair.mixture.path,
          })
        : null;

    const runOk =
      error === null &&
      crossChecks !== null &&
      crossChecks.status200 === true &&
      crossChecks.contentTypeWav === true &&
      crossChecks.outputEmpty === false &&
      crossChecks.framesMatchMixture === true;
    if (!runOk) failures += 1;

    runs.push({
      id: pair.id,
      target: pair.target,
      scope: pair.scope,
      language: pair.language,
      snrDb: pair.snrDb,
      mixture: {
        path: pair.mixture.path,
        sha256: pair.mixture.sha256,
      },
      reference: {
        path: pair.reference.path,
        source: pair.reference.source,
        sha256: sha256(referenceBytes),
        bytes: referenceBytes.byteLength,
      },
      status,
      contentType,
      contentDisposition: response?.headers.get('content-disposition') ?? null,
      error,
      wallMs,
      ok: runOk,
      outputSha256: output?.sha256 ?? null,
      output,
      crossChecks,
      python: pythonComparison,
    });
  }

  const tempFilesLeft = await handle.tempFiles();
  checkPeer(tempFilesLeft.length === 0, 'demo-temp-left', `temp files remained: ${JSON.stringify(tempFilesLeft)}`);
} finally {
  await handle.close().catch(() => undefined);
}

const pythonReadings = runs.map((entry) => entry.python).filter((entry) => entry !== null && entry !== undefined);
const report = {
  schemaVersion: 1,
  task: 'wesep-validate-peer-samples',
  measuredAt: new Date().toISOString(),
  exitCode: failures === 0 ? 0 : 1,
  scope: values.scope,
  manifest,
  model: {
    dir: modelDir,
    onnxSha256: modelSha256,
    family: metadata.family,
    sourceRevision: metadata.sourceRevision,
    opset: metadata.opset,
    outputNormalization: metadata.outputNormalization,
    maxInputSeconds: metadata.maxInputSeconds,
    referenceMinSeconds: metadata.referenceMinSeconds,
    referenceMaxSeconds: metadata.referenceMaxSeconds,
  },
  threads,
  server: {
    boundHost: handle.boundHost,
    port: handle.port,
    url: handle.url,
    tempRootRemoved: !existsSync(handle.tempRoot),
  },
  pythonOutputs: pythonAvailable ? 'available' : 'not-available',
  runs,
  summary: {
    pairs: pairs.length,
    http200: runs.filter((entry) => entry.status === 200).length,
    ok: runs.filter((entry) => entry.ok === true).length,
    failures,
    pythonComparisons: pythonReadings.length,
    pythonMaxAbsDiff: pythonReadings.length === 0 ? null : Math.max(...pythonReadings.map((entry) => entry.maxAbsDiff)),
    pythonDequantizedMaxAbsDiff:
      pythonReadings.length === 0 ? null : Math.max(...pythonReadings.map((entry) => entry.dequantizedMaxAbsDiff)),
    meanSiSdrIncreaseDb:
      pythonReadings.length === 0
        ? null
        : Number((pythonReadings.reduce((total, entry) => total + entry.siSdrIncreaseDb, 0) / pythonReadings.length).toFixed(6)),
  },
  nodeVersion: process.version,
  command: process.argv.map((argument) => (argument.startsWith(REPO_ROOT) ? repoRelative(argument) : argument)),
  howToReproduce: [
    'WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa',
    'node tools/evidence/run-demo-peer-samples.mjs \\',
    `  --manifest ${PEER_MANIFEST_PATH} \\`,
    '  --model "$WESEP_MODEL_DIR" --out evidence/demo/peer-samples-run.json',
  ],
};

await writeEvidenceJson(evidenceOut, report);
console.log(
  `run-demo-peer-samples: ${report.summary.ok}/${report.summary.pairs} ok, http200=${report.summary.http200}, ` +
    `python=${report.pythonOutputs}, pythonMaxAbsDiff=${String(report.summary.pythonMaxAbsDiff)} LSB, ` +
    `dequantizedMax=${String(report.summary.pythonDequantizedMaxAbsDiff)} LSB`,
);
if (failures !== 0) {
  console.error(`run-demo-peer-samples: ${failures} pair(s) failed — see ${repoRelative(evidenceOut)}`);
  process.exitCode = 1;
}
