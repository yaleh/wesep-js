import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
// @ts-ignore Offline JS module has runtime input validation.
import { measure, gainEnergy, poolGain, deriveFixtureReport, protectedHashes, assertReport, assertPublicPayload, compareReport, checkPrivacy, ROOT, PUBLIC } from '../tools/experiments/cascade/turn-taking-wrong-person.mjs';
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
test('target exclusion within one frame: target and unknown energy cannot activate silent non-target samples', () => {
  for (const boundary of [1, 159, 160, 319]) {
    const input = new Float32Array(320).fill(.125), output = new Float32Array(320);
    output.fill(.125, 0, boundary);
    const f = { input, output, target: [[0, boundary]], nonTarget: [[boundary, 320]], unknown: [] };
    const m = measure(f, 1);
    assert.equal(m.gainNormalizedActiveSamples, 0);
    assert.equal(m.gainNormalizedWrongPersonSeconds, 0);
    assert.equal(m.rawWrongPersonSeconds, 0);
    assert.equal(m.relativeToInputWrongPersonSeconds, 0);
    const unknown = measure({ ...f, target: [], unknown: [[0, boundary]] }, 1);
    assert.equal(unknown.gainNormalizedActiveSamples, 0);
  }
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

// Generated FLOAT WAVs live only in ignored per-test scratch; no private media or
// model runtime is needed. Historical raw spans are specified, not re-measured.
const wavBytes = (samples: Float32Array) => {
  const b = Buffer.alloc(44 + samples.length * 4);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(3, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(64000, 28);
  b.writeUInt16LE(4, 32); b.writeUInt16LE(32, 34); b.write('data', 36); b.writeUInt32LE(b.length - 44, 40);
  samples.forEach((v, i) => b.writeFloatLE(v, 44 + 4 * i)); return b;
};
async function withWavFixture(run: (dir: string, source: string, r: any) => Promise<void>) {
  const parent = resolve(ROOT, '.quay/turn-taking-tests'); await mkdir(parent, { recursive: true });
  const dir = await mkdtemp(resolve(parent, 'case-'));
  try {
    await writeFile(resolve(dir, 'input.wav'), wavBytes(audio(.125, .125, .125, .125, .125)));
    // Target occupies only half the first frame: silent non-target samples in
    // the same frame must not be activated by target energy.
    const signal = audio(.125, .125, 0, 0, 0); signal.fill(0, 160, 320);
    const rows = [];
    for (const [i, arm] of ['B0', 'B1', 'B2'].entries()) {
      await writeFile(resolve(dir, `${arm}.wav`), wavBytes(scaled(signal, [.25, .5, 1][i]!)));
      rows.push({ arm, record: 'synthetic-turn', recordOrdinal: 0, scene: 'P1', input: 'input.wav', output: `${arm}.wav`,
        target: [[0, 160]], nonTarget: [[160, 1600]], unknown: [], rawEvents: [[320, 640]], rawActiveSamples: 320 });
    }
    const source = resolve(dir, 'source.json');
    await writeFile(source, JSON.stringify({ schema: 'turn-taking-synthetic-wavs@1', rows }));
    await run(dir, source, await deriveFixtureReport(source));
  } finally { await rm(dir, { recursive: true, force: true }); }
}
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
  await withWavFixture(async (dir, source, r) => {
    const checker = fileURLToPath(new URL('../tools/experiments/cascade/check-turn-taking-wrong-person.mjs', import.meta.url));
    const run = (args: string[]) => spawnSync(process.execPath, [checker, ...args], {
      cwd: ROOT, encoding: 'utf8', timeout: 120000, env: { ...process.env, HOME: resolve(dir, 'absent-home') },
    });
    assert.deepEqual(r.arms.map((a: any) => a.gainNormalizedWrongPersonSeconds), [.02, .02, .02]);
    const path = resolve(dir, 'report.json'); await writeFile(path, JSON.stringify(r));
    const good = run(['--report', path, '--fixture', source]);
    assert.equal(good.error, undefined); assert.equal(good.status, 0, good.stderr);
    assert.equal(JSON.parse(good.stdout).mode, 'synthetic-wav-rederivation');
    const bad = structuredClone(r); bad.arms[0].gainNormalizedWrongPersonSeconds = .001;
    assert.throws(() => compareReport(bad, r), /rederivation/);
    await writeFile(path, JSON.stringify(bad));
    const result = run(['--report', path, '--fixture', source]);
    assert.equal(result.error, undefined); assert.equal(result.status, 1); assert.match(result.stderr, /rederivation/);
    const canonical = run(['--report', resolve(ROOT, PUBLIC), '--fixture', source]);
    assert.equal(canonical.status, 1); assert.match(canonical.stderr, /fixture-report-schema/);
    const missing = run(['--report', path, '--fixture', resolve(dir, 'missing.json')]);
    assert.equal(missing.status, 1); assert.ok(!missing.stderr.includes(dir));
    const conflict = run(['--report', path, '--fixture', source, '--private-out', dir]);
    assert.equal(conflict.status, 1); assert.match(conflict.stderr, /source-conflict/);
    await writeFile(resolve(dir, 'B0.wav'), Buffer.from('malformed WAV'));
    const brokenWav = run(['--report', path, '--fixture', source]);
    assert.equal(brokenWav.status, 1); assert.ok(!brokenWav.stderr.includes(dir));
  });
});
test('scope-and-privacy: no added media, embeddings, frame scores or private absolute paths; protected bytes unchanged', async () => {
  const r = await report(); assertReport(r);
  assert.equal(await checkPrivacy(), true);
  for (const payload of [{ frames: [1] }, { embeddings: [1] }, { frameScores: [1] }, { locator: '/home/private/audio' }]) {
    assert.throws(() => assertReport({ ...r, payload }), /privacy/);
  }
  // Validate protected bytes independently from optional private-cache integration.
  const protectedFiles = await protectedHashes();
  assert.deepEqual(protectedFiles, r.bindings.protected);
  await withWavFixture(async (_dir, source, synthetic) => {
    compareReport(synthetic, await deriveFixtureReport(source));
    assert.equal(synthetic.newInferenceCalls, 0);
    for (const payload of [{ frames: [1] }, { embeddings: [1] }, { locator: '/home/private/audio' }]) {
      assert.throws(() => assertPublicPayload({ ...synthetic, payload }), /privacy/);
    }
  });
});
