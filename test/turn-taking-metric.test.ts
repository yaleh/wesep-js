import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
// @ts-ignore Offline JS module validates its runtime inputs.
import { measure, measurePriority, priorityGain, summarizePriority, verifyInheritedBindings, deriveFixtureReport, protectedHashes, assertReport, assertPublicPayload, compareReport, checkPrivacy, ROOT, PUBLIC } from '../tools/experiments/cascade/turn-taking-wrong-person.mjs';
const RATE = 16000;
const signal = (seconds: number, level = .125) => new Float32Array(Math.round(seconds * RATE)).fill(level);
const scaled = (x: Float32Array, gain: number) => Float32Array.from(x, v => v * gain);
const fixture = () => {
  const input = signal(10), output = signal(10);
  output.fill(0, RATE, 3 * RATE); output.fill(0, 8 * RATE);
  return { input, output, target: [[0, 6 * RATE]], nonTarget: [[6 * RATE, 10 * RATE]], unknown: [] };
};
const result = (f = fixture()) => measurePriority(f, priorityGain([f]));

test('constant-gain invariance: both target miss and leak survive positive whole-arm scaling', () => {
  const f = fixture(), expected = result(f);
  for (const gain of [.000001, .125, .25, 4, 1000000]) {
    const m = result({ ...f, output: scaled(f.output, gain) });
    assert.equal(m.missedTargetSeconds, expected.missedTargetSeconds);
    assert.equal(m.leakSeconds, expected.leakSeconds);
    assert.deepEqual(m.targetRuns, expected.targetRuns);
  }
  // Heterogeneous ratios distinguish the median from pooled energy, with zeros included.
  const heterogeneous = { input: signal(.06), output: Float32Array.from([0, .03125, .125].flatMap(v => Array(320).fill(v))),
    target: [[0, 960]], nonTarget: [], unknown: [] };
  assert.equal(priorityGain([heterogeneous]), .25);
  assert.equal(priorityGain([{ ...f, output: signal(10, 0) }]), null);
  for (const gain of [null, 0, -1, NaN, Infinity]) assert.throws(() => measurePriority(f, gain), /gain/);
  assert.throws(() => result({ ...f, output: signal(1) }), /samples/);
  assert.throws(() => result({ ...f, target: null as any }), /interval/);
});
test('within-run missed speech: interior holes are penalized in proportion after the allowance', () => {
  const f = fixture();
  assert.equal(result(f).missedTargetSeconds, 1);
  f.output.fill(0, 3 * RATE, 4 * RATE);
  const m = result(f);
  assert.equal(m.missedTargetSeconds, 2);
  assert.equal(m.targetRuns[0].missSeconds, 3);
  assert.equal(m.runsWithMissOver1s, 1);
});
test('whole-run one-second forgiveness: 0.9 seconds counts zero and 1.5 counts 0.5', () => {
  for (const [missing, counted] of [[.9, 0], [1.5, .5], [1, 0]] as const) {
    const f = fixture(); f.output.fill(.125); f.output.fill(0, RATE, Math.round((1 + missing) * RATE));
    const m = result(f);
    assert.equal(m.missedTargetSeconds, counted);
    assert.equal(m.forgivenTotalSeconds, Math.min(missing, 1));
  }
});
test('two boundaries share one allowance: 0.6 plus 0.6 seconds counts 0.2, with merged placement runs', () => {
  const f = fixture(); f.output.fill(.125);
  f.target = [[0, 3 * RATE], [3 * RATE, 6 * RATE], [RATE, 2 * RATE]];
  f.output.fill(0, 0, .6 * RATE); f.output.fill(0, 5.4 * RATE, 6 * RATE);
  const m = result(f);
  assert.equal(m.targetRuns.length, 1);
  assert.equal(m.missedTargetSeconds, .2);
  assert.equal(m.forgivenTotalSeconds, 1);
  const override = { ...f, targetRuns: [[0, 3 * RATE], [3 * RATE, 6 * RATE]] };
  assert.equal(result(override).missedTargetSeconds, .2, 'explicit adjacent runs cannot mint two allowances');
  assert.equal(result(override).targetRuns.length, 1);
  const paused = { ...f, target: [[0, 3 * RATE], [3.4 * RATE, 6 * RATE]], targetRuns: [[0, 6 * RATE]] };
  assert.equal(result(paused).missedTargetSeconds, .2);
  assert.equal(result(paused).targetSamples, 5.6 * RATE, 'pause-joined allowance does not score pause samples');
});
test('leak event cap: events above two seconds are listed and exact two seconds is allowed', () => {
  const f = fixture(), one = result(f);
  assert.equal(one.leakEvents.length, 1); assert.equal(one.over2sLeakEvents.length, 0);
  f.output.fill(.125, 8 * RATE, 8.5 * RATE);
  const two = result(f);
  assert.equal(two.leakSeconds, 2.5); assert.equal(two.over2sLeakEvents.length, 1);
  assert.equal(two.over2sLeakEvents[0].spanSeconds, 2.5);
  // Exact 0.2-second gaps merge; target samples in a bridged gap are not active leakage.
  f.output.fill(0, 7 * RATE, 7.2 * RATE);
  assert.equal(result(f).leakEvents.length, 1);
});
test('leak total budget: listening-time normalization and pooled aggregation are sample exact', () => {
  const f = fixture(); f.input = signal(120); f.output = signal(120, 0);
  f.output.fill(.125, 0, 6 * RATE); f.output.fill(.125, 6 * RATE, 8 * RATE);
  f.nonTarget = [[6 * RATE, 120 * RATE]];
  assert.equal(result(f).withinTotalLeakBudget, true);
  f.output.fill(.125, 8 * RATE, 8.02 * RATE);
  assert.equal(result(f).withinTotalLeakBudget, false);
  const row = { arm: 'B0', record: 'fixture', ...result(f) };
  const aggregate = summarizePriority([row, { ...row, record: 'second' }]);
  assert.equal(aggregate.listeningSeconds, 240);
  assert.equal(aggregate.leakSeconds, 4.04);
  assert.equal(aggregate.allowedLeakSeconds, 4);
});
test('target exclusion and legacy raw: same-frame ownership, half-open boundaries and old totals preserved', async () => {
  for (const boundary of [1, 159, 160, 319]) {
    const input = signal(.02), output = signal(.02, 0); output.fill(.125, 0, boundary);
    const f = { input, output, target: [[0, boundary]], nonTarget: [[boundary, 320]], unknown: [] };
    assert.equal(measurePriority(f, 1).leakSeconds, 0);
    const old = measure(f, 1);
    assert.equal(old.rawWrongPersonSeconds, 0); assert.equal(old.gainNormalizedWrongPersonSeconds, 0);
  }
  const r = JSON.parse(await readFile(resolve(ROOT, PUBLIC), 'utf8')); assertReport(r);
  assert.deepEqual(r.arms.map((a: any) => [a.arm, a.rawEvents, a.rawWrongPersonSeconds]), [
    ['B0', 15, 4.36], ['B1', 11, 2.54], ['B2', 11, 6.4],
  ]);
  assert.equal(r.historicalEvents.length, 37); assert.equal(r.records.length, 39);
  assert.equal(r.sensitivity.length, 9); assert.equal(r.priority.sensitivity.length, 9);
  assert.equal(r.groups.find((g: any) => g.arm === 'B0' && g.group === 'overlap').gainNormalizedWrongPersonSeconds, .34);
  assert.equal(r.longPool.reconstruction.blocksVerified, 306);
  assert.equal(r.longPool.reconstruction.outputsVerified, 32);
  assert.ok(r.longPool.reconstruction.records.every((x: any) => x.expectedOutputSha256 === x.reconstructedOutputSha256));
});

