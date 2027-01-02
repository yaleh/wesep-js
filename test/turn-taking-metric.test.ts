import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
// @ts-ignore Offline JS module has runtime input validation.
import { measure, gainEnergy, poolGain, deriveReport, assertReport, compareReport, checkPrivacy, ROOT, PUBLIC } from '../tools/experiments/cascade/turn-taking-wrong-person.mjs';
const audio = (...levels: number[]) => Float32Array.from(levels.flatMap(x => Array(320).fill(x)));
const fixture = () => ({ input: audio(.125, .125, .125, .125, .125), output: audio(.125, .125, 0, 0, 0),
  target: [[0, 320]], nonTarget: [[320, 1600]], unknown: [] });
const scaled = (x: Float32Array, gain: number) => Float32Array.from(x, v => v * gain);

test('constant-gain invariance: target-calibrated primary survives whole-output positive scaling', () => {
  const f = fixture(), expected = measure(f, poolGain([gainEnergy(f)]));
  for (const gain of [.000001, .125, .25, 4, 1000000]) {
    const g = { ...f, output: scaled(f.output, gain) }, m = measure(g, poolGain([gainEnergy(g)]));
    assert.equal(m.gainNormalizedWrongPersonSeconds, expected.gainNormalizedWrongPersonSeconds);
    assert.equal(m.gainNormalizedActiveSamples, expected.gainNormalizedActiveSamples);
  }
  assert.equal(measure({ ...f, output: scaled(f.output, .01) }, .01).rawWrongPersonSeconds, 0);
});
test('real-leakage sensitivity: twice the exclusive non-target support doubles primary seconds', () => {
  const f = fixture(), one = measure(f, 1);
  const two = measure({ ...f, output: audio(.125, .125, .125, 0, 0) }, 1);
  assert.equal(one.gainNormalizedWrongPersonSeconds, .02);
  assert.equal(two.gainNormalizedWrongPersonSeconds, .04);
  assert.equal(two.gainNormalizedActiveSamples, 2 * one.gainNormalizedActiveSamples);
});
test('target exclusion: injecting only target samples cannot change wrong-person support with frozen gain', () => {
  const f = fixture(), m = measure(f, 1);
  const changed = measure({ ...f, output: audio(10, .125, 0, 0, 0) }, 1);
  assert.equal(changed.gainNormalizedWrongPersonSeconds, m.gainNormalizedWrongPersonSeconds);
  assert.equal(changed.rawWrongPersonSeconds, m.rawWrongPersonSeconds);
  assert.equal(changed.relativeToInputWrongPersonSeconds, m.relativeToInputWrongPersonSeconds);
  const overlap = measure({ ...f, target: [[0, 640]] }, 1);
  assert.equal(overlap.gainNormalizedWrongPersonSeconds, 0);
});
test('one-sample boundary and half-open intervals: target/unknown samples never enter emitted support', () => {
  const f = { input: new Float32Array(321).fill(.125), output: new Float32Array(321).fill(.125),
    target: [[0, 319]], nonTarget: [[0, 321]], unknown: [[320, 321]] };
  const m = measure(f, 1);
  assert.equal(m.gainNormalizedActiveSamples, 1);
  assert.equal(m.gainNormalizedWrongPersonSeconds, 1 / 16000);
  assert.deepEqual(m.events.gainNormalized, [{ startSample: 319, endSample: 320, activeSamples: 1 }]);
  assert.equal(gainEnergy(f).samples, 0, 'overlap cannot calibrate target gain');
  assert.throws(() => measure({ ...f, nonTarget: [[0, 322]] }, 1), /interval/);
});
test('three-convention direction and legacy raw: preserve gap-inclusive envelopes and gap-exclusive support', () => {
  const f = { input: audio(.125, .125, .125, .125), output: audio(.125, .125, 0, .125),
    target: [[0, 320]], nonTarget: [[320, 1280]], unknown: [] };
  const m = measure(f, 1);
  for (const k of ['rawWrongPersonSeconds', 'gainNormalizedWrongPersonSeconds', 'relativeToInputWrongPersonSeconds']) assert.equal(m[k], .06);
  assert.equal(m.rawActiveSamples, 640);
  const lost = measure({ ...f, output: audio(.125, .125, 0, 0) }, 1);
  for (const k of ['rawWrongPersonSeconds', 'gainNormalizedWrongPersonSeconds', 'relativeToInputWrongPersonSeconds']) assert.ok(lost[k] < m[k]);
});
test('invalid gain and malformed/absent inputs fail closed rather than reporting zero leakage', () => {
  const f = fixture();
  for (const gain of [null, 0, -1, NaN, Infinity]) {
    const m = measure(f, gain);
    assert.equal(m.gainNormalizedWrongPersonSeconds, null);
    assert.equal(m.gainNormalizedReason, 'invalid-target-gain');
  }
  assert.equal(poolGain([gainEnergy({ ...f, output: audio(0, 0, 0, 0, 0) })]), null);
  assert.equal(poolGain([]), null);
  assert.throws(() => measure({ ...f, output: audio(.125) }, 1), /samples/);
  assert.throws(() => measure({ ...f, input: audio(NaN, 0, 0, 0, 0) }, 1), /samples/);
  assert.throws(() => measure({ ...f, target: null }, 1), /interval/);
});

