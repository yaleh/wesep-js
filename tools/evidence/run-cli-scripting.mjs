#!/usr/bin/env node
/**
 * Evidence: the real `wesep-js` CLI is scriptable — `info`/`extract --json`
 * stdout is machine readable and `--threads` is measured and reported.
 *
 * Usage (repo root):
 *   WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa
 *   node tools/evidence/run-cli-scripting.mjs --model "$WESEP_MODEL_DIR" \
 *     --out evidence/cli/scripting.json
 *
 * What it does:
 *   1. spawns `node --import tsx src/cli.ts info --model <dir> --threads N --json`
 *      and `... extract ... --json` (the real entry point, not a re-implementation);
 *   2. records the **raw stdout** and exit code of each command;
 *   3. parses both stdout strings and cross-checks every identity field against
 *      `metadata.json`, the actual `model.onnx` bytes, and the written WAV;
 *   4. records the measured effective thread count read back from the CLI (it
 *      must be `1..requestedThreads`, not a hard-coded guess);
 *   5. writes `evidence/cli/scripting.json` (AC-013).
 *
 * The extracted WAV is written to a temporary directory outside the repo, so no
 * audio is ever committed. Exits non-zero (and writes no evidence) if any
 * command fails or a cross-check disagrees.
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const REPO_ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const CLI_ENTRY = join(REPO_ROOT, 'src', 'cli.ts');
const SHA256_HEX = /^[0-9a-f]{64}$/;

/**
 * Repo-internal paths are recorded repo-relative so the evidence stays valid
 * after the worktree is removed; paths outside the repo stay absolute.
 */
function repoRelative(path) {
  const rel = relative(REPO_ROOT, resolve(path));
  return rel.startsWith('..') || isAbsolute(rel) ? resolve(path) : rel;
}

const { values } = parseArgs({
  options: {
    model: { type: 'string' },
    mixture: { type: 'string', default: 'test/fixtures/audio/mixture-1s.wav' },
    reference: { type: 'string', default: 'test/fixtures/audio/reference-3s.wav' },
    threads: { type: 'string', default: '4' },
    out: { type: 'string', default: 'evidence/cli/scripting.json' },
    'tmp-dir': { type: 'string' },
  },
});

