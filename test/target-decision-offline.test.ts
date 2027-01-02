import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
// @ts-ignore Experimental offline JavaScript module.
import { POLICY, medianScores, scoreWindows, selectSelfEnrollment, evaluateRecord, validateLabel, weightedAuc, assertReport, digest } from '../tools/experiments/cascade/target-decision-offline.mjs';
// @ts-ignore Existing frozen experiment policy.
import { clusterWindows, gateWindows } from '../tools/experiments/continuous/activity-policy.mjs';
// @ts-ignore Frozen label conventions, not model output.
import { LABEL_CONVENTIONS } from '../tools/experiments/continuous/pilot-contract.mjs';
const windows = (vectors: number[][]) => vectors.map((embedding, i) => ({ start: i / 10, end: (i + 1) / 10, windowSeconds: 1.5, vad: true, embedding }));
const label = () => ({ recordId: 'fixture', target: [[0, .2]], nonTarget: [[.1, .4]], unknown: [],
  identityProvenance: 'fixed-selection-ownership', reliableFrameTruth: false, assumptionBased: true,
  naturalEnvironmentVerified: false, naturalOverlapVerified: false, sceneProvenance: 'constructed-placement', activityProvenance: LABEL_CONVENTIONS });

test('per-window cosine + temporal median are reproducible', () => {
  const w = windows([[1, 0], [0, 1], [1, 0], [0, 1], [0, 1]]);
  assert.deepEqual(scoreWindows(w, [1, 0], 'perWindow').map((v: any) => v.score), [1, 1, 0, 0, 0]);
  assert.deepEqual(scoreWindows(w, [1, 0], 'perWindow'), scoreWindows(w, [1, 0], 'perWindow'));
  const r = evaluateRecord({ id: 'fixture', frames: 8000, windows: w, reference: [1, 0], label: label() });
  assert.equal(r.arms.perWindow.overlapTargetRecall, 1);
  assert.equal(r.arms.perWindow.soloTargetFalseReject, 0);
  assert.equal(r.arms.perWindow.auc, 1);
  assert.deepEqual(weightedAuc([{ score: 1, positive: 1, negative: 1 }, { score: 2, positive: 1, negative: 0 }]),
    { value: .75, positiveSamples: 2, negativeSamples: 1 });
  assert.deepEqual(weightedAuc([{ score: 1, positive: 1, negative: 0 }]),
    { value: null, positiveSamples: 1, negativeSamples: 0 });
});

test('self-enrollment selects target cluster over interferer cluster', () => {
  const w = windows([[1, .1], [.98, .1], [0, 1], [0, .99]]);
  const selected = selectSelfEnrollment(w, [1, 0]);
  assert.equal(selected.clusterIndex, 0);
  assert.deepEqual(selected.embedding, [.99, .1]);
  assert.equal(selectSelfEnrollment(w, [0, 1]).clusterIndex, 1);
  assert.equal(selectSelfEnrollment([{ ...w[0], vad: false, embedding: null }], [1, 0]).embedding, null);
});

test('baseline reproduction compares keep and unknown sample-by-sample', () => {
  const w = windows([[1, 0], [.8, .2], [0, 1], [0, 1]]);
  const expected = gateWindows(clusterWindows(w, [[1, 0]]).windows, POLICY, .4);
  const args = { id: 'fixture', frames: 6400, windows: w, reference: [1, 0], label: label(), expected };
  const row = evaluateRecord(args);
  assert.equal(row.baselineParity.mismatchSamples, 0);
  assert.equal(row.baselineParity.comparedSamples, 6400);
  assert.throws(() => evaluateRecord({ ...args, expected: { kept: [], unknown: [] } }), /baseline-parity:fixture/);
  assert.throws(() => evaluateRecord({ ...args, expected: { ...expected, unknown: [[0, .1]] } }), /baseline-parity:fixture/);
  const { windows: _scored, ...clustering } = clusterWindows(w, [[1, 0]]);
  assert.doesNotThrow(() => evaluateRecord({ ...args, expected: { ...expected, clustering } }));
  const changedClustering = structuredClone(clustering);
  changedClustering.assignments[0] = 999;
  assert.throws(() => evaluateRecord({ ...args, expected: { ...expected, clustering: changedClustering } }), /baseline-clustering:fixture/);
});

test('missing active-window embedding fails closed and names record', () => {
  const w = windows([[1, 0], [0, 1], [1, 0], [0, 1]]);
  for (const embedding of [null, undefined, [], [0, 0], [NaN, 0], [1]]) {
    assert.throws(() => evaluateRecord({ id: 'missing-embedding', frames: 6400,
      windows: [{ ...w[0], embedding }, ...w.slice(1)], reference: [1, 0], label: { ...label(), recordId: 'missing-embedding' } }), /embedding:missing-embedding/);
  }
});

