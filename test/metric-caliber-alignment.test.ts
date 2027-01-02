import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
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
test('scope-and-privacy: no inference, private payload or predecessor report changes', async () => {
  const r = await report(); assertPublic(r); assert.equal(r.newInferenceCalls, 0);
  for (const v of [{ audio: [] }, { samples: [] }, { embedding: [] }, { frameScores: [] }, '/home/private/secret']) assert.throws(() => assertPublic(v));
  await protectedHashes();
  const source = await readFile(resolve(ROOT, 'tools/experiments/cascade/metric-caliber-alignment.mjs'), 'utf8');
  assert.doesNotMatch(source, /InferenceSession|onnxruntime|measurePriority\(|evaluatePilotMetrics\(|readWav\(|\.extract\(/);
  const diff = spawnSync('git', ['diff', '--exit-code', 'develop', '--', 'evidence/cascade/miss-forgiveness-caliber.json', 'evidence/cascade/turn-taking-wrong-person.json', 'evidence/cascade/miss-first-operating-point.json'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(diff.status, 0);
});
