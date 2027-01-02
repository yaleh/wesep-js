import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
// @ts-ignore Offline JavaScript validates inputs at runtime.
import { measureCaliber, makeReport, deriveFixtureReport, compareReport, assertPublicPayload, protectedHashes, ROOT, PUBLIC } from '../tools/experiments/cascade/miss-forgiveness-caliber.mjs';
// @ts-ignore Frozen legacy metric is an independent compatibility oracle.
import { measurePriority } from '../tools/experiments/cascade/turn-taking-wrong-person.mjs';
// @ts-ignore Existing FLOAT WAV encoder; no inference calls.
import { wavBytes } from '../tools/experiments/cascade/real-detectors.mjs';
const RATE = 16000;
const fixture = (holes: number[][] = []) => {
  const input = new Float32Array(6 * RATE).fill(.125), output = input.slice();
  for (const [a, b] of holes) output.fill(0, Math.round(a! * RATE), Math.round(b! * RATE));
  return { input, output, target: [[0, input.length]], targetRuns: [[0, input.length]], nonTarget: [], unknown: [] };
};
const result = (f = fixture()) => measureCaliber(f, 1);
const run = (m: any) => m.targetRuns[0];
const partition = (m: any) => {
  for (const r of m.targetRuns) {
    assert.equal(r.rawInteriorMissSamples + r.rawBoundaryMissSamples, r.missedSamples);
    for (const key of ['wholeRunForgiveness', 'boundaryOnlyForgiveness']) {
      const c = r[key];
      assert.equal(c.interiorMissSamples + c.boundaryMissSamples, c.countedMissSamples);
      assert.equal(c.countedMissSamples + c.forgivenSamples, r.missedSamples);
    }
  }
};