const wavBytes = (samples: Float32Array) => {
  const b = Buffer.alloc(44 + samples.length * 4);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(3, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(64000, 28);
  b.writeUInt16LE(4, 32); b.writeUInt16LE(32, 34); b.write('data', 36); b.writeUInt32LE(b.length - 44, 40);
  samples.forEach((v, i) => b.writeFloatLE(v, 44 + 4 * i)); return b;
};
test('scope-and-privacy: protected bytes and actual checker reject miss, event-list and reconstruction tampering', async () => {
  const r = JSON.parse(await readFile(resolve(ROOT, PUBLIC), 'utf8')); assertReport(r);
  const source = Buffer.from('frozen scoring support'), hash = createHash('sha256').update(source).digest('hex');
  const bound = { implementation: { 'tools/support.mjs': hash }, sealedImplementation: { 'tools/routes.mjs': hash },
    preservedAfter: { 'evidence/prior.json': hash } };
  await verifyInheritedBindings(bound, async () => source);
  await assert.rejects(() => verifyInheritedBindings(bound, async (path: string) => path === 'tools/support.mjs' ? Buffer.from('changed support') : source), /inherited-source-sha/);
  assert.ok(r.longPool.inheritedSources['tools/experiments/cascade/long-target-probe.mjs']);
  assert.equal(await checkPrivacy(), true); assert.deepEqual(await protectedHashes(), r.bindings.protected);
  for (const payload of [{ frames: [1] }, { embeddings: [1] }, { frameScores: [1] }, { locator: '/home/private/audio' }]) {
    assert.throws(() => assertPublicPayload({ ...r, payload }), /privacy/);
  }
  const parent = resolve(ROOT, '.quay/turn-taking-tests'); await mkdir(parent, { recursive: true });
  const dir = await mkdtemp(resolve(parent, 'case-'));
  try {
    const f = fixture(); f.output.fill(.125, 8 * RATE, 8.5 * RATE);
    await writeFile(resolve(dir, 'input.wav'), wavBytes(f.input));
    const rows = [];
    for (const [i, arm] of ['B0', 'B1', 'B2'].entries()) {
      await writeFile(resolve(dir, `${arm}.wav`), wavBytes(scaled(f.output, [.25, .5, 1][i]!)));
      rows.push({ arm, record: 'synthetic-turn', recordOrdinal: 0, scene: 'P1', input: 'input.wav', output: `${arm}.wav`,
        target: f.target, nonTarget: f.nonTarget, unknown: [], rawEvents: [[6 * RATE, 8.5 * RATE]], rawActiveSamples: 2.5 * RATE });
    }
    const source = resolve(dir, 'source.json');
    await writeFile(source, JSON.stringify({ schema: 'turn-taking-synthetic-wavs@1', rows }));
    const synthetic = await deriveFixtureReport(source), path = resolve(dir, 'report.json');
    const checker = fileURLToPath(new URL('../tools/experiments/cascade/check-turn-taking-wrong-person.mjs', import.meta.url));
    const run = () => spawnSync(process.execPath, [checker, '--report', path, '--fixture', source], {
      cwd: ROOT, encoding: 'utf8', timeout: 120000, env: { ...process.env, HOME: resolve(dir, 'absent-home') },
    });
    await writeFile(path, JSON.stringify(synthetic)); assert.equal(run().status, 0);
    const mutations = [
      (bad: any) => { bad.priority.arms[0].missedTargetSeconds = 0; },
      (bad: any) => { bad.priority.arms[0].over2sLeakEvents = []; },
      (bad: any) => { bad.reconstruction.outputsVerified = 0; bad.reconstruction.verified = false; },
    ];
    for (const mutate of mutations) {
      const bad = structuredClone(synthetic); mutate(bad);
      assert.throws(() => compareReport(bad, synthetic), /rederivation/);
      await writeFile(path, JSON.stringify(bad));
      const rejected = run(); assert.equal(rejected.status, 1); assert.match(rejected.stderr, /rederivation/);
    }
    await writeFile(resolve(dir, 'B0.wav'), Buffer.from('malformed WAV'));
    const broken = run(); assert.equal(broken.status, 1); assert.ok(!broken.stderr.includes(dir));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
