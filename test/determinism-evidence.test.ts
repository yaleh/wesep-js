/**
 * Regression guard for GOAL-002 / AC-006: a legal model package produces
 * deterministic output, and inference sessions are lazily created per model
 * revision.
 *
 * The measurements are produced on a real model package by
 * `tools/evidence/run-determinism.mjs` (see AC-006 in the task store). This
 * test reads the committed evidence and fails `npm test` the moment any AC-006
 * invariant drifts, so the evidence cannot rot silently.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

interface DeterminismEvidence {
  runs: number;
  outputSha256: string[];
  uniqueOutputs: number;
  maxAbsDiff: number;
  sessionsCreated: { sameRevision: number; distinctRevision: number };
  modelSha256: string;
  metadataOnnxSha256: string;
  exitCode: number;
}

interface ModelMetadata {
  onnxSha256: string;
}

const HEX64 = /^[0-9a-f]{64}$/;

const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8'));

const determinism = readJson('evidence/runtime/determinism.json') as DeterminismEvidence;
const metadata = readJson('evidence/model/metadata.json') as ModelMetadata;

test('determinism evidence: the same input was run at least twice', () => {
  assert.ok(
    Number.isInteger(determinism.runs) && determinism.runs >= 2,
    `runs must be an integer >= 2, got ${String(determinism.runs)}`,
  );
  assert.ok(Array.isArray(determinism.outputSha256), 'outputSha256 must be an array');
  assert.equal(
    determinism.outputSha256.length,
    determinism.runs,
    'outputSha256 must carry exactly one hash per run',
  );
});

test('determinism evidence: repeated outputs are byte-identical', () => {
  for (const hash of determinism.outputSha256) {
    assert.match(hash, HEX64, `output hash must be sha256 hex, got ${String(hash)}`);
  }
  assert.equal(
    new Set(determinism.outputSha256).size,
    1,
    `the same input must hash identically across runs, got ${JSON.stringify(determinism.outputSha256)}`,
  );
  assert.equal(determinism.uniqueOutputs, 1, 'uniqueOutputs must be 1');
  assert.equal(determinism.maxAbsDiff, 0, 'maxAbsDiff must be 0 (element-wise identical output)');
});

test('determinism evidence: one session per revision, rebuilt for a distinct revision', () => {
  assert.ok(determinism.sessionsCreated, 'sessionsCreated must be recorded');
  assert.equal(
    determinism.sessionsCreated.sameRevision,
    1,
    'consecutive calls on the same revision must reuse exactly one session',
  );
  assert.ok(
    Number.isInteger(determinism.sessionsCreated.distinctRevision) &&
      determinism.sessionsCreated.distinctRevision >= 2,
    `a distinct revision must create its own session, got ${String(
      determinism.sessionsCreated.distinctRevision,
    )}`,
  );
});

test('determinism evidence: model hash matches package metadata and the run succeeded', () => {
  assert.match(determinism.modelSha256, HEX64, 'modelSha256 must be sha256 hex');
  assert.equal(
    determinism.modelSha256,
    determinism.metadataOnnxSha256,
    'the measured model hash must match the metadata recorded at measurement time',
  );
  assert.match(metadata.onnxSha256, HEX64, 'metadata.onnxSha256 must be sha256 hex');
  assert.equal(
    determinism.modelSha256,
    metadata.onnxSha256,
    'determinism.json modelSha256 must equal metadata.json onnxSha256',
  );
  assert.equal(determinism.exitCode, 0, 'the run that produced the evidence must have exited 0');
});
