import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync, execFileSync } from 'node:child_process';
const root = fileURLToPath(new URL('../', import.meta.url));
const metrics = () => import(new URL('../tools/experiments/continuous/windowed-source-metrics.mjs', import.meta.url).href);
const correction = () => import(new URL('../tools/experiments/cascade/metric-corrections.mjs', import.meta.url).href);
const fixture = () => ({ output: [1, -1, 1, -1], mixture: [1, -1, 1, -1], target: [1, -1, 1, -1],
  targetIntervals: [[0, 1]], nonTargetIntervals: [], sampleRate: 4 });

test('no-interferer: SI-SDRi is excluded with a reason, never a huge negative quality gain', async () => {
  const { windowedSourceMetrics } = await metrics();
  const r = windowedSourceMetrics(fixture());
  assert.equal(r.siSdriDb, null); assert.equal(r.exclusionReason, 'no-interferer');
  assert.equal(r.keptTargetSeconds, 1); assert.equal(r.mutedWithinTargetSeconds, 0);
  assert.throws(() => windowedSourceMetrics({ ...fixture(), output: [] }));
  assert.throws(() => windowedSourceMetrics({ ...fixture(), output: [NaN, 0, 0, 0] }));
  assert.throws(() => windowedSourceMetrics({ ...fixture(), targetIntervals: [[0, 2]] }));
});

test('GT-overlap-window: SI-SDRi is stable under unrelated silence and solo padding', async () => {
  const { windowedSourceMetrics } = await metrics();
  const a = { mixture: [2, 0, 0, -2], target: [1, -1, 1, -1], output: [1.1, -.9, .9, -1.1],
    targetIntervals: [[0, 1]], nonTargetIntervals: [[0, 1]], sampleRate: 4 };
  const r = windowedSourceMetrics(a);
  assert.ok(Math.abs(r.siSdriDb - 20) < 1e-10); assert.equal(r.overlapSamples, 4);
  const padded = windowedSourceMetrics({ ...a, mixture: [...a.mixture, 100, 0, 0, 0],
    target: [...a.target, 100, 0, 0, 0], output: [...a.output, 0, 0, 0, 0], targetIntervals: [[0, 1.25]] });
  assert.equal(padded.siSdriDb, r.siSdriDb); assert.equal(padded.overlapSeconds, 1);
  const sequential = windowedSourceMetrics({ ...a, targetIntervals: [[0, .5]], nonTargetIntervals: [[.5, 1]] });
  assert.equal(sequential.siSdriDb, null); assert.equal(sequential.exclusionReason, 'no-GT-overlap');
});

test('scale-invariant-retention: constant gain positive, genuine partial loss and zero output negative', async () => {
  const { windowedSourceMetrics } = await metrics();
  const reference = windowedSourceMetrics(fixture());
  for (const gain of [.001, .085, .178, 2, -1]) {
    const r = windowedSourceMetrics({ ...fixture(), output: fixture().output.map(x => x * gain) });
    assert.ok(Math.abs(r.retentionScaleInvariant - reference.retentionScaleInvariant) < 1e-12);
    assert.ok(Math.abs(r.outputInputRmsRatio - Math.abs(gain)) < 1e-12);
  }
  const lost = windowedSourceMetrics({ ...fixture(), output: [1, -1, 0, 0] });
  assert.ok(Math.abs(lost.retentionScaleInvariant - .5) < 1e-12);
  assert.equal(lost.mutedWithinTargetSeconds, .5);
  assert.equal(windowedSourceMetrics({ ...fixture(), output: [0, 0, 0, 0] }).retentionScaleInvariant, 0);
});

test('mutedWithinTargetSeconds: half-open integer masks count the one-sample boundary once', async () => {
  const { windowedSourceMetrics } = await metrics();
  const r = windowedSourceMetrics({ ...fixture(), targetIntervals: [[0, .5], [.25, .75]], output: [1, -1, 0, 0] });
  assert.equal(r.targetSamples, 3); assert.equal(r.keptTargetSamples, 2); assert.equal(r.mutedWithinTargetSamples, 1);
  assert.equal(r.mutedWithinTargetSeconds, .25); assert.equal(r.keptTargetSeconds + r.mutedWithinTargetSeconds, r.targetSeconds);
  const fractional = windowedSourceMetrics({ output: new Float32Array(16000).fill(1), mixture: new Float32Array(16000).fill(1),
    target: new Float32Array(16000).fill(1), targetIntervals: [[.10001, .20001]], nonTargetIntervals: [] });
  assert.equal(fractional.targetSamples, 1600); assert.equal(fractional.targetSeconds, .1);
});

