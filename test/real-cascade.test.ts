import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, writeFile, mkdtemp, cp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root = fileURLToPath(new URL('../', import.meta.url));
const detectors = () => import(new URL('../tools/experiments/cascade/real-detectors.mjs', import.meta.url).href);
const runner = () => import(new URL('../tools/experiments/cascade/run-real-cascade.mjs', import.meta.url).href);
const checker = () => import(new URL('../tools/experiments/cascade/check-real-cascade.mjs', import.meta.url).href);
const reportPath = resolve(root, 'evidence/cascade/real-cascade-evaluation.json');

test('real-detector-adapter: powerset overlap uses actual seven-class predictions, not a scalar SV score', async () => {
  const { decodeOverlap, SEGMENTATION, inferOverlap } = await detectors();
  assert.throws(() => inferOverlap({ python: '/nonexistent-cascade-python', model: 'absent', records: [], split: 'calibration' }), /CAUSE=cascade-detector-startup/);
  const frames = Array.from({ length: 589 }, () => [-20, -20, -20, -20, 0, -20, -20]);
  const prediction = { detector: SEGMENTATION.id, modelSha256: SEGMENTATION.sha256, inputSha256: 'a'.repeat(64), frames: 160000,
    chunks: [{ start: 0, validSamples: 160000, logits: frames }] };
  const decoded = decodeOverlap(prediction);
  assert.equal(decoded.counts.overlap > 150000, true);
  assert.equal(decoded.counts.unknown > 0, true, 'unobserved receptive-field edges cannot become solo predictions');
  assert.throws(() => decodeOverlap({ ...prediction, chunks: [] }), /CAUSE=cascade-empty-detector/);
  assert.throws(() => decodeOverlap({ ...prediction, detector: 'oracle-labels' }), /CAUSE=cascade-real-overlap/);
  assert.throws(() => decodeOverlap({ ...prediction, chunks: [{ ...prediction.chunks[0], logits: [[NaN]] }] }));
});

test('speaker-clustering-target-match: anonymous centroids matched only against prescribed enrollment', async () => {
  const { activityGates } = await detectors();
  const row = { windows: [{ start: 0, end: .1, windowSeconds: 1.5, vad: true, embedding: [1, 0] },
    { start: .1, end: .2, windowSeconds: 1.5, vad: true, embedding: [0, 1] }] };
  const refs = { primaryId: 'source-3', sensitivityId: 'source-4', primary: [1, 0], sensitivity: [1, 0] };
  const p = { windowSeconds: 1.5, threshold: .5, hysteresis: .05, hangoverSeconds: 0 };
  const value = activityGates(row, refs, p, .2, 'primary');
  assert.equal(value.clustering.clusters.length, 2); assert.deepEqual(value.diarization.kept, [[0, .1]]);
  assert.throws(() => activityGates(row, { ...refs, primaryId: 'source-2' }, p, .2, 'primary'), /CAUSE=cascade-reference/);
});

test('timeline-pass-through|unknown-rejection: exact solo, silent other, bounded reject, real overlap invokes TSE', async () => {
  const { routeAudio, makeRoutes, CONVENTIONS } = await detectors();
  const input = Float32Array.from({ length: 1600 }, (_, i) => (i % 100) / 100);
  const gate = { kept: [[0, .08]], unknown: [[.08, .1]] };
  const overlap = { states: new Uint8Array(1600).fill(1) }; overlap.states.fill(2, 320, 640);
  let calls = 0;
  const routes = makeRoutes({ frames: input.length, arm: 'B2', gates: { diarization: gate }, overlap });
  const result = await routeAudio(input, routes, async (x: Float32Array) => { calls++; return x.map(v => v / 2); });
  assert.equal(calls, 1); assert.deepEqual([...result.audio.slice(0, 320)], [...input.slice(0, 320)]);
  assert.equal(result.audio.slice(1280).every((v: number) => v === 0), true);
  assert.ok(routes.maxBufferedSamples <= CONVENTIONS.unknownBufferSamples);
  assert.equal(routes.unknownRejectedSamples, 320);
  const unknownInput = new Float32Array(48000).fill(.2);
  const unknownRoutes = makeRoutes({ frames: 48000, arm: 'B2', gates: { diarization: { kept: [], unknown: [[0, 3]] } }, overlap: { states: new Uint8Array(48000).fill(3) } });
  const rejected = await routeAudio(unknownInput, unknownRoutes, async () => { throw Error('unknown must not infer'); });
  assert.equal(rejected.maxBufferedSamples, 24000); assert.equal(rejected.unknownRejectedSamples, 48000); assert.equal(rejected.audio.every((v: number) => v === 0), true);
  await assert.rejects(() => routeAudio(unknownInput, { ...unknownRoutes, maxBufferedSamples: 48000 }, async () => unknownInput), /CAUSE=cascade-unknown-buffer/);
  const solo = await routeAudio(input, makeRoutes({ frames: input.length, arm: 'B2', gates: { diarization: { kept: [[0, .1]], unknown: [] } }, overlap: { states: new Uint8Array(1600).fill(1) } }), async () => { throw Error('must not infer solo'); });
  assert.deepEqual(solo.audio, input); assert.equal(solo.modelCalls, 0);
  await assert.rejects(() => routeAudio(input, routes, async () => { throw Error('startup'); }), /CAUSE=cascade-tse-inference/);
  await assert.rejects(() => routeAudio(input, routes, async () => new Float32Array(0)), /CAUSE=cascade-tse-output/);
  await assert.rejects(() => routeAudio(new Float32Array(0), routes, async () => input), /CAUSE=cascade-timeline/);
});