function fail(message) {
  console.error(`run-cli-scripting: ${message}`);
  process.exit(1);
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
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

function parseJsonObject(stdout, label) {
  let parsed;
  try {
    parsed = JSON.parse(stdout.trim());
  } catch (error) {
    fail(`${label} --json stdout is not a single JSON object: ${error instanceof Error ? error.message : String(error)}\n${stdout}`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail(`${label} --json stdout parsed to ${Array.isArray(parsed) ? 'an array' : typeof parsed}, expected an object`);
  }
  return parsed;
}

const modelDir = resolve(values.model ?? '');
const mixturePath = resolve(values.mixture);
const referencePath = resolve(values.reference);
const requestedThreads = Number.parseInt(values.threads, 10);
const evidenceOut = resolve(values.out);

if (!values.model) fail('--model is required (point it at a real model package, e.g. $WESEP_MODEL_DIR)');
if (!Number.isInteger(requestedThreads) || requestedThreads <= 0) {
  fail(`--threads must be a positive integer, got ${String(values.threads)}`);
}

// The extracted WAV must never land in the repository: default to the OS temp
// root and refuse any --tmp-dir that resolves inside the repo.
const tmpRoot = resolve(values['tmp-dir'] ?? tmpdir());
const tmpRel = relative(REPO_ROOT, tmpRoot);
if (tmpRel === '' || (!tmpRel.startsWith('..') && !isAbsolute(tmpRel))) {
  fail(`--tmp-dir ${tmpRoot} is inside the repository; output audio must stay outside it`);
}

let workDir;
try {
  workDir = await mkdtemp(join(tmpRoot, 'wesep-cli-scripting-'));
} catch (error) {
  fail(`cannot create temp dir under ${tmpRoot}: ${error instanceof Error ? error.message : String(error)}`);
}
const outPath = join(workDir, 'extract.wav');

const infoArgs = ['info', '--model', modelDir, '--threads', String(requestedThreads), '--json'];
const extractArgs = [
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
  String(requestedThreads),
  '--json',
];

let infoRun;
let extractRun;
try {
  infoRun = await runCli(infoArgs, 600_000);
  extractRun = await runCli(extractArgs, 600_000);
} catch (error) {
  await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  fail(error instanceof Error ? error.message : String(error));
}

if (infoRun.code !== 0) {
  process.stderr.write(infoRun.stderr);
  await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  fail(`info exited ${infoRun.code} (signal=${String(infoRun.signal)}); expected 0`);
}
if (extractRun.code !== 0) {
  process.stderr.write(extractRun.stderr);
  await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  fail(`extract exited ${extractRun.code} (signal=${String(extractRun.signal)}); expected 0`);
}

// Both raw stdout strings must be JSON: that is the scriptability contract.
const infoJson = parseJsonObject(infoRun.stdout, 'info');
const extractJson = parseJsonObject(extractRun.stdout, 'extract');

if (infoJson.exitCode !== 0) fail(`info reported exitCode=${String(infoJson.exitCode)}; expected 0`);
if (extractJson.exitCode !== 0) fail(`extract reported exitCode=${String(extractJson.exitCode)}; expected 0`);

// Measured thread count: read back from the CLI, never assumed.
const measuredThreads = infoJson.threads;
if (!Number.isInteger(measuredThreads) || measuredThreads < 1 || measuredThreads > requestedThreads) {
  fail(`measured threads=${String(measuredThreads)} outside 1..${requestedThreads}`);
}
if (extractJson.threads !== measuredThreads) {
  fail(`extract reported threads=${String(extractJson.threads)}, info measured ${measuredThreads}`);
}
if (typeof infoJson.runtimeVersion !== 'string' || infoJson.runtimeVersion.length === 0) {
  fail('info JSON is missing a non-empty runtimeVersion');
}
if (typeof extractJson.runtimeVersion !== 'string' || extractJson.runtimeVersion.length === 0) {
  fail('extract JSON is missing a non-empty runtimeVersion');
}

let metadata;
let modelBytes;
let outputBytes;
try {
  metadata = JSON.parse(await readFile(join(modelDir, 'metadata.json'), 'utf8'));
  modelBytes = await readFile(join(modelDir, 'model.onnx'));
  outputBytes = await readFile(outPath);
} catch (error) {
  await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  fail(`cannot read model metadata / model.onnx / output for cross-checking: ${error instanceof Error ? error.message : String(error)}`);
}

const modelSha256 = sha256(modelBytes);
const metadataOnnxSha256 = String(metadata.onnxSha256 ?? '');
if (modelSha256 !== metadataOnnxSha256) {
  fail(`model.onnx hashes to ${modelSha256} but metadata.json pins ${metadataOnnxSha256}`);
}
if (infoJson.modelSha256 !== modelSha256) {
  fail(`info JSON modelSha256=${String(infoJson.modelSha256)} does not match model.onnx ${modelSha256}`);
}
if (extractJson.modelSha256 !== modelSha256) {
  fail(`extract JSON modelSha256=${String(extractJson.modelSha256)} does not match model.onnx ${modelSha256}`);
}
if (infoJson.modelRevision !== metadata.sourceRevision) {
  fail(`info JSON modelRevision=${String(infoJson.modelRevision)} does not match metadata.sourceRevision=${String(metadata.sourceRevision)}`);
}
if (infoJson.opset !== metadata.opset) {
  fail(`info JSON opset=${String(infoJson.opset)} does not match metadata.opset=${String(metadata.opset)}`);
}

// `outputSha256` is the flat scripting field; it must be a 64-hex hash of the
// file that was actually written and alias the nested `output.sha256`.
const outputSha256 = sha256(outputBytes);
if (!SHA256_HEX.test(String(extractJson.outputSha256 ?? ''))) {
  fail(`extract JSON outputSha256=${JSON.stringify(extractJson.outputSha256)} is not a 64-hex hash`);
}
if (extractJson.outputSha256 !== outputSha256) {
  fail(`extract JSON outputSha256=${extractJson.outputSha256} does not match the written WAV ${outputSha256}`);
}
if (extractJson.output?.sha256 !== outputSha256) {
  fail(`extract JSON output.sha256=${String(extractJson.output?.sha256)} does not match the written WAV ${outputSha256}`);
}

const report = {
  schemaVersion: 1,
  task: 'wesep-cli-scripting-evidence',
  measuredAt: new Date().toISOString(),
  requestedThreads,
  measuredThreads,
  info: {
    exitCode: infoRun.code,
    jsonStdout: infoRun.stdout,
  },
  extract: {
    exitCode: extractRun.code,
    jsonStdout: extractRun.stdout,
  },
  modelDir,
  modelSha256,
  modelRevision: infoJson.modelRevision,
  opset: infoJson.opset,
  family: infoJson.family,
  runtimeName: infoJson.runtimeName,
  runtimeVersion: infoJson.runtimeVersion,
  outputSha256,
  outputFrames: extractJson.output?.frames ?? null,
  sampleRate: extractJson.output?.sampleRate ?? null,
  channels: extractJson.output?.channels ?? null,
  outputPath: outPath,
  mixture: { path: repoRelative(mixturePath), sha256: sha256(await readFile(mixturePath)) },
  reference: { path: repoRelative(referencePath), sha256: sha256(await readFile(referencePath)) },
  commands: {
    info: ['node', '--import', 'tsx', 'src/cli.ts', ...infoArgs],
    extract: [
      'node',
      '--import',
      'tsx',
      'src/cli.ts',
      'extract',
      '--model',
      '$WESEP_MODEL_DIR',
      '--mixture',
      repoRelative(mixturePath),
      '--reference',
      repoRelative(referencePath),
      '--out',
      '<tmp>/extract.wav',
      '--threads',
      String(requestedThreads),
      '--json',
    ],
  },
  howToReproduce: [
    'WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa',
    'node tools/evidence/run-cli-scripting.mjs --model "$WESEP_MODEL_DIR" --out evidence/cli/scripting.json',
  ],
};

await mkdir(dirname(evidenceOut), { recursive: true });
await writeFile(evidenceOut, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `run-cli-scripting: ok threads=${report.measuredThreads}/${report.requestedThreads} ` +
    `modelSha256=${report.modelSha256.slice(0, 12)} outputSha256=${report.outputSha256.slice(0, 12)} ` +
    `infoExit=${infoRun.code} extractExit=${extractRun.code}`,
);
