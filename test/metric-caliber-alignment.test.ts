import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { tmpdir, userInfo } from 'node:os';
import { spawnSync } from 'node:child_process';
// @ts-ignore Offline JS validates cached aggregates without acoustic scoring.
import { ROOT, PUBLIC, derive, reconcile, check, mutations, assertPublic, protectedHashes } from '../tools/experiments/cascade/metric-caliber-alignment.mjs';
const report = async () => JSON.parse(await readFile(resolve(ROOT, PUBLIC), 'utf8'));

test('a-denominators: both families have 13 records and identical integer support', async () => {
  const r = await report();
  for (const a of r.arms) assert.deepEqual(a.denominators, { records: 13, listeningSamples: 1939200, targetSamples: 587840, exclusiveNonTargetSamples: 258240 });
  const source = structuredClone(r.pilotFacts); source[0].support.targetSeconds += .02;
  await assert.rejects(reconcile(source), /denominator/);
  await assert.rejects(reconcile(r.pilotFacts.slice(1)), /coverage/);
  await assert.rejects(reconcile([...r.pilotFacts, r.pilotFacts[0]]), /coverage/);
});
test('b-implied-delivery: raw delivered equals target minus missed for every record and arm', async () => {
  const r = await report(); assert.equal(r.rows.length, 39);
  for (const row of r.rows) {
    assert.equal(row.priority.deliveredSamples, row.priority.targetSamples - row.priority.missedSamples);
    assert.equal(row.deliveryDeltaSamples, row.priority.deliveredSamples - row.pilot.targetKeptSamples);
    assert.equal(row.priority.missedTargetSeconds, row.priority.countedMissSamples / 16000);
    assert.equal(row.priority.forgivenSamples, row.priority.missedSamples - row.priority.countedMissSamples);
  }
  assert.deepEqual(r.arms.map((a: any) => a.deliveryDeltaSamples), [143360, 132800, 0]);
});
test('c-attribution: every disagreement is explained or explicitly unattributed, never guessed', async () => {
  const r = await report(); const differing = r.rows.filter((x: any) => x.deliveryDeltaSamples !== 0);
  assert.ok(differing.length > 0);
  for (const row of differing) {
    assert.equal(row.attribution.category, 'unattributed');
    assert.equal(row.sampleSetComparison.status, 'not_computable');
    assert.ok(row.sampleSetComparison.missingArtifacts.includes('priority.deliveredSampleIntervals'));
    assert.ok(row.sampleSetComparison.missingArtifacts.includes('pilot.keptIntervals'));
    assert.equal(row.sampleSetComparison.symmetricDifferenceSamples, null);
    assert.equal(row.forgivenessAttribution.category, 'segment-forgiveness');
  }
  assert.ok(r.rules.priority.delivery.includes('outputRms / medianGain'));
  assert.ok(r.rules.pilot.delivery.includes('raw whole-frame'));
});
test('d-agreement: B0/B1 differences confirmed; B2 counts agree without claiming set equality', async () => {
  const r = await report();
  assert.deepEqual(r.findings, { B0: 'disagreement-confirmed', B1: 'disagreement-confirmed', B2: '一致-counts-only' });
  for (const row of r.rows.filter((x: any) => x.arm === 'B2')) {
    assert.equal(row.deliveryDeltaSamples, 0); assert.equal(row.attribution.category, '一致');
    assert.equal(row.sampleSetComparison.status, 'not_computable');
  }
  const cancelling = structuredClone(r.pilotFacts), b2 = cancelling.filter((x: any) => x.arm === 'B2' && x.support.targetKeptSeconds > 0);
  b2[0].support.targetKeptSeconds += .02; b2[1].support.targetKeptSeconds -= .02;
  const counterexample = await reconcile(cancelling);
  assert.equal(counterexample.arms[2].deliveryDeltaSamples, 0);
  assert.equal(counterexample.findings.B2, 'disagreement-confirmed', 'offsetting per-record differences cannot manufacture agreement');
});
test('e-leak-normalizations: separate gain-normalized envelope and raw active seconds', async () => {
  const r = await report();
  assert.deepEqual(r.arms.map((a: any) => a.priority.leakSeconds), [9, 6.3, 7]);
  assert.deepEqual(r.arms.map((a: any) => a.pilot.falseKeepSamples / 16000), [3.4, 2.26, 5.24]);
  for (const row of r.rows) {
    assert.equal(row.leakDeltaSamples, row.priority.leakSamples - row.pilot.falseKeepSamples);
    assert.match(row.priority.leakNormalization, /median.*envelope/);
    assert.match(row.pilot.leakNormalization, /raw.*gaps excluded/);
    assert.equal(row.leakAttribution.gainAndOwnershipDeltaSamples + row.leakAttribution.envelopeGapSamples, row.leakDeltaSamples);
  }
  assert.equal(r.authority.soleAuthority, 'priority'); assert.equal(r.authority.pilotRole, 'diagnostic-only-no-arm-adjudication');
  assert.ok(r.affectedStatements.some((s: any) => s.id === 'miss-first-pilotLeakage' && s.reversal === false));
  assert.ok(r.affectedStatements.some((s: any) => s.reversal === true));
});
test('f-missing-family-value: not_computable names missing field and never substitutes another family', async () => {
  const r = await report(), missing = structuredClone(r.pilotFacts); delete missing[0].support.targetKeptSeconds;
  const result = await reconcile(missing), row = result.rows[0];
  assert.equal(row.pilot.status, 'not_computable'); assert.equal(row.pilot.targetKeptSamples, null);
  assert.equal(row.deliveryDeltaSamples, null); assert.equal(row.attribution.category, 'unattributed');
  assert.ok(row.pilot.missingArtifacts.some((s: string) => s.endsWith('targetKeptSeconds')));
  const prior = JSON.parse(await readFile(resolve(ROOT, 'evidence/cascade/turn-taking-wrong-person.json'), 'utf8'));
  delete prior.priority.records[0].missedSamples;
  const absentPriority = (await reconcile(r.pilotFacts, prior)).rows[0];
  assert.equal(absentPriority.priority.status, 'not_computable'); assert.equal(absentPriority.priority.deliveredSamples, null);
  assert.equal(absentPriority.deliveryDeltaSamples, null); assert.equal(absentPriority.pilot.targetKeptSamples, r.rows[0].pilot.targetKeptSamples);
  prior.priority.records[0].missedSamples = r.rows[0].priority.missedSamples; delete prior.priority.records[0].leakSamples;
  const missingLeak = (await reconcile(r.pilotFacts, prior)).rows[0];
  assert.equal(missingLeak.priority.status, 'not_computable'); assert.equal(missingLeak.priority.leakSeconds, null);
  assert.equal(missingLeak.priority.deliveredSamples, r.rows[0].priority.deliveredSamples, 'unrelated missing leakage cannot suppress available delivery');
  const bad = await derive({ privateCache: resolve(ROOT, '.quay/alignment-absent-cache.json') });
  assert.equal(bad.status, 'not_computable'); assert.deepEqual(bad.missingArtifacts, ['heldout-outputs.json']);
});
test('checker-four-tampers: identity, separate leakage, coverage and unattributed claims are load-bearing', async () => {
  assert.equal((await check()).ok, true);
  const result = await mutations(); assert.equal(result.cases.length, 4);
  assert.ok(result.cases.every((x: any) => x.exit === 1));
  const dir = await mkdtemp(join(tmpdir(), 'metric-alignment-'));
  try {
    const invalid = join(dir, 'invalid.json'); await writeFile(invalid, '{invalid');
    const p = spawnSync(process.execPath, [resolve(ROOT, 'tools/experiments/cascade/check-metric-caliber-alignment.mjs'), '--report', invalid], { encoding: 'utf8' });
    assert.equal(p.status, 1); assert.match(p.stderr, /CAUSE=metric-alignment-/); assert.doesNotMatch(p.stderr, /\/home\/|\/data\//);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('cache-injection: isolated HOME and explicit mutation cache retain all four semantic refusals', async () => {
  const home = await mkdtemp(resolve(ROOT, '.quay/metric-alignment-home-'));
  const checker = resolve(ROOT, 'tools/experiments/cascade/check-metric-caliber-alignment.mjs');
  const cache = join(userInfo().homedir, '.local', 'share', 'wesep-cascade-private', 'wesep-baseline-20261231-v4', 'heldout-outputs.json');
  try {
    const options = { cwd: ROOT, encoding: 'utf8' as const, timeout: 120000, env: { ...process.env, HOME: home } };
    const standard = spawnSync(process.execPath, [checker], options);
    assert.equal(standard.status, 0, standard.stderr);
    const explicit = spawnSync(process.execPath, [checker, '--mutate', '--private-cache', cache], options);
    assert.equal(explicit.status, 0, explicit.stderr);
    const result = JSON.parse(explicit.stdout); assert.equal(result.cases.length, 4);
    assert.ok(result.cases.every((c: any) => c.exit === 1 && c.rejectedBy === 'CAUSE=metric-alignment-rederivation'));
  } finally { await rm(home, { recursive: true, force: true }); }
});
test('scope-and-privacy: no inference, private payload or predecessor report changes', async () => {
  const r = await report(); assertPublic(r); assert.equal(r.newInferenceCalls, 0);
  for (const v of [{ audio: [] }, { samples: [] }, { embedding: [] }, { frameScores: [] }, '/home/private/secret']) assert.throws(() => assertPublic(v));
  await protectedHashes();
  const source = await readFile(resolve(ROOT, 'tools/experiments/cascade/metric-caliber-alignment.mjs'), 'utf8');
  assert.doesNotMatch(source, /InferenceSession|onnxruntime|measurePriority\(|evaluatePilotMetrics\(|readWav\(|\.extract\(/);
  const diff = spawnSync('git', ['diff', '--exit-code', 'develop', '--', 'evidence/cascade/miss-forgiveness-caliber.json', 'evidence/cascade/turn-taking-wrong-person.json', 'evidence/cascade/miss-first-operating-point.json'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(diff.status, 0);
});