test('canonical-sr-length-delay: float WAV round-trip preserves samples without time alignment fitting', async () => {
  const { wavBytes, readWav } = await detectors();
  const x = Float32Array.of(-.2, 0, .8, .000001);
  assert.deepEqual(readWav(wavBytes(x)), x);
  const bad = wavBytes(x); bad.writeUInt32LE(8000, 24); assert.throws(() => readWav(bad), /CAUSE=cascade-wav/);
});

test('read-derivation: exact frozen producer and current reader binding, no generalized drift waiver', async t => {
  const { DERIVATION, verifyReadDerivation, validateReadDerivation } = await import(new URL('../tools/experiments/cascade/read-derivation.mjs', import.meta.url).href);
  const { codeBindings, defaultPrivateOut } = await runner();
  const { sha256 } = await import(new URL('../tools/experiments/continuous/validate-manifest.mjs', import.meta.url).href);
  const dir = defaultPrivateOut();
  const record = JSON.parse(await readFile(resolve(root, DERIVATION), 'utf8'));
  const invocationBytes = await readFile(join(dir, 'invocation.json'));
  const lockBytes = await readFile(join(dir, 'route-lock.json'));
  const context = { producer: JSON.parse(invocationBytes.toString()).implementation,
    invocationSha256: sha256(invocationBytes), lockSha256: sha256(lockBytes), current: await codeBindings(),
    verifierSha256: sha256(await readFile(resolve(root, 'tools/experiments/cascade/check-real-cascade.mjs'))) };
  await t.test('positive: versioned reader receipt preserves the exact producer and original lock', async () => {
    assert.equal(verifyReadDerivation(record, context).ok, true);
    assert.equal((await validateReadDerivation({ root, dest: dir, producer: context.producer, current: context.current })).ok, true);
  });
  for (const key of ['invocationSha256', 'lockSha256', 'verifierSha256'] as const) await t.test(`${key} drift is rejected`, () => {
    assert.throws(() => verifyReadDerivation(record, { ...context, [key]: '0'.repeat(64) }), /CAUSE=cascade-read-derivation/);
  });
  for (const key of ['producer', 'current'] as const) await t.test(`${key} source drift is rejected`, () => {
    const changed = structuredClone(context); changed[key]['tools/experiments/cascade/real-detectors.mjs'] = '0'.repeat(64);
    assert.throws(() => verifyReadDerivation(record, changed), /CAUSE=cascade-read-derivation/);
  });
  for (const path of ['tools/experiments/cascade/read-derivation.mjs', 'tools/experiments/continuous/activity-evidence-root.mjs']) await t.test(`${path} reader dependency drift is rejected`, () => {
    const changed = structuredClone(context); changed.current[path] = '0'.repeat(64);
    assert.throws(() => verifyReadDerivation(record, changed), /CAUSE=cascade-read-derivation/);
  });
  for (const kind of ['add', 'remove'] as const) await t.test(`rebound receipt cannot ${kind} a source`, () => {
    const changed = structuredClone(context), rebound = structuredClone(record);
    if (kind === 'add') changed.current['unreviewed.mjs'] = '0'.repeat(64);
    else delete changed.current['src/extractor.ts'];
    rebound.reader.implementation = changed.current;
    assert.throws(() => verifyReadDerivation(rebound, changed), /CAUSE=cascade-read-derivation/);
  });
  await t.test('even a rebound receipt cannot authorize detector or inference implementation drift', () => {
    const changed = structuredClone(context), rebound = structuredClone(record);
    changed.current['tools/experiments/cascade/real-detectors.mjs'] = '0'.repeat(64);
    rebound.reader.implementation = changed.current;
    assert.throws(() => verifyReadDerivation(rebound, changed), /CAUSE=cascade-read-derivation/);
  });
  await t.test('malformed or empty receipts fail closed', () => {
    for (const bad of [null, {}, { ...record, schema: 'unknown' }, { ...record, extra: true }, { ...record, inferenceAllowed: true }]) {
      assert.throws(() => verifyReadDerivation(bad, context), /CAUSE=cascade-read-derivation/);
    }
  });
  await t.test('missing receipt never falls back to unchecked legacy identity', async () => {
    const empty = await mkdtemp(join(tmpdir(), 'cascade-no-derivation-'));
    t.after(() => rm(empty, { recursive: true, force: true }));
    await assert.rejects(() => validateReadDerivation({ root: empty, dest: dir, producer: context.producer, current: context.current }), /CAUSE=cascade-read-derivation/);
    assert.equal((await validateReadDerivation({ root: empty, dest: empty, producer: context.current, current: context.current })).schema, 'exact-producer', 'exact producer match needs neither a receipt nor a cache migration');
  });
});

