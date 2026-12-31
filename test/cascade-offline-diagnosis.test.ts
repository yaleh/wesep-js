import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, cp, rm, readFile, writeFile, lstat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root = fileURLToPath(new URL('../', import.meta.url));
const runner = () => import(new URL('../tools/experiments/cascade/diagnose-offline.mjs', import.meta.url).href);
const checker = () => import(new URL('../tools/experiments/cascade/check-offline-diagnosis.mjs', import.meta.url).href);
const publicPath = join(root, 'evidence/cascade/cascade-offline-diagnosis.json');
const runPath = async () => process.env.WESEP_CASCADE_PRIVATE || (await import(new URL('../tools/experiments/cascade/run-real-cascade.mjs', import.meta.url).href)).defaultPrivateOut();

test('offline-diagnosis: missing private cache is nonzero (not skipped)', async t => {
  const { main } = await runner();
  const scratch = await mkdtemp(join(tmpdir(), 'cascade-missing-')); t.after(() => rm(scratch, { recursive: true, force: true }));
  assert.equal(await main(['--all', '--private-out', join(scratch, 'absent'), '--out', publicPath]), 1);
});

test('offline-diagnosis: tamper one overlap state is nonzero', async t => {
  const { main } = await runner();
  const scratch = await mkdtemp(join(tmpdir(), 'cascade-overlap-')); t.after(() => rm(scratch, { recursive: true, force: true }));
  const cache = join(scratch, 'cache'); await cp(await runPath(), cache, { recursive: true });
  const p = join(cache, 'heldout-overlap.json'), value = JSON.parse(await readFile(p, 'utf8'));
  // Valid seven-way probabilities, but a different argmax. Integrity must reject it.
  value.records[0].chunks[0].logits[20] = [-20, -20, -20, -20, 0, -20, -20];
  await writeFile(p, JSON.stringify(value), { mode: 0o600 });
  assert.equal(await main(['--all', '--private-out', cache, '--out', publicPath]), 1);
});

test('offline-diagnosis: forged placement in frozen manifest is nonzero', async t => {
  const { main } = await runner();
  const scratch = await mkdtemp(join(tmpdir(), 'cascade-placement-')); t.after(() => rm(scratch, { recursive: true, force: true }));
  const cache = join(scratch, 'cache'); await cp(await runPath(), cache, { recursive: true });
  const invocationPath = join(cache, 'invocation.json'), inv = JSON.parse(await readFile(invocationPath, 'utf8'));
  const frozen = JSON.parse(await readFile(inv.options.manifestPath, 'utf8'));
  frozen.content.recipes.find((r: any) => r.scene === 'P3').parts[0].offsetSamples += 16000;
  const fake = join(scratch, 'forged-manifest.json'); await writeFile(fake, JSON.stringify(frozen));
  inv.options.manifestPath = fake; await writeFile(invocationPath, JSON.stringify(inv), { mode: 0o600 });
  assert.equal(await main(['--all', '--private-out', cache, '--out', publicPath]), 1);
});

test('offline-diagnosis: exposed heldout cannot be calibration', async () => {
  const { diagnose } = await runner();
  const privateOut = await runPath();
  await assert.rejects(() => diagnose({ privateOut, calibrationSplit: 'heldout' }), /offline-exposed-heldout-calibration/);
});

test('offline-diagnosis: real frozen-cache positive executes all four measurements', async () => {
  const { diagnose, TAUS } = await runner();
  const { check } = await checker();
  const report = await diagnose({ privateOut: await runPath(), dryRun: true });
  assert.deepEqual(Object.keys(report.measurements), ['overlap', 'drift', 'svGate', 'contamination']);
  assert.equal(report.measurements.overlap.p3.records, 4);
  assert.equal(report.measurements.svGate.heldoutRecords, 13);
  for (const arm of ['B0', 'B1', 'B2']) {
    assert.equal(report.measurements.drift.byArm[arm].output.count > 0, true);
    assert.deepEqual(report.measurements.svGate.byArm[arm].curve.map((p: any) => p.tau), TAUS);
  }
  for (const stats of Object.values(report.measurements.contamination.classes) as any[]) assert.ok(stats.count > 0);
  assert.equal(report.measurements.contamination.targetClusters, 22);
  assert.equal((await check({ reportPath: publicPath, privateOut: await runPath() })).ok, true);
});

test('offline-checker: public trigger and SV point tamper are nonzero even with intact bindings', async t => {
  const { main } = await checker();
  const report = JSON.parse(await readFile(publicPath, 'utf8'));
  const scratch = await mkdtemp(join(tmpdir(), 'cascade-public-tamper-')); t.after(() => rm(scratch, { recursive: true, force: true }));
  for (const which of ['trigger', 'curve']) {
    const bad = structuredClone(report);
    if (which === 'trigger') bad.measurements.overlap.sampleOverlapRate += .01;
    else bad.measurements.svGate.byArm.B2.curve[20].recall += .01;
    const p = join(scratch, `${which}.json`); await writeFile(p, JSON.stringify(bad));
    assert.equal(await main(['--report', p, '--private', await runPath()]), 1);
  }
});

