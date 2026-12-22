#!/usr/bin/env node
/**
 * Evidence: run the real `wesep-js` CLI `extract` over the consumer-confirmed
 * `voice-tse-round1` cross-recording sample set (task
 * `wesep-validate-peer-samples`).
 *
 * Usage (repo root):
 *   WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa
 *   node tools/evidence/run-cli-peer-samples.mjs \
 *     --manifest /home/yale/.local/share/claudecodeui/voice-tse-round1/manifest.json \
 *     --model "$WESEP_MODEL_DIR" \
 *     --out evidence/cli/peer-samples-run.json
 *
 * What it does, per pair:
 *   1. verifies the manifest identity/structure and every mixture/fixture hash;
 *   2. spawns `node --import tsx src/cli.ts extract ... --json` (the real entry
 *      point, not a re-implementation) with the manifest mixture and the 3 s
 *      enrollment WAV;
 *   3. independently hashes the output WAV, parses its PCM16 header, and
 *      cross-checks the CLI's self-report;
 *   4. compares the 16-bit PCM output against the python WeSep raw signal
 *      (`signals/<id>.npy`) on the PCM grid (threshold arm) and in dequantised
 *      units (disclosed residue), plus SI-SDR / SI-SDRi against the python
 *      receipt;
 *   5. for the worst-deviating pair only, re-runs the CLI with the python
 *      reference WAV to attribute the residue to reference quantisation rather
 *      than model divergence.
 *
 * Audio never enters the repository: outputs are written under
 * `--audio-dir` (default /home/yale/.local/share/claudecodeui/voice-tse-cli-demo)
 * with 0700/0600 permissions, and only JSON evidence is written to `--out`.
 *
 * Exits non-zero if any pair fails or any cross-check disagrees; the evidence
 * file is still written so a failure can be reported honestly.
 */

import { spawn } from 'node:child_process';
import { chmod, mkdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';

import { decodeWav } from '../../src/audio.ts';
import {
  PEER_MANIFEST_PATH,
  PEER_OUTPUT_ROOT,
  REPO_ROOT,
  checkPeer,
  compareToPython,
  ensurePrivateDir,
  enumeratePairs,
  loadPeerManifest,
  pcm16Code,
  peerError,
  pythonArtifacts,
  pythonReferencePath,
  readPcm16,
  referenceDeltaLsb,
  repoRelative,
  sha256,
  verifyPeerManifest,
  writeEvidenceJson,
} from './peer_samples.mjs';

const CLI_ENTRY = join(REPO_ROOT, 'src', 'cli.ts');

const { values } = parseArgs({
  options: {
    manifest: { type: 'string', default: PEER_MANIFEST_PATH },
    model: { type: 'string' },
    out: { type: 'string', default: 'evidence/cli/peer-samples-run.json' },
    'audio-dir': { type: 'string', default: process.env.WESEP_PEER_AUDIO_DIR ?? PEER_OUTPUT_ROOT },
    scope: { type: 'string', default: 'user' },
    threads: { type: 'string', default: '1' },
    'timeout-ms': { type: 'string', default: '180000' },
  },
});

if (values.model === undefined || values.model === '') peerError('cli-model-required', '--model is required');
const threads = Number.parseInt(values.threads, 10);
checkPeer(Number.isInteger(threads) && threads > 0, 'cli-threads', `--threads must be a positive integer, got ${values.threads}`);
const timeoutMs = Number.parseInt(values['timeout-ms'], 10);
checkPeer(Number.isInteger(timeoutMs) && timeoutMs > 0, 'cli-timeout', `--timeout-ms must be positive, got ${values['timeout-ms']}`);

const modelDir = resolve(values.model);
const audioDir = resolve(values['audio-dir']);
const evidenceOut = resolve(values.out);

/** Run the CLI once; resolves with the exit code and streams even on failure. */
function runCli(args, watchdogMs) {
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
      reject(new Error(`CLI timed out after ${watchdogMs} ms: ${args.join(' ')}`));
    }, watchdogMs);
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