test('phase-wesep-baseline|selection-lock: real three-arm positive independent of absent or null candidate selection', async () => {
  const { checkRealCascade } = await checker();
  const result = await checkRealCascade({ reportPath });
  assert.equal(result.ok, true); assert.deepEqual(result.arms, ['B0', 'B1', 'B2']);
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  assert.equal(report.phase, 'wesep-baseline'); assert.equal(report.phase2.status, 'not_run');
  assert.equal(Object.hasOwn(report.stable, 'candidateReport'), false);
  assert.equal(report.stable.productionGo, false);
  assert.ok(report.stable.outputs.length > 0);
});

test('rebuild|selection-lock|phase-wesep-baseline: actual cache-only repeat and missing/drift negatives', async t => {
  const { rebuild, defaultPrivateOut, cacheHashes } = await runner();
  const { digest } = await detectors();
  const dir = defaultPrivateOut(), before = await cacheHashes(dir);
  const a = await rebuild({ privateOut: dir, phase: 'wesep-baseline' });
  const b = await rebuild({ privateOut: dir, phase: 'wesep-baseline', candidateReport: { selection: null } });
  assert.equal(a.stableSha256, b.stableSha256); assert.equal(a.stableSha256, digest(a.stable));
  assert.deepEqual(await cacheHashes(dir), before);
  const scratch = await mkdtemp(join(tmpdir(), 'cascade-rebuild-')); t.after(() => rm(scratch, { recursive: true, force: true }));
  await cp(dir, join(scratch, 'cache'), { recursive: true });
  const copied = join(scratch, 'cache');
  await rm(join(copied, 'route-lock.json'));
  await assert.rejects(() => rebuild({ privateOut: copied, phase: 'wesep-baseline' }));
  await cp(join(dir, 'route-lock.json'), join(copied, 'route-lock.json'));
  const p = join(copied, 'route-lock.json'), lock = JSON.parse(await readFile(p, 'utf8'));
  lock.conventions.unknownBufferSamples++; await writeFile(p, JSON.stringify(lock));
  await assert.rejects(() => rebuild({ privateOut: copied, phase: 'wesep-baseline' }));
  await cp(join(dir, 'route-lock.json'), join(copied, 'route-lock.json'));
  const cachedPath = join(copied, 'cached-report.json'), cached = JSON.parse(await readFile(cachedPath, 'utf8'));
  cached.stable.groups[0].summary.targetDurationRecall = .123; cached.stableSha256 = digest(cached.stable);
  await writeFile(cachedPath, JSON.stringify(cached));
  await assert.rejects(() => rebuild({ privateOut: copied, phase: 'wesep-baseline' }), /CAUSE=cascade-rebuild-report-drift/);
});

