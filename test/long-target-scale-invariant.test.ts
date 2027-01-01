import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, mkdtemp, writeFile, rm, symlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
// @ts-ignore Additive offline measurement is runtime-validated.
import { frameMeasurements, metrics, measuredGain, contractCounterexample, compareDerivedReport } from '../tools/experiments/cascade/long-target-scale-invariant.mjs';

const audio = (...levels: number[]) => Float32Array.from(levels.flatMap(x => Array(320).fill(x)));
const measure = (x: Float32Array, y: Float32Array) => metrics(frameMeasurements(x, y));

test('constant-gain invariance: author-ruling primary gainNormalizedDelivery', () => {
  const x = audio(.125, .125), y = audio(.125, .125);
  assert.equal(measure(x, y).gainNormalizedDelivery,
    measure(x, Float32Array.from(y, v => v * .25)).gainNormalizedDelivery);
  // The old ratio remains descriptive: the ruling does not pretend it is invariant.
  assert.equal(measure(x, y).inputReferencedSurvival, 1);
  assert.equal(measure(x, Float32Array.from(y, v => v * .25)).inputReferencedSurvival, 0);
});
test('real-loss sensitivity: zeroing half the target frames halves primary delivery', () => {
  const x = audio(.125, .125, .125, .125);
  assert.equal(measure(x, x).gainNormalizedDelivery, 1);
  assert.equal(measure(x, audio(.125, .125, 0, 0)).gainNormalizedDelivery, .5);
  assert.equal(measure(x, x).inputReferencedSurvival, 1);
  assert.equal(measure(x, audio(.125, .125, 0, 0)).inputReferencedSurvival, .5);
});
test('gainNormalizedDelivery is invariant to uniform positive whole-arm gain', () => {
  const x = audio(.125, .25, .125, .25), y = audio(.0625, .125, .0625, 0);
  for (const gain of [.000001, .25, 4, 1000000]) {
    assert.equal(measure(x, Float32Array.from(y, v => v * gain)).gainNormalizedDelivery,
      measure(x, y).gainNormalizedDelivery);
  }
});
test('input frames below 0.01 do not enter the comparable target denominator', () => {
  const m = measure(audio(.125, .005, 0), audio(.125, .5, .5));
  assert.equal(m.targetSamples, 320); assert.equal(m.oldFixedThresholdDelivery, 1);
  assert.equal(m.inputReferencedSurvival, 1); assert.equal(m.gainNormalizedDelivery, 1);
});
test('both criteria decrease on actual loss; old threshold retains its gain artifact', () => {
  const x = audio(.015625, .03125, .0625, .125);
  const full = measure(x, Float32Array.from(x, v => v * .125));
  const lost = measure(x, audio(0, 0, .0078125, .015625));
  assert.equal(full.oldFixedThresholdDelivery, .25);
  assert.equal(full.inputReferencedSurvival, 0);
  assert.equal(full.gainNormalizedDelivery, 1);
  assert.equal(lost.gainNormalizedDelivery, .5);
  const unscaledFull = measure(x, x), unscaledLost = measure(x, audio(0, 0, .0625, .125));
  assert.equal(unscaledFull.inputReferencedSurvival, 1);
  assert.equal(unscaledLost.inputReferencedSurvival, .5);
});

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const REPORT = resolve(ROOT, 'evidence/cascade/long-target-delivery-scale-invariant.json');
const CHECKER = resolve(ROOT, 'tools/experiments/cascade/check-long-target-scale-invariant.mjs');
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const published = async () => JSON.parse(await readFile(REPORT, 'utf8'));

test('zero median and empty support are not promoted to delivery; malformed samples fail closed', () => {
  const x = audio(.125, .125, .125);
  assert.equal(measuredGain(frameMeasurements(x, audio(0, 0, .125))), 0);
  assert.equal(measure(x, audio(0, 0, .125)).gainNormalizedDelivery, null);
  assert.equal(measure(x, audio(0, 0, 0)).inputReferencedSurvival, 0);
  assert.equal(measure(audio(0), audio(.125)).inputReferencedSurvival, null);
  assert.equal(measure(audio(0), audio(.125)).gainNormalizedDelivery, null);
  assert.equal(measure(audio(0), audio(.125)).gainNormalizedDeliveryReason, 'empty-target-support');
  for (const gain of [null, 0, -1, NaN, Infinity]) {
    const m = metrics(frameMeasurements(x, x), gain);
    assert.equal(m.gainNormalizedDelivery, null);
    assert.equal(m.normalizedDeliveredSamples, null);
    assert.equal(m.gainNormalizedDeliveryReason, 'invalid-arm-gain');
  }
  assert.equal(measure(x, x).gainNormalizedDeliveryReason, null);
  assert.throws(() => measure(audio(.125), audio(.125, .125)), /samples/);
  assert.throws(() => measure(audio(NaN), audio(.125)), /samples/);
  const partial = measure(new Float32Array(321).fill(.125), new Float32Array(321).fill(.125));
  assert.equal(partial.targetSamples, 321);
});