test('interior-hole-0.5s: new counts 0.5 seconds while whole-run counts zero', () => {
  const m = result(fixture([[2, 2.5]]));
  assert.equal(m.boundaryOnlyForgiveness.missedTargetSeconds, .5);
  assert.equal(m.wholeRunForgiveness.missedTargetSeconds, 0);
  assert.equal(run(m).boundaryOnlyForgiveness.interiorMissSeconds, .5); partition(m);
});
test('boundary-0.5-plus-0.5: shared one-second cap forgives both ends', () => {
  const m = result(fixture([[0, .5], [5.5, 6]]));
  assert.equal(m.boundaryOnlyForgiveness.missedTargetSeconds, 0);
  assert.equal(m.wholeRunForgiveness.missedTargetSeconds, 0);
  assert.equal(run(m).boundaryOnlyForgiveness.forgivenSamples, RATE); partition(m);
});
test('boundary-0.8-plus-0.8: shared cap leaves 0.6 seconds counted', () => {
  const m = result(fixture([[0, .8], [5.2, 6]]));
  assert.equal(m.boundaryOnlyForgiveness.missedTargetSeconds, .6);
  assert.equal(run(m).boundaryOnlyForgiveness.boundaryMissSeconds, 0);
  assert.equal(run(m).boundaryOnlyForgiveness.interiorMissSeconds, .6);
  assert.equal(run(m).rawInteriorMissSamples, 0);
  assert.equal(run(m).boundaryCapOverflowSamples, .6 * RATE); partition(m);
});
test('no-misses: both conventions count zero', () => {
  const m = result();
  assert.equal(m.wholeRunForgiveness.missedTargetSeconds, 0);
  assert.equal(m.boundaryOnlyForgiveness.missedTargetSeconds, 0); partition(m);
});
test('per-run-monotonicity: new >= old, equality allowed, exact legacy run fields', () => {
  for (const holes of [[], [[0, 6]], [[2, 2.5]], [[0, .8], [5.2, 6]], [[0, .5], [2, 2.5]]]) {
    const f = fixture(holes), m = result(f), legacy = measurePriority(f, 1);
    for (const [i, r] of m.targetRuns.entries()) {
      assert.ok(r.boundaryOnlyForgiveness.countedMissSamples >= r.wholeRunForgiveness.countedMissSamples);
      for (const key of ['startSample', 'endSample', 'targetSamples', 'missedSamples', 'forgivenSamples']) assert.equal(r[key], legacy.targetRuns[i][key]);
    }
    partition(m);
  }
  // Short support has overlapping end windows: take the union, never double credit.
  const f = fixture([[0, 6]]); f.target = [[0, RATE / 2]]; f.targetRuns = [[0, RATE / 2]];
  assert.equal(run(result(f)).rawBoundaryMissSamples, RATE / 2);
  // An exact active ordinal of 16000 is interior; N-16000 is tail-eligible.
  const exact = fixture(); exact.output.fill(0, RATE, RATE + 320); exact.output.fill(0, 5 * RATE, 5 * RATE + 320);
  assert.equal(run(result(exact)).rawInteriorMissSamples, 320);
  assert.equal(run(result(exact)).rawBoundaryMissSamples, 320);
});
test('pause-active-axis: <=0.5s pause consumes no boundary indices, delivery or misses', () => {
  const base = fixture([[.8, 1], [2, 2.5]]), expected = result(base);
  for (const pause of [.4, .5]) {
    const gap = Math.round(pause * RATE), at = RATE / 2;
    const input = new Float32Array(base.input.length + gap), output = input.slice();
    input.set(base.input.subarray(0, at)); input.set(base.input.subarray(at), at + gap);
    output.set(base.output.subarray(0, at)); output.set(base.output.subarray(at), at + gap);
    const f = { ...base, input, output, target: [[0, at], [at + gap, input.length]], targetRuns: [[0, input.length]] };
    const m = result(f);
    assert.equal(run(m).targetSamples, 6 * RATE);
    assert.equal(run(m).missedSamples, .7 * RATE);
    assert.deepEqual(m.wholeRunForgiveness, expected.wholeRunForgiveness);
    assert.deepEqual(m.boundaryOnlyForgiveness, expected.boundaryOnlyForgiveness);
    assert.equal(run(m).rawInteriorMissSamples, .5 * RATE); partition(m);
  }
});
test('invalid-inputs: malformed samples, gain, unknowns and run coverage fail closed', () => {
  const f = fixture();
  for (const gain of [0, -1, NaN, Infinity, null]) assert.throws(() => measureCaliber(f, gain), /gain/);
  assert.throws(() => result({ ...f, output: new Float32Array(1) }), /samples/);
  assert.throws(() => result({ ...f, target: null as any }), /interval/);
  assert.throws(() => result({ ...f, targetRuns: [[0, RATE]] }), /run/);
  f.unknown = [[2 * RATE, 3 * RATE]] as any;
  assert.equal(run(result(f)).targetSamples, 5 * RATE);
});
test('ranking-and-coverage: ties, narrowing and flips are explicit, missing legacy run fails', () => {
  const rows = ['B0', 'B2'].map((arm, i) => ({ arm, record: 'synthetic', bucket: '<8s', ...result(fixture(i ? [[0, .8], [5.2, 6]] : [[2, 3]])) }));
  const legacy = rows.map(r => ({ arm: r.arm, record: r.record, targetRuns: r.targetRuns }));
  const r = makeReport(rows, legacy, {});
  assert.equal(r.segmentAgreement.comparedRuns, 2);
  assert.equal(r.segmentAgreement.mismatchedEntries, 0);
  assert.equal(r.comparison.boundaryOnlyForgiveness.b0MinusB2Samples, .4 * RATE);
  assert.equal(r.comparison.boundaryOnlyForgiveness.b2StillBetter, true);
  assert.equal(r.comparison.change, 'reversed');
  const comparison = (holes: number[][][]) => {
    const cases = holes.map((h, i) => ({ arm: ['B0', 'B2'][i], record: 'synthetic', bucket: '<8s', ...result(fixture(h)) }));
    return makeReport(cases, cases, {}).comparison;
  };
  assert.equal(comparison([[[2, 2.5]], []]).change, 'tie-broken');
  assert.equal(comparison([[], []]).change, 'maintained');
  assert.equal(comparison([[[0, 2]], [[2, 2.5]]]).change, 'narrowed');
  assert.throws(() => makeReport(rows, [{ ...legacy[0], targetRuns: [] }, legacy[1]], {}), /run-agreement/);
});
test('scope-and-privacy: frozen files and sanitized public payloads; actual checker tamper negatives', async () => {
  assert.equal(Object.keys(await protectedHashes()).length, 3);
  const inventory = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(inventory.status, 0);
  const baseline = spawnSync('git', ['ls-tree', '-rz', '--name-only', '37595a1a00b6fa8e7c35a41088d4e673a7b52df0'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(baseline.status, 0);
  const before = new Set(baseline.stdout.split('\0'));
  for (const path of inventory.stdout.split('\0').filter((p: string) => p && !before.has(p))) {
    assert.doesNotMatch(path, /\.(wav|flac|mp3|ogg|mp4|m4a|webm|npy|npz|bin)$/i);
    if (/^(docs|evidence)\//.test(path)) assert.doesNotMatch(await readFile(resolve(ROOT, path), 'utf8'), /(?:\/home\/|\/data\/|file:\/)/);
  }
  for (const payload of [{ audio: [] }, { embedding: [1] }, { frameScores: [1] }, { privatePath: '/home/private/a' }]) assert.throws(() => assertPublicPayload(payload), /privacy/);
  const sourceText = await readFile(resolve(ROOT, 'tools/experiments/cascade/miss-forgiveness-caliber.mjs'), 'utf8');
  assert.doesNotMatch(sourceText, /InferenceSession|onnxruntime|createSession|\.extract\(/);
  const dir = await mkdtemp(resolve(tmpdir(), 'miss-caliber-'));
  try {
    const rows = [];
    for (const [i, arm] of ['B0', 'B2'].entries()) {
      const f = fixture(i ? [[2, 2.5]] : [[2, 3.5]]);
      await writeFile(resolve(dir, `${arm}.wav`), wavBytes(f.output));
      rows.push({ arm, record: 'synthetic', bucket: '<8s', input: 'input.wav', output: `${arm}.wav`, target: f.target, targetRuns: f.targetRuns });
    }
    await writeFile(resolve(dir, 'input.wav'), wavBytes(fixture().input));
    const source = resolve(dir, 'source.json'), path = resolve(dir, 'report.json');
    await writeFile(source, JSON.stringify({ schema: 'miss-caliber-synthetic-wavs@1', rows }));
    const report = await deriveFixtureReport(source);
    const checker = resolve(ROOT, 'tools/experiments/cascade/check-miss-forgiveness-caliber.mjs');
    const check = (args = ['--fixture', source]) => spawnSync(process.execPath, [checker, '--report', path, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
    await writeFile(path, JSON.stringify(report));
    assert.equal(check().status, 0);
    const mutations = [
      (r: any) => { r.arms[0].boundaryOnlyForgiveness.missedTargetSeconds = 0; },
      (r: any) => { r.records[0].targetRuns[0].boundaryOnlyForgiveness.interiorMissSeconds = 0; },
      (r: any) => { r.buckets.pop(); },
      (r: any) => { r.records.pop(); },
    ];
    for (const mutate of mutations) {
      const bad = structuredClone(report); mutate(bad);
      assert.throws(() => compareReport(bad, report), /rederivation/);
      await writeFile(path, JSON.stringify(bad)); const rejected = check();
      assert.equal(rejected.status, 1); assert.match(rejected.stderr, /rederivation/);
    }
    await writeFile(path, JSON.stringify(report));
    assert.equal(check(['--long-private', resolve(dir, 'absent')]).status, 1, 'synthetic report cannot certify canonical data');
    await writeFile(resolve(dir, 'B0.wav'), 'malformed WAV');
    const malformed = check(); assert.equal(malformed.status, 1); assert.ok(!malformed.stderr.includes(dir));
    assert.equal(check(['--fixture', resolve(dir, 'absent.json')]).status, 1);
    const producer = resolve(ROOT, 'tools/experiments/cascade/miss-forgiveness-caliber.mjs');
    for (const args of [[], ['--long-private', dir]]) {
      const failedGit = spawnSync(process.execPath, [producer, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 120000,
        env: { ...process.env, GIT_DIR: resolve(dir, 'private-missing-git-dir') } });
      assert.equal(failedGit.status, 1);
      assert.equal(failedGit.stderr.trim(), 'CAUSE=miss-caliber-input-or-runtime');
      assert.ok(!failedGit.stderr.includes(dir), 'Git stderr must not bypass location sanitization');
    }
    const shipped = await readFile(resolve(ROOT, PUBLIC), 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; });
    if (shipped !== null) assertPublicPayload(JSON.parse(shipped));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