test('offline-metrics: placement uses playback coordinates; ownership classification never uses cosine', async () => {
  const { classifyWindow, overlapMeasurement, scoreGate, median } = await runner();
  assert.equal(median([1, 2, 3, 4]), 2.5);
  const label = { target: [[1, 2]], nonTarget: [[1.5, 2.5]] };
  assert.equal(classifyWindow(label, 1, 1.5), 'soloTarget');
  assert.equal(classifyWindow(label, 2, 2.5), 'soloNonTarget');
  assert.equal(classifyWindow(label, 1.5, 2), 'overlap');
  assert.equal(classifyWindow(label, 0, .5), 'excluded');
  // A low cosine on genuine target is a recall loss, not a labelled false keep.
  const audio = new Float32Array(16000).fill(.1);
  const result = scoreGate({ durationSamples: 16000 }, { target: [[0, 1]], nonTarget: [] }, audio,
    [{ start: 0, end: 1, jobs: [0] }], [.1], .3);
  assert.equal(result.metrics.support.targetKeptSeconds, 0);
  assert.equal(result.metrics.support.falseKeepSeconds, 0);
  assert.equal(result.severe, 0);
  assert.equal(typeof overlapMeasurement, 'function');
});

test('audit-regression: segment gap uses inclusive 3200-sample boundary', async () => {
  const { segmentWindows } = await runner();
  const audio = new Float32Array(22400);
  audio.fill(.1, 0, 9600); audio.fill(.1, 12800, 22400);
  assert.deepEqual(segmentWindows(audio), [{ start: 0, end: 1.4, windows: [[0, 22400]] }]);
  // One 20ms energy bin beyond the boundary must still split.
  const wider = new Float32Array(22720);
  wider.fill(.1, 0, 9600); wider.fill(.1, 13120, 22720);
  assert.equal(segmentWindows(wider).length, 2);
});

test('audit-regression scope-and-privacy: scalar and object fields reject vector-shaped payloads', async () => {
  const { assertPublic, checkScope, PUBLIC } = await runner();
  const report = JSON.parse(await readFile(publicPath, 'utf8'));
  const vector = Array(192).fill(.01);
  const mutations = [
    (r: any) => { r.measurements.drift.input.min = vector; },
    (r: any) => { r.measurements.drift.input = { input: vector }; },
    (r: any) => { r.measurements.overlap.sevenClassCounts = vector; },
    (r: any) => { r.measurements.svGate.byArm.B2.curve[0].recall = { input: vector }; },
    (r: any) => { r.execution.svCalls = vector; },
    (r: any) => { r.decision.overlapRecallBelowHalf = vector; },
    (r: any) => { r.thresholdPolicy.recallLossAtMost = vector; },
    (r: any) => { r.bindings.cacheSha256 = [r.bindings.cacheSha256]; },
  ];
  for (const mutate of mutations) {
    const bad = structuredClone(report); mutate(bad);
    assert.throws(() => assertPublic(bad));
    assert.equal((await checkScope([{ path: PUBLIC, bytes: JSON.stringify(bad) }])).ok, false);
  }
});

test('scope-and-privacy: closed public schema, source-only changes, private permissions, no new TSE calls', async () => {
  const { assertPublic, checkScope, readingDirectory, SV_PROGRAM } = await runner();
  const report = JSON.parse(await readFile(publicPath, 'utf8')); assertPublic(report);
  assert.doesNotMatch(JSON.stringify(report), /\/home\/|\/data\/|\.wav|windowScores|\blogits\b/);
  for (const patch of [{ audio: 'raw' }, { embedding: [1] }, { transcript: 'private' }, { privatePath: '/private' }]) {
    assert.throws(() => assertPublic({ ...report, ...patch }));
    const nested = structuredClone(report); Object.assign(nested.measurements.drift.byArm.B0, patch);
    assert.throws(() => assertPublic(nested));
  }
  const { privateDirectory } = await import(new URL('../tools/experiments/continuous/run-activity-gates.mjs', import.meta.url).href);
  const trees = spawnSync('git', ['-C', root, 'worktree', 'list', '--porcelain', '-z'], { encoding: 'utf8' }); assert.equal(trees.status, 0);
  for (const item of trees.stdout.split('\0').filter((s: string) => s.startsWith('worktree '))) await assert.rejects(() => privateDirectory(item.slice(9), false));
  const dir = readingDirectory(await runPath());
  assert.equal((await lstat(dir)).mode & 0o077, 0);
  assert.equal((await lstat(join(dir, 'sv-readings.json'))).mode & 0o077, 0);
  assert.equal(report.execution.newTseCalls, 0);
  assert.doesNotMatch(SV_PROGRAM, /WeSep|onnxruntime|extractor\.extract|requests|https?:/);
  const code = await readFile(join(root, 'tools/experiments/cascade/diagnose-offline.mjs'), 'utf8');
  assert.doesNotMatch(code, /WeSepExtractor\.load|\.extract\(/);
  assert.equal((await checkScope()).ok, true);
  assert.equal((await checkScope([{ path: 'src/extractor.ts', bytes: '' }])).ok, false);
  assert.equal((await checkScope([{ path: 'evidence/cascade/leak.wav', bytes: '' }])).ok, false);
});