test('oracle-substitute|missing-real-overlap|empty-detector|hash-tamper|timeline-pass-through: real-cache mutations rejected after integrity rebind', async t => {
  const { defaultPrivateOut, cacheHashes } = await runner();
  const { checkRealCascade } = await checker();
  const { digest } = await detectors();
  const dir = defaultPrivateOut(), report = JSON.parse(await readFile(reportPath, 'utf8'));
  const scratch = await mkdtemp(join(tmpdir(), 'cascade-tamper-')); t.after(() => rm(scratch, { recursive: true, force: true }));
  const cache = join(scratch, 'cache'); await cp(dir, cache, { recursive: true });
  const predictionsPath = join(cache, 'heldout-overlap.json'), original = await readFile(predictionsPath, 'utf8');
  const attempt = async (mutate: (v: any) => void, pattern: RegExp) => {
    const predictions = JSON.parse(original); mutate(predictions); await writeFile(predictionsPath, JSON.stringify(predictions));
    const r = structuredClone(report); r.cacheHashes = await cacheHashes(cache);
    const p = join(scratch, 'report.json'); await writeFile(p, JSON.stringify(r));
    await assert.rejects(() => checkRealCascade({ reportPath: p, privateOut: cache }), pattern);
    await writeFile(predictionsPath, original);
  };
  await t.test('oracle-substitute', () => attempt(v => { v.records[0].detector = 'oracle-labels'; }, /CAUSE=cascade-real-overlap/));
  await t.test('missing-real-overlap', () => attempt(v => { v.records.pop(); }, /CAUSE=cascade-detector-coverage/));
  await t.test('empty-detector', () => attempt(v => { v.records[0].chunks = []; }, /CAUSE=cascade-empty-detector/));
  const badMetric = structuredClone(report); badMetric.stable.groups[0].summary.targetDurationRecall = .123;
  badMetric.stableSha256 = digest(badMetric.stable); badMetric.cacheHashes = await cacheHashes(cache);
  const p = join(scratch, 'metric.json'); await writeFile(p, JSON.stringify(badMetric));
  await t.test('hash-tamper', async () => assert.rejects(() => checkRealCascade({ reportPath: p, privateOut: cache }), /CAUSE=cascade-report-drift/));
  const name = (await readdir(cache)).find(n => /primary.*B2.*\.wav$/.test(n) && !n.startsWith('listen-'))!;
  assert.ok(name); const w = await readFile(join(cache, name)); const bad = Buffer.from(w); bad.writeUInt32LE(8000, 24);
  await writeFile(join(cache, name), bad); const r = structuredClone(report); r.cacheHashes = await cacheHashes(cache);
  await writeFile(p, JSON.stringify(r));
  await t.test('timeline-pass-through', async () => assert.rejects(() => checkRealCascade({ reportPath: p, privateOut: cache }), /CAUSE=cascade-wav/));
});

test('scope-and-privacy: public closed schema, private media and no production delta', async () => {
  const { assertPublicReport, privateOutPath } = await runner();
  const { checkScope } = await checker();
  const report = JSON.parse(await readFile(reportPath, 'utf8')); assertPublicReport(report);
  for (const patch of [{ audio: 'raw' }, { embedding: [1] }, { transcript: 'private' }, { privatePath: '/private' }]) assert.throws(() => assertPublicReport({ ...report, ...patch }));
  const bad = structuredClone(report); bad.stable.groups[0].summary.embedding = [1]; assert.throws(() => assertPublicReport(bad));
  const { digest } = await detectors();
  for (const inject of [
    (v: any) => { v.stable.limitations = [{ transcript: 'synthetic-private-probe', embedding: [.1] }]; },
    (v: any) => { v.stable.groups[0].summary.ciReason = { transcript: 'synthetic-private-probe' }; },
    (v: any) => { v.stable.model.family = { transcript: 'synthetic-private-probe' }; },
  ]) { const v = structuredClone(report); inject(v); v.stableSha256 = digest(v.stable); assert.throws(() => assertPublicReport(v), /CAUSE=cascade-public-payload/); }
  const trees = spawnSync('git', ['worktree', 'list', '--porcelain', '-z'], { cwd: root, encoding: 'utf8' }); assert.equal(trees.status, 0);
  for (const line of trees.stdout.split('\0').filter(s => s.startsWith('worktree '))) await assert.rejects(() => privateOutPath(line.slice(9), false));
  assert.equal((await checkScope()).ok, true);
  assert.equal((await checkScope([{ path: 'src/extractor.ts', bytes: '' }])).ok, false);
  assert.equal((await checkScope([{ path: 'evidence/cascade/leak.wav', bytes: '' }])).ok, false);
  const p = JSON.parse(await readFile(reportPath, 'utf8')); p.stable.groups[0].labels = []; assert.throws(() => assertPublicReport(p));
});
