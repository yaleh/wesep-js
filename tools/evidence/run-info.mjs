#!/usr/bin/env node
/**
 * Evidence: `WeSepExtractor.info()` returns measured runtime identity.
 *
 * Usage (repo root):
 *   node tools/evidence/run-info.mjs --model "$WESEP_MODEL_DIR" --threads 4 \
 *     --out evidence/runtime/info.json
 *
 * The report is what AC-004 reads: modelSha256 / modelRevision / opset / threads /
 * requestedThreads / runtimeVersion / exitCode. Every value is read back from a
 * verified model package and a loaded backend — none is hard-coded here.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { NodeRuntime, WeSepExtractor } from '../../src/index.ts';

const { values } = parseArgs({
  options: {
    model: { type: 'string' },
    threads: { type: 'string', default: '4' },
    out: { type: 'string' },
  },
});

function fail(message) {
  console.error(`run-info: ${message}`);
  process.exit(1);
}

if (values.model === undefined || values.model === '') fail('--model is required');
if (values.out === undefined || values.out === '') fail('--out is required');

const modelDir = resolve(values.model);
const outPath = resolve(values.out);
const requestedThreads = Number.parseInt(values.threads, 10);
if (!Number.isInteger(requestedThreads) || requestedThreads <= 0) {
  fail(`--threads must be a positive integer, got ${String(values.threads)}`);
}

try {
  const runtime = new NodeRuntime();
  const extractor = await WeSepExtractor.load({ modelDir, threads: requestedThreads, runtime });
  const info = extractor.info();

  if (typeof info.runtime.version !== 'string' || info.runtime.version.length === 0) {
    throw new Error('CAUSE=runtime-version-missing — the loaded backend did not report a version');
  }

  const report = {
    schemaVersion: 1,
    task: 'wesep-b2-extractor',
    measuredAt: new Date().toISOString(),
    modelDir,
    modelPath: join(modelDir, 'model.onnx'),
    family: info.family,
    modelSha256: info.modelSha256,
    modelRevision: info.sourceRevision,
    opset: info.opset,
    outputNormalization: info.outputNormalization,
    threads: info.threads,
    requestedThreads: info.requestedThreads,
    executionProviders: [...runtime.executionProviders],
    runtimeName: info.runtime.name,
    runtimeVersion: info.runtime.version,
    nodeVersion: process.version,
    limits: info.limits,
    sessionsCreated: runtime.sessionsCreated,
    exitCode: 0,
    howToReproduce: [
      'WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa',
      'node tools/evidence/run-info.mjs --model "$WESEP_MODEL_DIR" --threads 4 --out evidence/runtime/info.json',
    ],
  };

  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `run-info: ok modelSha256=${report.modelSha256.slice(0, 12)} revision=${report.modelRevision} ` +
      `opset=${report.opset} threads=${report.threads}/${report.requestedThreads} ` +
      `runtime=${report.runtimeName}@${report.runtimeVersion}`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
}
