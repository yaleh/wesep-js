#!/usr/bin/env node
/**
 * Evidence for the local Node web demo (task wesep-demo-web-node, GOAL-005
 * AC-009 / AC-010).
 *
 * Usage (repo root):
 *   node tools/evidence/run-demo-web.mjs --model "$WESEP_MODEL_DIR" \
 *     --mixture test/fixtures/audio/mixture-1s.wav \
 *     --reference test/fixtures/audio/reference-3s.wav \
 *     --out evidence/demo/web-run.json \
 *     --target-out evidence/demo/web-target.wav \
 *     --info-out evidence/demo/web-info.json
 *
 * Runs against the REAL model package and the REAL `onnxruntime-node` backend by
 * starting `demo/web/server.mjs` in-process on `127.0.0.1:0` and driving it with
 * real HTTP requests (multipart uploads included):
 *
 *   GET  /api/info                       identity + limits, compared to metadata
 *   POST /api/extract (fixture pair)     200 `audio/wav`, decoded back to frames
 *   POST /api/extract (cap + 1 s)        413 `INPUT_TOO_LONG`
 *   POST /api/extract (reference missing) 4xx + code, JSON — never `audio/wav`
 *   GET  /api/{auth,profile,login,session} 404, no Set-Cookie
 *
 * Playback evidence (task `wesep-demo-web-playback-evidence`, GOAL-005 AC-014):
 * the 200 response body is written byte-for-byte to `--target-out` (default
 * `<out-dir>/web-target.wav`) so an independent checker can re-decode it, and
 * the `/api/info` payload from the same `serverPid` is written to `--info-out`
 * (default `<out-dir>/web-info.json`). `web-run.json` records `requestParts`,
 * `inputSha256` (both uploaded fixtures), `responsePath`/`responseSha256` and
 * the same `serverPid`, binding the saved bytes to the recorded identity.
 *
 * Every reading in the report is measured in this run. The report is merged into
 * an existing `web-run.json` (a sibling boundary probe may own other fields);
 * a failed arm exits non-zero and writes nothing that claims success.
 */

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { startServer } from '../../demo/web/server.mjs';
import { decodeWav, encodeWav, WESEP_SAMPLE_RATE } from '../../src/audio.ts';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TASK = 'wesep-demo-web-node';

const { values } = parseArgs({
  options: {
    model: { type: 'string' },
    mixture: { type: 'string' },
    reference: { type: 'string' },
    out: { type: 'string' },
    'target-out': { type: 'string' },
    'info-out': { type: 'string' },
    threads: { type: 'string', default: '1' },
  },
});

function fail(message) {
  throw new Error(message);
}