function cliArgs(pair, referencePath, outPath) {
  return [
    'extract',
    '--model',
    modelDir,
    '--mixture',
    pair.mixture.path,
    '--reference',
    referencePath,
    '--out',
    outPath,
    '--threads',
    String(threads),
    '--json',
  ];
}

async function extractPair(pair, referencePath, outPath) {
  const wallStart = performance.now();
  const run = await runCli(cliArgs(pair, referencePath, outPath), timeoutMs);
  const wallMs = Number((performance.now() - wallStart).toFixed(3));
  let report = null;
  try {
    report = JSON.parse(run.stdout.trim());
  } catch {
    report = null;
  }
  return { run, wallMs, report, outPath };
}

const loaded = await loadPeerManifest({ manifestPath: values.manifest });
const manifest = await verifyPeerManifest(loaded);
const pairs = enumeratePairs(loaded, { scope: values.scope });
const pythonAvailable = pairs.every((pair) => pythonArtifacts(pair.id) !== null);

// Model identity is measured, never copied from the task body.
const modelOnnxPath = join(modelDir, 'model.onnx');
const modelBytes = await readFile(modelOnnxPath);
const modelSha256 = sha256(modelBytes);
const metadata = JSON.parse((await readFile(join(modelDir, 'metadata.json'))).toString('utf8'));
checkPeer(
  modelSha256 === metadata.onnxSha256,
  'cli-model-sha-mismatch',
  `${modelOnnxPath} hashes to ${modelSha256} but metadata.onnxSha256 is ${String(metadata.onnxSha256)}`,
);

await ensurePrivateDir(audioDir);
await mkdir(dirname(evidenceOut), { recursive: true });

const runs = [];
let failures = 0;