test('metric-corrections-checker: real rederivation and tampered no-interferer fixtures', async t => {
  const { checkMetricCorrections, CORRECTIONS } = await correction();
  const p = resolve(root, CORRECTIONS); assert.equal((await checkMetricCorrections({ reportPath: p })).ok, true);
  const original = JSON.parse(await readFile(p, 'utf8'));
  const returns = original.records.filter((v: any) => v.recordId === 'return-source-2' && v.referenceRole === 'primary');
  for (const row of returns) {
    assert.equal(row.corrected.siSdriDb, null); assert.equal(row.corrected.exclusionReason, 'no-interferer');
    assert.equal(row.legacy.siSdriInterpretation, 'artifact-no-interferer-not-quality-loss');
    if (row.arm === 'B2') {
      assert.ok(row.corrected.mutedWithinTargetSeconds <= .25); assert.ok(row.corrected.outputMixtureSiSdrDb >= 30);
      assert.ok(Math.abs(row.legacy.siSdriDb - -50.43) < .01);
    } else {
      assert.ok(row.corrected.outputInputRmsRatio >= .085 && row.corrected.outputInputRmsRatio <= .20);
      assert.ok(Math.abs(row.legacy.siSdriDb - -73.57) < .01);
    }
  }
  assert.equal(returns.length, 3);
  const overlap = original.records.filter((v: any) => v.recordId.startsWith('overlap-snr-'));
  assert.equal(overlap.length, 24); assert.ok(overlap.every((v: any) => Number.isFinite(v.corrected.siSdriDb) && v.corrected.overlapSamples === 15680));
  const dir = await mkdtemp(join(tmpdir(), 'cascade-metric-fixtures-')); t.after(() => rm(dir, { recursive: true, force: true }));
  for (const mutation of ['reason', 'numeric', 'recomputed-value']) {
    const r = structuredClone(original), row = r.records.find((v: any) => v.recordId === 'return-source-2' && v.arm === 'B2');
    if (mutation === 'reason') delete row.corrected.exclusionReason;
    if (mutation === 'numeric') row.corrected.siSdriDb = -50.43;
    // This is schema-valid, so only full canonical rederivation may reject it.
    if (mutation === 'recomputed-value') row.corrected.outputMixtureSiSdrDb += .01;
    const bad = join(dir, `${mutation}.json`); await writeFile(bad, JSON.stringify(r));
    const child = spawnSync(process.execPath, ['tools/experiments/cascade/check-metric-corrections.mjs', '--report', bad], { cwd: root, encoding: 'utf8' });
    assert.notEqual(child.status, 0, mutation);
    assert.match(child.stderr, mutation === 'recomputed-value' ? /CAUSE=cascade-metric-rederivation-drift/ : /CAUSE=cascade-metric-public-schema/);
  }
});

test('offline-failure-paths: missing cache, conflicting modes and baseline-output alias fail without inference', async t => {
  const { writeMetricCorrections } = await correction();
  await assert.rejects(() => writeMetricCorrections({ out: resolve(root, 'evidence/cascade/real-cascade-evaluation.json') }), /CAUSE=cascade-metric-destination/);
  const empty = await mkdtemp(join(tmpdir(), 'cascade-metric-absent-')); t.after(() => rm(empty, { recursive: true, force: true }));
  await assert.rejects(() => writeMetricCorrections({ privateOut: join(empty, 'missing') }));
  const child = spawnSync(process.execPath, ['tools/experiments/cascade/metric-corrections.mjs'], { cwd: root, encoding: 'utf8' });
  assert.notEqual(child.status, 0); assert.match(child.stderr, /CAUSE=cascade-metric-arguments/);
});

test('scope-and-privacy: closed aggregate schema, no repository audio/embeddings/frame scores', async () => {
  const { assertMetricCorrections, CORRECTIONS } = await correction();
  const r = JSON.parse(await readFile(resolve(root, CORRECTIONS), 'utf8')); assertMetricCorrections(r);
  for (const key of ['audio', 'embedding', 'frameScores', 'transcript']) {
    const bad = structuredClone(r); bad.records[0][key] = [1, 2, 3]; assert.throws(() => assertMetricCorrections(bad));
    const nested = structuredClone(r); nested.records[0].corrected[key] = [1]; assert.throws(() => assertMetricCorrections(nested));
  }
  const tracked = execFileSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  // These four pre-existing synthetic unit fixtures are not private evaluation media.
  const syntheticFixtures = ['test/fixtures/audio/mixture-1s.wav', 'test/fixtures/audio/reference-3s.wav',
    'test/fixtures/corrupt-model/model.onnx', 'test/fixtures/model-pkg/model.onnx'];
  assert.deepEqual(tracked.filter(p => /\.(wav|flac|mp3|m4a|f32|npz|npy|onnx)$/i.test(p)).sort(), syntheticFixtures.sort());
});
