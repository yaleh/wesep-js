import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
// @ts-ignore Offline JavaScript validates its inputs at runtime.
import { ROOT, PUBLIC, grid, scoreReplay, tableRow, replayCached, coverageState, decisionAvailability, primaryVerdict, paretoFrontier, registration, inspect, assertPrivateFree, check, mutations, hash } from '../tools/experiments/cascade/miss-first-operating-point.mjs';
// @ts-ignore Frozen inherited metric is the compatibility oracle.
import { measureCaliber } from '../tools/experiments/cascade/miss-forgiveness-caliber.mjs';
// @ts-ignore Existing canonical encoder, not a model.
import { wavBytes } from '../tools/experiments/cascade/real-detectors.mjs';
const fixture = (holes: number[][] = []) => {
  const input = new Float32Array(6 * 16000).fill(.125), output = input.slice();
  for (const [a, b] of holes) output.fill(0, Math.round(a! * 16000), Math.round(b! * 16000));
  return { input, output, target: [[0, input.length]], targetRuns: [[0, input.length]], nonTarget: [], unknown: [] };
};
const report = async () => JSON.parse(await readFile(resolve(ROOT, PUBLIC), 'utf8'));

test('a-inherited-interior: same segment/input equals landed boundary-only metric', () => {
  const f = fixture([[2, 2.5], [0, .8], [5.2, 6]]);
  const m = scoreReplay(f.input, { spans: f.target, runs: f.targetRuns }, { output: f.output, exclusions: [] }, 1);
  assert.equal(m.interiorMissSamples / 16000, measureCaliber(f, 1).boundaryOnlyForgiveness.missedTargetSeconds);
  assert.equal(m.interiorMissSamples / 16000, 1.1);
});
test('b-boundaries: shared one-second cap; interior never forgiven', () => {
  assert.equal(measureCaliber(fixture([[2, 2.5]]), 1).boundaryOnlyForgiveness.interiorMissSeconds, .5);
  assert.equal(measureCaliber(fixture([[0, .5], [5.5, 6]]), 1).boundaryOnlyForgiveness.interiorMissSeconds, 0);
  assert.equal(measureCaliber(fixture([[0, .8], [5.2, 6]]), 1).boundaryOnlyForgiveness.interiorMissSeconds, .6);
});
test('c-long-pool-leakage: not-evaluable is never a measured zero', async () => {
  const r = await report(); await inspect(r);
  for (const p of r.analysis.table) { assert.equal(p.leak.status, 'not-evaluable'); assert.equal(p.leakSeconds, null); }
  assert.deepEqual(r.analysis.defaultReconciliation.actual, { B0: 29.66, B2: 21.22 });
  for (const p of r.analysis.table.filter((p: any) => p.kind === 'default')) {
    assert.equal(p.substitutedB0Windows, 0); assert.equal(p.excludedWindows, 0);
    assert.ok(p.duty >= p.routedSampleFraction); assert.ok(p.contextDuty >= p.duty);
  }
});
test('d-calibration-leakage: no support, no calibrated leakage or selected operating point', async () => {
  const r = await report(), leak = r.analysis.pilotLeakage;
  assert.equal(leak.calibration.status, 'not-evaluable'); assert.equal(leak.calibration.leakSeconds, null);
  assert.equal(leak.calibratedLeakage, false); assert.equal(leak.role, 'descriptive-only-not-in-any-decision');
  assert.equal(r.analysis.operatingPointNotSelectable.value, true);
  assert.equal(r.analysis.operatingPointNotSelectable.selectedOperatingPoint, null);
  assert.equal(r.analysis.operatingPointNotSelectable.reasons.length, 2);
  assert.equal(r.analysis.operatingPointNotSelectable.requiredAssets.length, 2);
  const altered = structuredClone(r); altered.analysis.pilotLeakage.readings[0].leakSeconds = 1000;
  await assert.rejects(inspect(altered), /analysis-rederivation/);
  assert.deepEqual(primaryVerdict(r.analysis.table), r.analysis.primary, 'verdict takes no leakage argument');
});
test('e-missing-decision-input: not_computable names artifacts without new inference', () => {
  const missing = decisionAvailability(null, null, [{ id: 'fixture' }], 'B2');
  assert.deepEqual(missing, ['detectors.json:stage.records/references']);
  const r = tableRow(grid()[1], [], missing);
  assert.equal(r.status, 'not_computable'); assert.deepEqual(r.missingArtifacts, missing);
  assert.equal(Object.hasOwn(r, 'interiorMissSeconds'), false);
  assert.equal(primaryVerdict([r]).value, 'not_computable');
});
test('f-zero-new-inference: replay only owns/substitutes identity-matched contexts, excludes absence', async () => {
  const input = new Float32Array(64000).fill(.125), codes = new Uint8Array(input.length).fill(2), record = { id: 'fixture', sha256: 'a'.repeat(64) };
  const block = new Float32Array(32000).fill(.25), contextSha256 = hash(wavBytes(input.subarray(0, 32000)));
  const cache = new Map([['fixture:B0:0', { inputSha256: record.sha256, contextSha256, start: 0, validSamples: 32000, audio: block }]]);
  const r = replayCached(input, codes, cache, record, 'B1');
  assert.equal(r.newInferenceCalls, 0); assert.equal(r.coverage.substitutedB0Windows, 1);
  assert.equal(r.coverage.excludedWindows, 1); assert.equal(r.exclusions[0].start, 32000);
  const measured = scoreReplay(input, { spans: [[0, input.length]], runs: [[0, input.length]] }, r, 1);
  assert.equal(measured.excludedTargetRuns, 1); assert.equal(measured.targetSamples, 0, 'missing support cannot be counted as missed or delivered');
  assert.throws(() => replayCached(input, codes, cache, record, 'B2', true), /default-must-use-own/);
  cache.get('fixture:B0:0')!.inputSha256 = 'b'.repeat(64);
  assert.equal(replayCached(input, codes, cache, record, 'B1').coverage.excludedWindows, 2, 'wrong mixture identity rejected');
  assert.equal((await report()).newInferenceCalls, 0);
});
test('g-coverage-floor: above ten percent excluded means counts only, never miss metric', () => {
  assert.equal(coverageState(9, 0, 1).sufficient, true, 'exact 10% accepted');
  assert.equal(coverageState(8, 0, 1).sufficient, false);
  const row = tableRow(grid()[1], [{ ownOutputWindows: 8, substitutedB0Windows: 0, excludedWindows: 1, exclusions: [] }]);
  assert.equal(row.status, 'not_computable'); assert.equal(Object.hasOwn(row, 'interiorMissSeconds'), false);
  assert.equal(Object.hasOwn(row, 'boundaryMissSeconds'), false);
});
test('registration-survives-absent-report: frozen identity never follows later documentation commits', async () => {
  const fixed = await registration();
  assert.equal(fixed.commit, 'dee9d0ace97072afa508b7cfe961803d62c5f86b');
  assert.deepEqual(fixed, (await report()).registration);
  await assert.rejects(registration('e00d15e0000000000000000000000000000000000'), /registration-commit/);
});
test('pareto-never-compares-missing-target-support: partial zero cannot dominate complete point', () => {
  const complete = { id: 'complete', status: 'computed', interiorMissSeconds: 2, duty: .5, excludedWindows: 0, excludedTargetRuns: 0 };
  const partial = { id: 'partial', status: 'computed', interiorMissSeconds: 0, duty: .1, excludedWindows: 1, excludedTargetRuns: 1 };
  assert.deepEqual(paretoFrontier([complete, partial]), ['complete']);
  assert.equal(primaryVerdict([complete, partial]).value, 'not_computable');
});
test('checker-five-cli-mutations: rejects reduced miss, leak zero, selection, calibration and low coverage', async () => {
  const result = await mutations(); assert.equal(result.ok, true); assert.equal(result.cases.length, 5);
  assert.ok(result.cases.every((r: any) => r.exit === 1));
  assert.equal((await check()).rawReplay, false);
  const failed = spawnSync(process.execPath, [resolve(ROOT, 'tools/experiments/cascade/check-miss-first-operating-point.mjs'),
    '--long-private', resolve(ROOT, '.quay/miss-first-cache-does-not-exist')], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  assert.equal(failed.status, 1); assert.doesNotMatch(failed.stderr, /\/(?:home|data)\//);
});
test('scope-and-privacy: additive implementation and sanitized report; predecessor bytes unchanged', async () => {
  assertPrivateFree(await report()); assertPrivateFree(await readFile(resolve(ROOT, 'docs/experiments/miss-first-operating-point.md'), 'utf8'));
  for (const value of [{ samples: [1] }, { embedding: [1] }, { frameScores: [] }, '/home/private/media.wav']) assert.throws(() => assertPrivateFree(value));
  const source = await readFile(resolve(ROOT, 'tools/experiments/cascade/miss-first-operating-point.mjs'), 'utf8');
  assert.doesNotMatch(source, /InferenceSession|onnxruntime|createSession|\.extract\(|inferOverlap\(|embedOutput\(/);
  const diff = spawnSync('git', ['diff', '--exit-code', 'develop', '--',
    'evidence/cascade/turn-taking-wrong-person.json', 'evidence/cascade/miss-forgiveness-caliber.json',
    'evidence/cascade/output-domain-precheck-matched-negatives.json'], { cwd: ROOT, encoding: 'utf8' }); assert.equal(diff.status, 0);
});
