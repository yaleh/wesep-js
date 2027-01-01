import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
// @ts-expect-error Offline experimental JavaScript is checked behaviorally.
import { asNorm, scoreCluster, selectConfig, scoreDataset, makeReport, assertPublicReport, validateDataset, reserveEvaluation } from '../tools/experiments/cascade/score-clusters.mjs';
// @ts-expect-error Offline experimental JavaScript is checked behaviorally.
import { verifyScored } from '../tools/experiments/cascade/check-decision-scoring.mjs';

const unit = (a: number) => [Math.cos(a), Math.sin(a)];
const reference = unit(0);
const cohort = [unit(.8), unit(1.3), unit(1.8), unit(2.3)];
const policy = { topK: 3, marginFloor: .2, absoluteFloor: 0, rawFloor: .15, minClusterSeconds: .5, windowSeconds: 1.5 };
const windows = [0, 1, 2, 3, 4, 5].map(i => ({ start: i / 10, end: (i + 1) / 10, windowSeconds: 1.5, vad: true, embedding: unit(.1) }));
const dataset = (split = 'calibration') => ({ split, references: [reference], cohort,
  records: [{ id: 'fixture', frames: 9600, windows: structuredClone(windows), label: { target: [[0, .6]], nonTarget: [], unknown: [] }, overlap: null }] });

test('normalization-monotonic: fixed cohort statistics preserve raw score order', () => {
  assert.ok(asNorm(.8, [.1, .2, .3], [.05, .15, .25], 3) > asNorm(.4, [.1, .2, .3], [.05, .15, .25], 3));
  assert.throws(() => asNorm(.5, [.1], [.2], 3), /cohort/);
  assert.throws(() => asNorm(.5, [NaN, .2, .3], [.1, .2, .3], 3), /cohort/);
});

test('margin-unknown: ambiguous top1/top2 cannot be accepted', () => {
  const result = scoreCluster({ mean: unit(.1), seconds: 1 }, [reference], cohort, { ...policy, marginFloor: 1e6 });
  assert.equal(result.state, 'unknown');
  assert.ok(Number.isFinite(result.margin));
  const target = scoreCluster({ mean: unit(.05), seconds: 1 }, [reference], cohort, policy);
  assert.equal(target.state, 'target');
  const other = scoreCluster({ mean: cohort[0], seconds: 1 }, [reference], cohort, policy);
  assert.equal(other.state, 'other');
});

test('short-cluster-unknown: support uses assigned hop duration, not overlapping window length', () => {
  assert.equal(scoreCluster({ mean: reference, seconds: .1 }, [reference], cohort, policy).state, 'unknown');
  const value = scoreDataset(dataset(), policy, .3);
  assert.equal(value.records[0]!.clusters.length, 1);
  assert.ok(Math.abs(value.records[0]!.clusters[0].seconds - .6) < 1e-9);
});