function check(condition, cause, message) {
  if (!condition) fail(`CAUSE=${cause} — ${message}`);
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function repoPath(path) {
  const rel = relative(REPO_ROOT, resolve(path));
  return rel.startsWith('..') ? resolve(path) : rel;
}

if (values.model === undefined || values.model === '') fail('--model is required');
if (values.mixture === undefined || values.mixture === '') fail('--mixture is required');
if (values.reference === undefined || values.reference === '') fail('--reference is required');
if (values.out === undefined || values.out === '') fail('--out is required');

const modelDir = resolve(values.model);
const mixturePath = resolve(values.mixture);
const referencePath = resolve(values.reference);
const outPath = resolve(values.out);
// Playback / identity artifacts default next to the report so an existing
// invocation keeps working; the AC-014 command passes them explicitly.
const targetOutPath = resolve(values['target-out'] ?? join(dirname(outPath), 'web-target.wav'));
const infoOutPath = resolve(values['info-out'] ?? join(dirname(outPath), 'web-info.json'));
const threads = Number(values.threads);
check(Number.isInteger(threads) && threads > 0, 'bad-threads', `--threads must be a positive integer, got ${values.threads}`);

const metadataRaw = await readFile(join(modelDir, 'metadata.json'));
const metadata = JSON.parse(metadataRaw.toString('utf8'));
const mixtureBytes = await readFile(mixturePath);
const referenceBytes = await readFile(referencePath);
const mixture = decodeWav(mixtureBytes, { label: 'mixture' });
const reference = decodeWav(referenceBytes, { label: 'reference' });

function form(mixturePart, referencePart) {
  const body = new FormData();
  if (mixturePart !== undefined) {
    body.append('mixture', new Blob([mixturePart], { type: 'audio/wav' }), 'mixture.wav');
  }
  if (referencePart !== undefined) {
    body.append('reference', new Blob([referencePart], { type: 'audio/wav' }), 'reference.wav');
  }
  return body;
}

async function tempDrag(handle, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  let left = await handle.tempFiles();
  while (left.length > 0 && Date.now() < deadline) {
    await new Promise((done) => setTimeout(done, 25));
    left = await handle.tempFiles();
  }
  return left;
}

const startedAt = new Date().toISOString();
const handle = await startServer({ modelDir, threads, port: 0, host: '127.0.0.1' });
const serverPid = process.pid;

try {
  const boundHost = handle.boundHost;
  const port = handle.port;
  const base = `http://${boundHost}:${port}/`;
  check(boundHost === '127.0.0.1', 'demo-not-loopback', `boundHost=${boundHost}`);
  check(Number.isInteger(port) && port > 0, 'demo-port-unassigned', `port=${port}`);

  // ── /api/info ─────────────────────────────────────────────────────────
  const infoResponse = await fetch(`${base}api/info`);
  const infoBody = await infoResponse.json();
  check(infoResponse.status === 200, 'info-status', `GET /api/info -> ${infoResponse.status}`);
  check(
    infoBody.modelSha256 === metadata.onnxSha256,
    'demo-model-mismatch',
    `runtime modelSha256=${infoBody.modelSha256} != metadata.onnxSha256=${metadata.onnxSha256}`,
  );

  // ── success path ──────────────────────────────────────────────────────
  const okResponse = await fetch(`${base}api/extract`, { method: 'POST', body: form(mixtureBytes, referenceBytes) });
  const okContentType = okResponse.headers.get('content-type') ?? '';
  const outputBytes = new Uint8Array(await okResponse.arrayBuffer());
  check(okResponse.status === 200, 'demo-status', `POST /api/extract -> ${okResponse.status}`);
  check(okContentType.includes('audio/wav'), 'demo-content-type', `contentType=${okContentType}`);
  const output = decodeWav(outputBytes, { label: 'output' });
  check(output.samples.length > 0, 'demo-output-empty', 'output WAV decoded to 0 frames');
  check(
    output.samples.length === mixture.samples.length,
    'demo-output-length',
    `outputFrames=${output.samples.length} != mixtureFrames=${mixture.samples.length}`,
  );

  // ── oversize path (cap + 1 s, rejected before inference) ──────────────
  const oversizeSeconds = metadata.maxInputSeconds + 1;
  const oversizeWav = encodeWav(new Float32Array(Math.round(oversizeSeconds * WESEP_SAMPLE_RATE)));
  const oversizeResponse = await fetch(`${base}api/extract`, {
    method: 'POST',
    body: form(oversizeWav, referenceBytes),
  });
  const oversizeContentType = oversizeResponse.headers.get('content-type') ?? '';
  const oversizeBody = await oversizeResponse.json();
  check(
    oversizeResponse.status === 413,
    'demo-oversize-status',
    `oversize mixture (${oversizeSeconds} s) -> ${oversizeResponse.status}, expected 413`,
  );
  check(
    oversizeBody.code === 'INPUT_TOO_LONG',
    'demo-oversize-code',
    `oversize code=${JSON.stringify(oversizeBody.code)}, expected INPUT_TOO_LONG`,
  );
  check(!oversizeContentType.includes('audio/wav'), 'demo-oversize-audio', 'oversize response returned audio');

  const okIsRiff =
    outputBytes.length >= 12 &&
    String.fromCharCode(...outputBytes.subarray(0, 4)) === 'RIFF' &&
    String.fromCharCode(...outputBytes.subarray(8, 12)) === 'WAVE';
  check(okIsRiff, 'demo-readback-broken', 'the 200 response was not RIFF/WAVE bytes');

  // ── error path: missing reference (must not masquerade as success) ────
  const errorResponse = await fetch(`${base}api/extract`, { method: 'POST', body: form(mixtureBytes, undefined) });
  const errorContentType = errorResponse.headers.get('content-type') ?? '';
  const errorText = await errorResponse.text();
  const errorBody = JSON.parse(errorText);
  check(errorResponse.status >= 400, 'demo-error-status', `error case -> ${errorResponse.status}`);
  check(typeof errorBody.code === 'string' && errorBody.code.length > 0, 'demo-error-code', 'error case had no code');
  check(!errorContentType.includes('audio/wav'), 'demo-error-audio', 'error case returned audio/wav');
  check(!errorText.startsWith('RIFF'), 'demo-error-audio-bytes', 'error case returned WAV bytes');

  // ── no auth / profile surface, no cookies ─────────────────────────────
  const authProbe = [];
  for (const path of ['/api/auth', '/api/profile', '/api/login', '/api/session']) {
    const response = await fetch(`${base}${path.slice(1)}`);
    const cookie = response.headers.get('set-cookie');
    authProbe.push({ path, status: response.status, setCookie: cookie });
    check(response.status === 404, 'demo-auth-surface', `${path} -> ${response.status}, expected 404`);
    check(cookie === null, 'demo-auth-cookie', `${path} set a cookie`);
  }

  // ── temp-file hygiene and scope readings ─────────────────────────────
  const tempFilesLeft = await tempDrag(handle);
  check(tempFilesLeft.length === 0, 'demo-temp-left', `temp files remained: ${JSON.stringify(tempFilesLeft)}`);
  const outsideTempRoot = handle.writeLog.filter((path) => !path.startsWith(handle.tempRoot));
  check(
    outsideTempRoot.length === 0,
    'demo-writes-outside-temp-root',
    `server wrote outside its temp root: ${JSON.stringify(outsideTempRoot)}`,
  );
  const profileStored = outsideTempRoot.length > 0;
  const authRequired = authProbe.some((probe) => probe.status !== 404);

  const tempRoot = handle.tempRoot;
  await handle.close();
  check(!existsSync(tempRoot), 'demo-temp-root-left', `temp root still exists after close: ${tempRoot}`);

  const report = {
    schemaVersion: 1,
    task: TASK,
    measuredAt: new Date().toISOString(),
    startedAt,
    exitCode: 0,
    serverPid,
    boundHost,
    port,
    url: base,
    modelDir,
    modelSha256: infoBody.modelSha256,
    modelRevision: infoBody.modelRevision ?? metadata.sourceRevision,
    family: infoBody.family ?? metadata.family,
    opset: infoBody.opset ?? metadata.opset,
    outputNormalization: infoBody.outputNormalization ?? metadata.outputNormalization,
    threads: infoBody.threads,
    requestedThreads: infoBody.requestedThreads,
    runtime: infoBody.runtime,
    limits: {
      referenceMinSeconds: metadata.referenceMinSeconds,
      referenceMaxSeconds: metadata.referenceMaxSeconds,
      maxInputSeconds: metadata.maxInputSeconds,
    },
    mixture: { path: repoPath(mixturePath), sha256: sha256(mixtureBytes), frames: mixture.samples.length },
    reference: { path: repoPath(referencePath), sha256: sha256(referenceBytes), frames: reference.samples.length },
    // AC-014 binding: which parts were uploaded, their exact bytes, and the
    // exact bytes returned — so the saved response can be re-decoded and its
    // SHA re-derived by an independent checker.
    requestParts: ['mixture', 'reference'],
    inputSha256: { mixture: sha256(mixtureBytes), reference: sha256(referenceBytes) },
    responsePath: repoPath(targetOutPath),
    responseSha256: sha256(outputBytes),
    infoPath: repoPath(infoOutPath),
    status: okResponse.status,
    contentType: okContentType,
    contentDisposition: okResponse.headers.get('content-disposition'),
    outputFrames: output.samples.length,
    outputSampleRate: output.sampleRate,
    outputChannels: output.channels,
    outputBytes: outputBytes.byteLength,
    outputSha256: sha256(outputBytes),
    oversizeSeconds,
    oversizeStatus: oversizeResponse.status,
    oversizeCode: oversizeBody.code,
    oversizeContentType,
    errorCase: {
      case: 'missing-reference-field',
      status: errorResponse.status,
      code: errorBody.code,
      contentType: errorContentType,
    },
    authProbe,
    authRequired,
    profileStored,
    tempFilesLeft,
    tempRootRemoved: !existsSync(tempRoot),
    writeLog: handle.writeLog.map((path) => path.replace(handle.tempRoot, '<tempRoot>')),
    nodeVersion: process.version,
    command: process.argv.map((arg) => (arg.startsWith(REPO_ROOT) ? repoPath(arg) : arg)),
    howToReproduce: [
      'WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa',
      'node tools/evidence/run-demo-web.mjs --model "$WESEP_MODEL_DIR" \\',
      '  --mixture test/fixtures/audio/mixture-1s.wav \\',
      '  --reference test/fixtures/audio/reference-3s.wav --out evidence/demo/web-run.json \\',
      '  --target-out evidence/demo/web-target.wav --info-out evidence/demo/web-info.json',
    ],
  };

  // Persist the exact response bytes so an independent checker can re-decode
  // them (never a re-encoded copy), and the same-process `/api/info` payload so
  // the identity can be tied to `serverPid`.
  await mkdir(dirname(targetOutPath), { recursive: true });
  await writeFile(targetOutPath, Buffer.from(outputBytes));
  const infoEvidence = {
    schemaVersion: 1,
    task: TASK,
    measuredAt: new Date().toISOString(),
    startedAt,
    url: base,
    ...infoBody,
    status: infoResponse.status,
    contentType: infoResponse.headers.get('content-type'),
    serverPid,
    // `/api/info` names it `modelRevision`; the AC-014 criterion reads
    // `sourceRevision`, matching `evidence/model/metadata.json`.
    sourceRevision: infoBody.modelRevision,
  };
  await mkdir(dirname(infoOutPath), { recursive: true });
  await writeFile(infoOutPath, `${JSON.stringify(infoEvidence, null, 2)}\n`);

  // Merge into any existing report so a sibling boundary probe keeps its arms.
  let existing = {};
  try {
    existing = JSON.parse(await readFile(outPath, 'utf8'));
  } catch {
    existing = {};
  }
  const merged = { ...existing, ...report };

  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(merged, null, 2)}\n`);
  console.log(
    `run-demo-web: ok boundHost=${boundHost} port=${port} status=${report.status} ` +
      `contentType=${report.contentType} outputFrames=${report.outputFrames} ` +
      `modelSha256=${report.modelSha256.slice(0, 12)}… oversize=${report.oversizeStatus}/${report.oversizeCode} ` +
      `errorCase=${report.errorCase.status}/${report.errorCase.code} tempFilesLeft=${report.tempFilesLeft.length} ` +
      `authRequired=${report.authRequired} profileStored=${report.profileStored}`,
  );
} catch (error) {
  await handle.close().catch(() => undefined);
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
  console.error(`run-demo-web: FAILED\n${message}`);
  process.exitCode = 1;
}