test('median suppresses isolated spike but preserves sustained low scores', () => {
  assert.deepEqual(medianScores([.1, .1, .9, .1, .1]), [.1, .1, .1, .1, .1]);
  assert.deepEqual(medianScores([.9, .9, .1, .1, .1, .9, .9]), [.9, .9, .1, .1, .1, .9, .9]);
  assert.deepEqual(medianScores([.9, null, .1]), [.9, null, .1]);
});

test('labels reject every model-output channel (negative control)', () => {
  assert.doesNotThrow(() => validateLabel(label(), 'fixture', 6400));
  for (const key of ['embedding', 'score', 'vad', 'clustering', 'predictions', 'kept']) {
    assert.throws(() => validateLabel({ ...label(), [key]: [] }, 'fixture', 6400), /label/);
  }
  assert.throws(() => validateLabel({ ...label(), identityProvenance: 'model-output' }, 'fixture', 6400), /label/);
  assert.throws(() => validateLabel({ ...label(), activityProvenance: { ...LABEL_CONVENTIONS, score: 1 } }, 'fixture', 6400), /label/);
  assert.throws(() => validateLabel({ ...label(), target: [[0, 1]] }, 'fixture', 6400), /label/);
});

test('scope-and-privacy', async () => {
  const root = resolve(import.meta.dirname, '..');
  for (const name of ['target-decision-offline.mjs', 'run-target-decision-offline.mjs', 'check-target-decision-offline.mjs']) {
    const text = await readFile(resolve(root, 'tools/experiments/cascade', name), 'utf8');
    assert.doesNotMatch(text, /from ['"](?:node:child_process|onnxruntime[^'"]*)|WeSepExtractor|InferenceSession|inferStage\(/);
    assert.doesNotMatch(text, /\/(?:data\/)?home\/[^\s'"`]+/);
  }
  const text = await readFile(resolve(root, 'evidence/cascade/target-decision-offline.json'), 'utf8');
  const report = JSON.parse(text);
  assertReport(report);
  for (const row of report.records) {
    assert.equal(row.baselineSource.mode, row.split === 'heldout' ? 'historical' : 'frozen-recompute');
    assert.equal(row.baselineSource.isHistoricalEvidence, row.split === 'heldout');
    assert.equal(row.baselineSource.invocationSha256, report.bindings.inputs[`${row.split}Invocation`]);
    assert.equal(row.baselineSource.implementationSha256, report.bindings.referenceImplementationSha256);
    assert.match(row.baselineSource.implementationSha256, /^[a-f0-9]{64}$/);
    if (row.split === 'heldout') {
      assert.equal(row.baselineSource.artifactSha256, report.bindings.inputs.historicalHeldoutScores);
      assert.equal(row.baselineSource.policyLockSha256, report.bindings.inputs.historicalPolicyLock);
      assert.match(row.baselineSource.clusteringSha256, /^[a-f0-9]{64}$/);
    } else {
      assert.equal(row.baselineSource.artifactSha256, null);
      assert.equal(row.baselineSource.policyLockSha256, null);
      assert.equal(row.baselineSource.clusteringSha256, null);
      assert.equal(row.referenceParity.comparedSamples, row.frames);
    }
  }
  for (const field of ['mode', 'isHistoricalEvidence', 'invocationSha256', 'implementationSha256', 'artifactSha256', 'policyLockSha256', 'clusteringSha256']) {
    const changed = structuredClone(report);
    changed.records[0].baselineSource[field] = 'forged';
    changed.reportSha256 = digest(Object.fromEntries(Object.entries(changed).filter(([k]) => k !== 'reportSha256')));
    assert.throws(() => assertReport(changed), /baseline-source/);
  }
  assert.doesNotMatch(text, /"(?:embedding|windows|scores|logits)"\s*:/);
  assert.doesNotMatch(text, /"(?:target|nonTarget)"\s*:\s*\[/);
  assert.doesNotMatch(text, /\/(?:data\/)?home\/|\.wav|\.flac|\.mp3/);
  assert.equal(report.newInferenceCalls, 0);
  const forged = structuredClone(report);
  forged.records[0].arms.baseline.overlapTargetRecall = 1;
  forged.reportSha256 = digest(Object.fromEntries(Object.entries(forged).filter(([k]) => k !== 'reportSha256')));
  assert.throws(() => assertReport(forged), /metric|aggregate/);
  assert.deepEqual((await readdir(resolve(root, 'evidence/cascade'))).filter(n => n.startsWith('target-decision-offline')), ['target-decision-offline.json']);
});