test('eval-selection-negative: eval inputs are rejected with nonzero CLI exit', async () => {
  assert.throws(() => selectConfig(dataset('heldout')), /calibration-only/);
  const dir = await mkdtemp(resolve(tmpdir(), 'decision-scoring-'));
  try {
    const input = resolve(dir, 'eval.json');
    await writeFile(input, JSON.stringify(dataset('heldout')));
    const result = spawnSync(process.execPath, ['tools/experiments/cascade/score-clusters.mjs', '--calibrate', '--selection-split', 'heldout', '--private-out', dir, '--config-out', resolve(dir, 'config.json')], { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /calibration-only/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('missing-cohort-negative: absent cohort never silently falls back to raw cosine', () => {
  assert.throws(() => selectConfig({ ...dataset(), cohort: [] }), /cohort/);
  const result = spawnSync(process.execPath, ['tools/experiments/cascade/score-clusters.mjs', '--calibrate', '--private-out', '/unused', '--config-out', '/unused/config.json'], {
    encoding: 'utf8', env: { ...process.env, WESEP_SCORING_COHORT: '', WESEP_SCORING_COHORT_MANIFEST: '' },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /cohort/);
});

test('private-score-recomputation: tampered margin and final selection are rejected', () => {
  const data = dataset(), config = { policy, baselineThreshold: .3 };
  const value = scoreDataset(data, policy, .3);
  assert.doesNotThrow(() => verifyScored(data, config, value));
  const tampered = structuredClone(value);
  tampered.records[0]!.clusters[0].margin += .1;
  assert.throws(() => verifyScored(data, config, tampered), /recompute/);
  const forged = structuredClone(value);
  forged.records[0]!.clusters[0].state = 'other';
  assert.throws(() => verifyScored(data, config, forged), /recompute/);
});

test('four-state-routing: predictions, never truth, select overlap and bounded unknown routes', () => {
  const d = dataset('heldout');
  d.records[0]!.overlap = Array(9600).fill(2) as never;
  const result = scoreDataset(d, policy, .3);
  assert.ok(result.records[0]!.contract.segments.every((s: { state: string }) => s.state === 'overlap'));
  assert.ok(result.records[0]!.contract.routes.every((s: { separation: boolean }) => s.separation));
  const unknown = scoreDataset(d, { ...policy, minClusterSeconds: 10 }, .3);
  assert.ok(unknown.records[0]!.contract.routes.every((s: { output: string; replay: boolean }) => s.output === 'zero' && !s.replay));
  d.records[0]!.label.target = [];
  const changedTruth = scoreDataset(d, policy, .3);
  assert.deepEqual(changedTruth.records[0]!.contract, result.records[0]!.contract);
});

test('input-shapes: empty data, invalid embeddings, and duplicate timeline bins fail closed', () => {
  assert.throws(() => validateDataset({ ...dataset(), records: [] }), /input/);
  const d = dataset();
  d.records[0]!.windows[0]!.embedding = [0, 0];
  assert.throws(() => scoreDataset(d, policy, .3), /embedding/);
  const duplicate = dataset();
  duplicate.records[0]!.windows.push(duplicate.records[0]!.windows[0]!);
  assert.throws(() => scoreDataset(duplicate, policy, .3), /timeline/);
});

test('single-evaluation: reservation is exclusive even before evaluation succeeds', async () => {
  const dir = await mkdtemp(resolve(tmpdir(), 'decision-scoring-'));
  try {
    await reserveEvaluation(dir, 'a'.repeat(64));
    await assert.rejects(reserveEvaluation(dir, 'a'.repeat(64)), /already-reserved/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('report-only-default: missing private source is rejected rather than trusting public aggregates', async () => {
  const dir = await mkdtemp(resolve(tmpdir(), 'decision-scoring-'));
  try {
    const result = spawnSync(process.execPath, ['tools/experiments/cascade/check-decision-scoring.mjs', '--report', 'evidence/cascade/decision-scoring.json'], {
      encoding: 'utf8', env: { ...process.env, WESEP_SCORING_PRIVATE: resolve(dir, 'missing') },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /activity-rebuild-missing/);
    assert.doesNotMatch(result.stderr, /scoring-arguments/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('scope-and-privacy: closed aggregate schema excludes vectors, per-frame scores and private paths', async () => {
  const scored = scoreDataset(dataset('heldout'), policy, .3);
  const report = makeReport(scored, { configSha256: 'a'.repeat(64), calibrationSha256: 'b'.repeat(64), evaluationSha256: 'c'.repeat(64) });
  assert.doesNotThrow(() => assertPublicReport(report));
  assert.throws(() => assertPublicReport({ ...report, embedding: [1, 0] }), /public/);
  assert.throws(() => assertPublicReport({ ...report, privatePath: '/private/data' }), /public/);
  assert.ok(!/embedding|\/home\/|\/data\/|recordId|clusters|windows/.test(JSON.stringify(report)));
  const root = resolve(import.meta.dirname, '..');
  const proc = spawnSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8' });
  assert.equal(proc.status, 0);
  for (const file of proc.stdout.split('\0').filter(Boolean).filter((p: string) => p === 'evidence/cascade/decision-scoring.json')) {
    const publicValue = JSON.parse(await readFile(resolve(root, file), 'utf8'));
    assertPublicReport(publicValue);
  }
});