for (const pair of pairs) {
  const mixtureBytes = await readFile(pair.mixture.path);
  const mixtureSha256 = sha256(mixtureBytes);
  checkPeer(
    mixtureSha256 === pair.mixture.sha256,
    'cli-mixture-sha-mismatch',
    `${pair.id}: ${pair.mixture.path} hashes to ${mixtureSha256}, manifest pins ${pair.mixture.sha256}`,
  );
  const mixture = decodeWav(mixtureBytes, { label: `${pair.id}:mixture` });
  const referenceBytes = await readFile(pair.reference.path);
  const reference = decodeWav(referenceBytes, { label: `${pair.id}:reference` });

  const outPath = join(audioDir, `${pair.id}.wav`);
  let attempt;
  try {
    attempt = await extractPair(pair, pair.reference.path, outPath);
  } catch (error) {
    failures += 1;
    runs.push({
      id: pair.id,
      target: pair.target,
      scope: pair.scope,
      snrDb: pair.snrDb,
      exitCode: null,
      error: error instanceof Error ? error.message : String(error),
      outputSha256: null,
      python: null,
    });
    continue;
  }

  const { run, wallMs, report } = attempt;
  let outputBytes = null;
  try {
    outputBytes = await readFile(outPath);
    await chmod(outPath, 0o600);
  } catch {
    outputBytes = null;
  }

  let output = null;
  let crossChecks = null;
  if (outputBytes !== null) {
    const outputPcm = readPcm16(outputBytes);
    const outputFloat = decodeWav(outputBytes, { label: `${pair.id}:output` });
    crossChecks = {
      exitCodeZero: run.code === 0,
      reportParsed: report !== null && report.ok === true,
      reportExitCodeZero: report?.exitCode === 0,
      reportShaMatchesFile: report?.output?.sha256 === sha256(outputBytes),
      reportFramesMatchFile: report?.output?.frames === outputPcm.length,
      reportModelShaMatches: report?.modelSha256 === modelSha256,
      framesMatchMixture: outputPcm.length === mixture.samples.length,
      pcmAnswersGrid: outputPcm.every((code, index) => code === pcm16Code(outputFloat.samples[index])),
      sampleRate: outputFloat.sampleRate,
      channels: outputFloat.channels,
    };
    output = {
      path: outPath,
      sha256: sha256(outputBytes),
      bytes: outputBytes.byteLength,
      frames: outputPcm.length,
      sampleRate: outputFloat.sampleRate,
      channels: outputFloat.channels,
      audioFormat: 'pcm16',
      durationSeconds: outputPcm.length / outputFloat.sampleRate,
      privateMode: '0600',
    };
  }

  const pythonPaths = pythonAvailable ? pythonArtifacts(pair.id) : null;
  const pythonReference = pythonReferencePath(pair.target);
  let pythonComparison = null;
  let referenceDelta = null;
  if (pythonPaths !== null && outputBytes !== null) {
    pythonComparison = await compareToPython({
      wavBytes: outputBytes,
      id: pair.id,
      python: pythonPaths,
      cleanPath: pair.clean,
      mixturePath: pair.mixture.path,
    });
    if (pythonReference !== null) {
      referenceDelta = referenceDeltaLsb(readPcm16(referenceBytes), readPcm16(await readFile(pythonReference)));
    }
  }

  const runOk =
    run.code === 0 &&
    outputBytes !== null &&
    crossChecks !== null &&
    Object.entries(crossChecks)
      .filter(([key]) => key !== 'sampleRate' && key !== 'channels')
      .every(([, ok]) => ok === true);
  if (!runOk) failures += 1;

  runs.push({
    id: pair.id,
    target: pair.target,
    scope: pair.scope,
    language: pair.language,
    snrDb: pair.snrDb,
    evaluationSeconds: pair.evaluationSeconds,
    mixture: {
      path: pair.mixture.path,
      sha256: mixtureSha256,
      frames: mixture.samples.length,
      sampleRate: mixture.sampleRate,
      channels: mixture.channels,
    },
    reference: {
      path: pair.reference.path,
      source: pair.reference.source,
      mode: pair.reference.mode,
      sha256: sha256(referenceBytes),
      frames: reference.samples.length,
      sampleRate: reference.sampleRate,
      channels: reference.channels,
      pythonReferencePath: pythonReference,
      deltaVsPythonReference: referenceDelta,
    },
    exitCode: run.code,
    signal: run.signal,
    wallMs,
    ok: runOk,
    stdoutSha256: sha256(Buffer.from(run.stdout, 'utf8')),
    stderr: run.stderr === '' ? null : run.stderr,
    report,
    crossChecks,
    outputSha256: output?.sha256 ?? null,
    output,
    python: pythonComparison,
  });
}

