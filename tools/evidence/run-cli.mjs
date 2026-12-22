#!/usr/bin/env node
/**
 * Evidence: run the real `wesep-js` CLI extract end to end and record the result.
 *
 * Usage (repo root):
 *   WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa
 *   node tools/evidence/run-cli.mjs --model "$WESEP_MODEL_DIR" \
 *     --mixture test/fixtures/audio/mixture-1s.wav \
 *     --reference test/fixtures/audio/reference-3s.wav \
 *     --out /tmp/wesep-cli-out.wav
 *
 * What it does:
 *   1. spawns `node --import tsx src/cli.ts extract ... --json` (the real entry
 *      point, not a re-implementation);
 *   2. independently hashes the model (`model.onnx`) and the output WAV, and
 *      parses the output WAV header (must be 16 kHz mono PCM16);
 *   3. cross-checks the CLI's self-reported frames/identity against those
 *      independent readings;
 *   4. writes `evidence/cli/extract-run.json` with model/output SHA-256, frame
 *      count, sample rate, channels and exit code.
 *
 * Exits non-zero (and writes no evidence) if the CLI fails or any cross-check
 * disagrees. Every value recorded is read back from disk or from the CLI — none
 * is hard-coded.
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const REPO_ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const CLI_ENTRY = join(REPO_ROOT, 'src', 'cli.ts');

/**
 * Repo-internal paths are recorded repo-relative so the evidence stays valid
 * after the worktree is removed; paths outside the repo (the model package and
 * the /tmp output) stay absolute.
 */
function repoRelative(path) {
  const rel = relative(REPO_ROOT, resolve(path));
  return rel.startsWith('..') ? resolve(path) : rel;
}

const { values } = parseArgs({
  options: {
    model: { type: 'string' },
    mixture: { type: 'string', default: 'test/fixtures/audio/mixture-1s.wav' },
    reference: { type: 'string', default: 'test/fixtures/audio/reference-3s.wav' },
    out: { type: 'string' },
    threads: { type: 'string', default: '1' },
    'evidence-out': { type: 'string', default: 'evidence/cli/extract-run.json' },
  },
});

function fail(message) {
  console.error(`run-cli: ${message}`);
  process.exit(1);
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Parse a canonical PCM WAV header; returns format + frame count. */
function readWavHeader(bytes) {
  if (bytes.length < 12) throw new Error('output WAV is shorter than a RIFF header');
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('output is not a RIFF/WAVE file');
  }
  let format = null;
  let dataBytes = null;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = bytes.toString('ascii', offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (body + size > bytes.length) throw new Error(`output WAV chunk ${JSON.stringify(id)} overruns the file`);
    if (id === 'fmt ' && format === null) {
      format = {
        audioFormat: bytes.readUInt16LE(body),
        channels: bytes.readUInt16LE(body + 2),
        sampleRate: bytes.readUInt32LE(body + 4),
        blockAlign: bytes.readUInt16LE(body + 12),
        bitsPerSample: bytes.readUInt16LE(body + 14),
      };
    } else if (id === 'data' && dataBytes === null) {
      dataBytes = size;
    }
    offset = body + size + (size % 2);
  }
  if (format === null) throw new Error('output WAV has no fmt chunk');
  if (dataBytes === null) throw new Error('output WAV has no data chunk');
  const frameBytes = format.channels * (format.bitsPerSample / 8);
  if (frameBytes <= 0 || dataBytes % frameBytes !== 0) throw new Error('output WAV data is not a whole number of frames');
  return { ...format, frames: dataBytes / frameBytes };
}

/** Spawn the CLI and collect its exit code and streams (bounded by a watchdog). */
function runCli(args, timeoutMs) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', CLI_ENTRY, ...args], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`CLI timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolvePromise({ code: code ?? (signal ? 1 : 0), signal, stdout, stderr });
    });
  });
}

const modelDir = resolve(values.model ?? '');
const mixturePath = resolve(values.mixture);
const referencePath = resolve(values.reference);
const outPath = resolve(values.out ?? '');
const evidenceOut = resolve(values['evidence-out']);
const threads = Number.parseInt(values.threads, 10);

if (!values.model) fail('--model is required');
if (!values.out) fail('--out is required');
if (!Number.isInteger(threads) || threads <= 0) fail(`--threads must be a positive integer, got ${String(values.threads)}`);

const args = [
  'extract',
  '--model',
  modelDir,
  '--mixture',
  mixturePath,
  '--reference',
  referencePath,
  '--out',
  outPath,
  '--threads',
  String(threads),
  '--json',
];