const report = async () => JSON.parse(await readFile(resolve(ROOT, PUBLIC), 'utf8'));
test('published coverage: historical events, raw seconds, scene groups and entire sensitivity grid', async () => {
  const r = await report(); assertReport(r);
  assert.equal(r.newInferenceCalls, 0);
  assert.deepEqual(r.arms.map((a: any) => [a.arm, a.rawEvents, a.rawWrongPersonSeconds]), [
    ['B0', 15, 4.36], ['B1', 11, 2.54], ['B2', 11, 6.4],
  ]);
  assert.equal(r.historicalEvents.length, 37);
  assert.equal(r.records.length, 39);
  assert.equal(r.groups.length, 12);
  assert.equal(r.sensitivity.length, 9);
  assert.equal(r.sensitivityGroups.length, 36);
  assert.equal(r.groups.find((g: any) => g.arm === 'B0' && g.group === 'overlap').rawEvents, 0);
  assert.equal(r.groups.find((g: any) => g.arm === 'B0' && g.group === 'two-source').rawEvents, 1);
  assert.deepEqual(r.sensitivity.map((x: any) => x.offsetDb), [-6, -6, -6, 0, 0, 0, 6, 6, 6]);
});
test('checker rejects a significantly-lower B0 normalized reading through the actual CLI', async () => {
  const r = await report();
  const parent = resolve(ROOT, '.quay/turn-taking-tests'); await mkdir(parent, { recursive: true });
  const dir = await mkdtemp(resolve(parent, 'case-'));
  const checker = fileURLToPath(new URL('../tools/experiments/cascade/check-turn-taking-wrong-person.mjs', import.meta.url));
  try {
    compareReport(r, structuredClone(r));
    const bad = structuredClone(r); bad.arms[0].gainNormalizedWrongPersonSeconds = .001;
    assert.throws(() => compareReport(bad, r), /rederivation/);
    const path = resolve(dir, 'tampered.json'); await writeFile(path, JSON.stringify(bad));
    const result = spawnSync(process.execPath, [checker, '--report', path], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
    assert.equal(result.error, undefined); assert.equal(result.status, 1); assert.match(result.stderr, /rederivation/);
    const missing = spawnSync(process.execPath, [checker, '--report', resolve(ROOT, PUBLIC), '--private-out', resolve(dir, 'missing')],
      { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
    assert.equal(missing.status, 1); assert.ok(!missing.stderr.includes(dir));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('scope-and-privacy: no added media, embeddings, frame scores or private absolute paths; protected bytes unchanged', async () => {
  const r = await report(); assertReport(r);
  assert.equal(await checkPrivacy(), true);
  for (const payload of [{ frames: [1] }, { embeddings: [1] }, { frameScores: [1] }, { locator: '/home/private/audio' }]) {
    assert.throws(() => assertReport({ ...r, payload }), /privacy/);
  }
  // This validates every protected source and prior evidence hash, without inference.
  compareReport(r, await deriveReport());
});