// ── Attribution: worst dequantised residue, re-run with the python reference ─
let attribution = null;
if (pythonAvailable) {
  const worst = runs
    .filter((entry) => entry.python !== null && entry.python !== undefined)
    .reduce((best, entry) => (best === null || entry.python.dequantizedMaxAbsDiff > best.python.dequantizedMaxAbsDiff ? entry : best), null);
  const pythonReference = worst === null ? null : pythonReferencePath(worst.target);
  if (worst !== null && pythonReference !== null) {
    const pair = pairs.find((candidate) => candidate.id === worst.id);
    const referenceBytes = await readFile(pythonReference);
    const reference = decodeWav(referenceBytes, { label: `${worst.id}:python-reference` });
    const outPath = join(audioDir, `attribution-${worst.id}.wav`);
    const attempt = await extractPair(pair, pythonReference, outPath);
    if (attempt.run.code === 0) {
      const bytes = await readFile(outPath);
      await chmod(outPath, 0o600);
      const compared = await compareToPython({
        wavBytes: bytes,
        id: worst.id,
        python: pythonArtifacts(worst.id),
        cleanPath: pair.clean,
        mixturePath: pair.mixture.path,
      });
      attribution = {
        pair: worst.id,
        reason:
          'the manifest enrollment WAV and the python reference WAV differ by up to 1 LSB (16-bit rounding); ' +
          're-running with the python reference isolates model/runtime divergence from reference quantisation',
        manifestEnrollment: {
          path: worst.reference.path,
          dequantizedMaxAbsDiff: worst.python.dequantizedMaxAbsDiff,
        },
        pythonReference: {
          path: pythonReference,
          sha256: sha256(referenceBytes),
          frames: reference.samples.length,
        },
        exitCode: attempt.run.code,
        outputSha256: sha256(bytes),
        outputPath: outPath,
        dequantizedMaxAbsDiff: compared.dequantizedMaxAbsDiff,
        maxAbsDiff: compared.maxAbsDiff,
        siSdrIncreaseDeltaDb: compared.siSdrIncreaseDeltaDb,
      };
    } else {
      attribution = {
        pair: worst.id,
        error: `attribution CLI run exited ${String(attempt.run.code)}`,
        stderr: attempt.run.stderr,
      };
    }
  }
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
    onnxPath: modelOnnxPath,
    onnxSha256: modelSha256,
    family: metadata.family,
    sourceRevision: metadata.sourceRevision,
    opset: metadata.opset,
    outputNormalization: metadata.outputNormalization,
    runtime: metadata.runtime,
    referenceMinSeconds: metadata.referenceMinSeconds,
    referenceMaxSeconds: metadata.referenceMaxSeconds,
    maxInputSeconds: metadata.maxInputSeconds,
  },
  threads,
  audioOutputRoot: audioDir,
  pythonOutputs: pythonAvailable ? 'available' : 'not-available',
  pythonRoot: pythonAvailable ? pythonArtifacts(pairs[0].id).root : null,
  runs,
  attribution,
  summary: {
    pairs: pairs.length,
    cliExitZero: runs.filter((entry) => entry.exitCode === 0).length,
    ok: runs.filter((entry) => entry.ok === true).length,
    failures,
    pythonComparisons: pythonReadings.length,
    pythonMaxAbsDiff: pythonReadings.length === 0 ? null : Math.max(...pythonReadings.map((entry) => entry.maxAbsDiff)),
    pythonDequantizedMaxAbsDiff:
      pythonReadings.length === 0 ? null : Math.max(...pythonReadings.map((entry) => entry.dequantizedMaxAbsDiff)),
    pythonSamplesAbove1Lsb: pythonReadings.reduce((total, entry) => total + (entry.dequantizedSamplesAbove1Lsb ?? 0), 0),
    meanSiSdrIncreaseDb:
      pythonReadings.length === 0
        ? null
        : Number((pythonReadings.reduce((total, entry) => total + entry.siSdrIncreaseDb, 0) / pythonReadings.length).toFixed(6)),
    meanPythonSiSdrIncreaseDb:
      pythonReadings.length === 0
        ? null
        : Number(
            (
              pythonReadings.reduce((total, entry) => total + (entry.pythonSiSdrIncreaseDb ?? 0), 0) /
              pythonReadings.length
            ).toFixed(6),
          ),
  },
  nodeVersion: process.version,
  command: process.argv.map((argument) => (argument.startsWith(REPO_ROOT) ? repoRelative(argument) : argument)),
  howToReproduce: [
    'WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa',
    'node tools/evidence/run-cli-peer-samples.mjs \\',
    `  --manifest ${PEER_MANIFEST_PATH} \\`,
    '  --model "$WESEP_MODEL_DIR" --out evidence/cli/peer-samples-run.json',
  ],
};

await writeEvidenceJson(evidenceOut, report);
console.log(
  `run-cli-peer-samples: ${report.summary.ok}/${report.summary.pairs} ok, ` +
    `cliExitZero=${report.summary.cliExitZero}, python=${report.pythonOutputs}, ` +
    `pythonMaxAbsDiff=${String(report.summary.pythonMaxAbsDiff)} LSB, ` +
    `dequantizedMax=${String(report.summary.pythonDequantizedMaxAbsDiff)} LSB`,
);
if (failures !== 0) {
  console.error(`run-cli-peer-samples: ${failures} pair(s) failed — see ${repoRelative(evidenceOut)}`);
  process.exitCode = 1;
}