let run;
const wallStart = performance.now();
try {
  run = await runCli(args, 600_000);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
const cliWallMs = Number((performance.now() - wallStart).toFixed(3));

if (run.code !== 0) {
  process.stderr.write(run.stderr);
  fail(`CLI exited ${run.code} (signal=${String(run.signal)}); expected 0`);
}

let cliReport;
try {
  cliReport = JSON.parse(run.stdout.trim());
} catch (error) {
  fail(`CLI stdout was not a single JSON object: ${error instanceof Error ? error.message : String(error)}\n${run.stdout}`);
}
if (cliReport === null || typeof cliReport !== 'object' || cliReport.exitCode !== 0) {
  fail(`CLI reported exitCode=${String(cliReport?.exitCode)}; expected 0`);
}

const modelPath = join(modelDir, 'model.onnx');
let modelBytes;
let metadata;
let outputBytes;
try {
  modelBytes = await readFile(modelPath);
  metadata = JSON.parse(await readFile(join(modelDir, 'metadata.json'), 'utf8'));
  outputBytes = await readFile(outPath);
} catch (error) {
  fail(`cannot read model/output for hashing: ${error instanceof Error ? error.message : String(error)}`);
}

const modelSha256 = sha256(modelBytes);
const metadataOnnxSha256 = String(metadata.onnxSha256 ?? '');
if (modelSha256 !== metadataOnnxSha256) {
  fail(`model.onnx hashes to ${modelSha256} but metadata.json pins ${metadataOnnxSha256}`);
}

const header = readWavHeader(outputBytes);
if (header.sampleRate !== 16_000) fail(`output sampleRate=${header.sampleRate}, expected 16000`);
if (header.channels !== 1) fail(`output channels=${header.channels}, expected 1`);
if (!Number.isInteger(header.frames) || header.frames <= 0) fail(`output frames=${header.frames}, expected a positive integer`);
if (header.audioFormat !== 1 || header.bitsPerSample !== 16) {
  fail(`output WAV is format=${header.audioFormat}/${header.bitsPerSample} bit, expected PCM16`);
}

// Cross-check the CLI's self-report against the independent header/hash readings.
if (cliReport.output?.frames !== header.frames) {
  fail(`CLI reported ${cliReport.output?.frames} frames, header shows ${header.frames}`);
}
if (cliReport.output?.sha256 !== sha256(outputBytes)) {
  fail('CLI-reported output sha256 does not match the written file');
}
if (cliReport.modelSha256 !== modelSha256) {
  fail('CLI-reported modelSha256 does not match model.onnx');
}

const report = {
  schemaVersion: 1,
  task: 'wesep-cli-tse',
  measuredAt: new Date().toISOString(),
  exitCode: 0,
  modelDir,
  modelPath,
  family: cliReport.family ?? metadata.family,
  modelSha256,
  modelRevision: cliReport.modelRevision ?? metadata.sourceRevision,
  opset: cliReport.opset ?? metadata.opset,
  threads: cliReport.threads,
  requestedThreads: cliReport.requestedThreads,
  runtimeName: cliReport.runtimeName,
  runtimeVersion: cliReport.runtimeVersion,
  mixture: { path: repoRelative(mixturePath), sha256: sha256(await readFile(mixturePath)) },
  reference: { path: repoRelative(referencePath), sha256: sha256(await readFile(referencePath)) },
  outputPath: outPath,
  outputSha256: sha256(outputBytes),
  outputFrames: header.frames,
  sampleRate: header.sampleRate,
  channels: header.channels,
  audioFormat: 'pcm16',
  durationSeconds: header.frames / header.sampleRate,
  cliExitCode: run.code,
  cliWallMs,
  timings: { ...(cliReport.timings ?? {}), cliWallMs },
  nodeVersion: process.version,
  command: [
    'node',
    '--import',
    'tsx',
    'src/cli.ts',
    ...args.map((arg) => (arg === mixturePath || arg === referencePath ? repoRelative(arg) : arg)),
  ],
  howToReproduce: [
    'WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa',
    'node tools/evidence/run-cli.mjs --model "$WESEP_MODEL_DIR" \\',
    '  --mixture test/fixtures/audio/mixture-1s.wav \\',
    '  --reference test/fixtures/audio/reference-3s.wav --out /tmp/wesep-cli-out.wav',
  ],
};

await mkdir(dirname(evidenceOut), { recursive: true });
await writeFile(evidenceOut, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `run-cli: ok frames=${report.outputFrames} sampleRate=${report.sampleRate} channels=${report.channels} ` +
    `modelSha256=${report.modelSha256.slice(0, 12)} outputSha256=${report.outputSha256.slice(0, 12)}`,
);