test('published old per-file and group values exactly match the frozen report', async () => {
  const r = await published(), old = JSON.parse(await readFile(resolve(ROOT, 'evidence/cascade/long-target-probe.json'), 'utf8'));
  assert.equal(r.newInferenceCalls, 0); assert.equal(r.status, 'complete');
  assert.equal(r.conventions.primaryMetric, 'gainNormalizedDelivery');
  assert.equal(r.counterexample.inputReferencedInvariantSatisfied, false);
  assert.equal(r.counterexample.gainNormalizedInvariantSatisfied, true);
  for (const [i, row] of r.records.entries()) {
    assert.equal(row.id, old.records[i].id); assert.equal(row.arm, old.records[i].arm);
    assert.equal(row.targetSamples, old.records[i].targetSamples);
    assert.equal(row.oldDeliveredSamples, old.records[i].deliveredSamples);
    assert.equal(row.oldFixedThresholdDelivery, old.records[i].deliveryRate);
    assert.ok(Object.hasOwn(row, 'gainNormalizedDelivery'));
    assert.ok(Object.hasOwn(row, 'inputReferencedSurvival'));
  }
  assert.deepEqual(r.groups.map((g: { n: number }) => g.n), [2, 2, 4, 4, 10, 10]);
  for (const [i, g] of r.groups.entries()) assert.equal(g.oldFixedThresholdDelivery, old.groups[i].deliveryRate);
  assert.ok(r.arms[0].medianGain >= .15 && r.arms[0].medianGain <= .22);
  assert.ok(r.arms[1].medianGain >= .95 && r.arms[1].medianGain <= 1.05);
});

test('checker CLI rejects gain=1, missing/merged columns and missing cache without private inputs', async () => {
  const parent = resolve(ROOT, '.quay/long-target-scale-tests'); await mkdir(parent, { recursive: true });
  const dir = await mkdtemp(resolve(parent, 'case-'));
  const check = (p: string, extra: string[] = []) => spawnSync(process.execPath, [CHECKER, '--report', p, ...extra],
    { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 1024 * 1024 });
  try {
    for (const [name, mutate, cause] of [
      ['gain-one', (r: any) => { r.arms[0].medianGain = 1; }, /gain/],
      ['old-column-removed', (r: any) => { delete r.records[0].oldFixedThresholdDelivery; }, /metric-columns/],
      ['merged-metrics', (r: any) => { delete r.records[0].gainNormalizedDelivery; r.records[0].delivery = .9; }, /metric-columns/],
      ['claimed-blocked', (r: any) => { r.status = 'blocked-contract'; }, /schema/],
    ] as const) {
      const report = await published(); mutate(report); const path = resolve(dir, `${name}.json`);
      await writeFile(path, JSON.stringify(report)); const result = check(path);
      assert.equal(result.error, undefined); assert.equal(result.status, 1, name); assert.match(result.stderr, cause);
    }
    const missing = check(REPORT, ['--private-out', resolve(dir, 'absent')]);
    assert.equal(missing.status, 1); assert.match(missing.stderr, /input-or-runtime/);
    assert.ok(!missing.stderr.includes(dir), 'sanitize private locators on error');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('in-band gain mutation is rejected by the production comparison seam without private cache', async () => {
  const expected = await published(), mutated = structuredClone(expected);
  compareDerivedReport(expected, structuredClone(expected));
  mutated.arms[0].medianGain = .2;
  assert.throws(() => compareDerivedReport(mutated, expected), /rederivation/);
});

test('CLI entry points execute and reject invalid requests through a symlinked checkout', async () => {
  const parent = resolve(ROOT, '.quay/long-target-scale-tests'); await mkdir(parent, { recursive: true });
  const dir = await mkdtemp(resolve(parent, 'alias-'));
  try {
    const alias = resolve(dir, 'checkout'); await symlink(ROOT, alias, 'dir');
    for (const [file, args, cause] of [
      ['check-long-target-scale-invariant.mjs', ['--report', resolve(dir, 'absent.json')], /input-or-runtime/],
      ['run-long-target-scale-invariant.mjs', ['--out', resolve(dir, 'forbidden.json')], /public-location/],
    ] as const) {
      const r = spawnSync(process.execPath, [resolve(alias, 'tools/experiments/cascade', file), ...args],
        { cwd: ROOT, encoding: 'utf8', timeout: 10000 });
      assert.equal(r.error, undefined); assert.equal(r.status, 1, file); assert.match(r.stderr, cause);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('scope-and-privacy: public report has no raw media, embeddings, frame scores or private locations', async () => {
  const r = await published();
  // @ts-ignore Runtime schema has deliberate privacy guards.
  const { assertReport, verifyPrivacy, assertAddedPaths } = await import('../tools/experiments/cascade/long-target-scale-invariant.mjs');
  assertReport(r);
  for (const bad of [{ frames: [1, 2] }, { frameScores: [1] }, { embeddings: [1] }, { path: '/data/PRIVATE_SENTINEL' }]) {
    assert.throws(() => assertReport({ ...r, privateData: bad }), /privacy/);
  }
  assert.equal(r.populationInferenceAllowed, false);
  for (const g of r.groups) assert.equal(g.populationInferenceAllowed, false);
  assert.deepEqual(await verifyPrivacy(), r.privacy);
  assert.deepEqual(Object.keys(r.privacy.baselineFixtures), [
    'test/fixtures/audio/mixture-1s.wav', 'test/fixtures/audio/reference-3s.wav',
  ]);
  const fixtures = Object.keys(r.privacy.baselineFixtures);
  assertAddedPaths([...fixtures, 'tasks/gap-wesep-multireference-embedding-eval.md'], fixtures);
  for (const path of ['test/new-private.wav', 'evidence/embedding.npy', 'evidence/frame-scores.json',
    '.quay/long-target-outputs/raw.wav']) assert.throws(() => assertAddedPaths([...fixtures, path], fixtures), /privacy/);
  const changedPin = structuredClone(r); changedPin.privacy.baselineFixtures[fixtures[0]!] = '0'.repeat(64);
  assert.throws(() => assertReport(changedPin), /privacy/);
});

test('protected prior report, task and pinned implementation hashes remain byte-identical', async () => {
  const r = await published();
  for (const [path, expected] of Object.entries(r.bindings.protected)) {
    assert.equal(digest(await readFile(resolve(ROOT, path))), expected, path);
  }
  assert.deepEqual(contractCounterexample(), r.counterexample);
});
