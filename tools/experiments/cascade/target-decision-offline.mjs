// Read-only cached-embedding experiment. No inference adapter or media reader is reachable.
import { isDeepStrictEqual } from 'node:util';
import { clusterWindows, cosine, gateWindows, digest } from '../continuous/activity-policy.mjs';
import { LABEL_CONVENTIONS } from '../continuous/pilot-contract.mjs';
export { digest };
export const ARMS = Object.freeze(['baseline', 'perWindow', 'selfEnroll']);
export const POLICY = Object.freeze({ windowSeconds: 1.5, threshold: .3, hysteresis: .05, hangoverSeconds: .2 });
export const SNR_IDS = Object.freeze([-5, 0, 5, 10].map(n => `overlap-snr-${n}`));
export const IDS = Object.freeze({ calibration: ['p0-target-montage', 'p1-nontarget-montage', ...SNR_IDS], heldout: ['source-window-source-2', ...SNR_IDS] });
export const CONVENTIONS = Object.freeze({
  policy: POLICY, clusterThreshold: .65, medianBins: 3,
  median: 'centered 3-bin median within contiguous scored VAD runs; replicate run endpoints; unknown stays unknown',
  selfEnrollment: 'one greedy-cluster pass; highest external-primary cosine centroid; first cluster wins ties; no label selection; no minimum match',
  labels: 'fixed-selection-ownership + frozen tool-energy activity; assumption-based, not human frame truth; never model outputs',
  auc: 'sample-weighted Mann-Whitney target vs exclusive non-target on scored 100ms bins; overlap belongs to target only; ties half; missing class => null',
  aggregation: 'sample-micro recall/false-reject; pooled weighted AUC (cross-record, not mean of record AUCs); split aggregates also reported',
  decision: 'descriptive screen only: positive overlap recall delta in BOTH splits, solo false reject increase <=.02 in EACH split and overall; no significance claim or automatic P0-2 admission',
  scope: '11 core records: 6 calibration + 5 heldout, including 8 split-qualified overlap-snr records; other 9 cache records excluded before scoring',
});
export const fail = cause => { throw new Error(`CAUSE=target-decision-offline-${cause}`); };
const same = (a, b, cause) => { if (!isDeepStrictEqual(a, b)) fail(cause); };
const integer = n => Number.isSafeInteger(n) && n >= 0;
function exact(value, keys, cause) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(cause);
  same(Object.keys(value).sort(), [...keys].sort(), cause);
}
function mask(ranges, frames, cause) {
  if (!integer(frames) || frames === 0 || !Array.isArray(ranges)) fail(cause);
  const out = new Uint8Array(frames); let previous = 0;
  for (const pair of ranges) {
    if (!Array.isArray(pair) || pair.length !== 2) fail(cause);
    const [a, b] = pair;
    if (![a, b].every(Number.isFinite) || a < previous - 1e-8 || a < 0 || b <= a || b > frames / 16000 + 1e-8) fail(cause);
    out.fill(1, Math.round(a * 16000), Math.min(frames, Math.round(b * 16000))); previous = b;
  }
  return out;
}
export function validateLabel(label, id, frames) {
  exact(label, ['recordId', 'target', 'nonTarget', 'unknown', 'identityProvenance', 'reliableFrameTruth', 'assumptionBased',
    'activityProvenance', 'naturalEnvironmentVerified', 'naturalOverlapVerified', 'sceneProvenance'], `label:${id}`);
  if (label.recordId !== id || label.identityProvenance !== 'fixed-selection-ownership' || label.reliableFrameTruth !== false || label.assumptionBased !== true) fail(`label:${id}`);
  same(label.activityProvenance, LABEL_CONVENTIONS, `label:${id}`);
  return Object.fromEntries(['target', 'nonTarget', 'unknown'].map(k => [k, mask(label[k], frames, `label:${id}`)]));
}
export function medianScores(scores) {
  // Null splits runs: missing evidence is never filled from a neighboring score.
  return scores.map((score, i) => {
    if (score === null) return null;
    const a = scores[i - 1] ?? score, b = scores[i + 1] ?? score;
    return [a, score, b].sort((x, y) => x - y)[1];
  });
}
export function selectSelfEnrollment(windows, reference) {
  const { clusters } = clusterWindows(windows, [reference]);
  let best = -1;
  for (let i = 0; i < clusters.length; i++) if (clusters[i].targetScore !== null && (best < 0 || clusters[i].targetScore > clusters[best].targetScore)) best = i;
  return { clusterIndex: best < 0 ? null : best, embedding: best < 0 ? null : clusters[best].mean };
}
export function scoreWindows(windows, reference, arm) {
  if (arm === 'baseline') return clusterWindows(windows, [reference]).windows;
  if (!['perWindow', 'selfEnroll'].includes(arm)) fail('arm');
  const ref = arm === 'selfEnroll' ? selectSelfEnrollment(windows, reference).embedding : reference;
  const raw = windows.map(w => w.vad && ref ? cosine(w.embedding, ref) : null);
  // selfEnroll isolates the reference change: both alternatives use the same median.
  const smoothed = medianScores(raw);
  return windows.map((w, i) => ({ ...w, score: smoothed[i] }));
}
function validateWindows(windows, reference, frames, id) {
  try { if (cosine(reference, reference) === null) fail('zero-reference'); } catch { fail(`embedding:${id}`); }
  if (!Array.isArray(windows) || !windows.length) fail(`embedding:${id}`);
  let end = 0;
  for (const w of windows) {
    if (w.windowSeconds !== POLICY.windowSeconds || typeof w.vad !== 'boolean' || ![w.start, w.end].every(Number.isFinite) ||
        Math.round(w.start * 16000) !== end || w.end <= w.start || w.end > frames / 16000 + 1e-8) fail(`timeline:${id}`);
    end = Math.round(w.end * 16000);
    if (w.vad) {
      try { if (cosine(w.embedding, reference) === null) fail('zero-embedding'); } catch { fail(`embedding:${id}`); }
    } else if (w.embedding !== null && w.embedding !== undefined) fail(`embedding:${id}`);
  }
  if (end !== frames) fail(`timeline:${id}`);
}
function parity(output, expected, frames, id) {
  if (!expected) return { source: 'reference-implementation-only-no-historical-decisions', comparedSamples: 0, mismatchSamples: null };
  const kept = mask(output.kept, frames, 'parity'), unknown = mask(output.unknown, frames, 'parity');
  const ek = mask(expected.kept, frames, 'parity'), eu = mask(expected.unknown, frames, 'parity');
  let mismatches = 0;
  for (let i = 0; i < frames; i++) if (kept[i] !== ek[i] || unknown[i] !== eu[i]) mismatches++;
  if (mismatches) fail(`baseline-parity:${id}`);
  return { source: 'historical-heldout-scores', comparedSamples: frames, mismatchSamples: 0 };
}
export function weightedAuc(points) {
  const sorted = [...points].sort((a, b) => a.score - b.score);
  let positive = 0, negative = 0, wins = 0;
  for (let i = 0; i < sorted.length;) {
    let p = 0, n = 0, j = i;
    while (j < sorted.length && sorted[j].score === sorted[i].score) { p += sorted[j].positive; n += sorted[j].negative; j++; }
    wins += p * (negative + n / 2); positive += p; negative += n; i = j;
  }
  return { value: positive && negative ? wins / (positive * negative) : null, positiveSamples: positive, negativeSamples: negative };
}
const ratio = (n, d) => d ? n / d : null;
const metrics = (counts, auc) => ({ counts,
  overlapTargetRecall: ratio(counts.overlapKept, counts.overlapTarget),
  overlapFalseReject: ratio(counts.overlapTarget - counts.overlapKept, counts.overlapTarget),
  soloTargetFalseReject: ratio(counts.soloTarget - counts.soloKept, counts.soloTarget),
  nonTargetFalseAccept: ratio(counts.nonTargetKept, counts.nonTarget), auc: auc.value,
  aucSupport: { positiveSamples: auc.positiveSamples, negativeSamples: auc.negativeSamples },
  aucUnavailableReason: auc.value === null ? 'no-scored-target-or-exclusive-interferer-support' : null });
function measure(scored, output, labels, frames) {
  const kept = mask(output.kept, frames, 'output'), unknown = mask(output.unknown, frames, 'output');
  const counts = { overlapTarget: 0, overlapKept: 0, soloTarget: 0, soloKept: 0, nonTarget: 0, nonTargetKept: 0, unknown: 0, kept: 0 };
  for (let i = 0; i < frames; i++) {
    counts.kept += kept[i]; counts.unknown += unknown[i];
    if (labels.unknown[i]) continue;
    if (labels.target[i]) {
      const prefix = labels.nonTarget[i] ? 'overlap' : 'solo';
      counts[prefix === 'overlap' ? 'overlapTarget' : 'soloTarget']++; counts[`${prefix}Kept`] += kept[i] && !unknown[i] ? 1 : 0;
    } else if (labels.nonTarget[i]) { counts.nonTarget++; counts.nonTargetKept += kept[i] && !unknown[i] ? 1 : 0; }
  }
  const points = scored.filter(w => w.score !== null).map(w => {
    let positive = 0, negative = 0;
    for (let i = Math.round(w.start * 16000); i < Math.min(frames, Math.round(w.end * 16000)); i++) {
      if (labels.unknown[i]) continue;
      if (labels.target[i]) positive++; else if (labels.nonTarget[i]) negative++;
    }
    return { score: w.score, positive, negative };
  });
  return { value: metrics(counts, weightedAuc(points)), points, kept, unknown };
}
export function evaluateRecord({ id, frames, windows, reference, label, expected, referenceExpected }) {
  validateWindows(windows, reference, frames, id);
  const labels = validateLabel(label, id, frames), arms = {}, internal = {};
  const legacy = typeof referenceExpected === 'function' ? referenceExpected() : referenceExpected;
  let baselineParity;
  for (const arm of ARMS) {
    const scored = scoreWindows(windows, reference, arm), output = gateWindows(scored, POLICY, frames / 16000);
    if (arm === 'baseline') {
      baselineParity = parity(output, expected, frames, id);
      if (expected?.clustering) {
        const { windows: _scored, ...clustering } = clusterWindows(windows, [reference]);
        same(clustering, expected.clustering, `baseline-clustering:${id}`);
      }
      if (legacy) parity(output, legacy, frames, `reference:${id}`);
    }
    internal[arm] = measure(scored, output, labels, frames); arms[arm] = internal[arm].value;
  }
  const differences = Object.fromEntries(ARMS.slice(1).map(arm => {
    let keepChangedSamples = 0, unknownChangedSamples = 0;
    for (let i = 0; i < frames; i++) { keepChangedSamples += internal[arm].kept[i] !== internal.baseline.kept[i] ? 1 : 0; unknownChangedSamples += internal[arm].unknown[i] !== internal.baseline.unknown[i] ? 1 : 0; }
    return [arm, { keepChangedSamples, unknownChangedSamples }];
  }));
  return { id, frames, arms, differences, baselineParity, points: Object.fromEntries(ARMS.map(a => [a, internal[a].points])) };
}
export function aggregate(rows) {
  return Object.fromEntries(ARMS.map(arm => {
    const counts = Object.fromEntries(Object.keys(rows[0].arms[arm].counts).map(k => [k, rows.reduce((n, r) => n + r.arms[arm].counts[k], 0)]));
    return [arm, metrics(counts, weightedAuc(rows.flatMap(r => r.points[arm])))];
  }));
}
export function decision(overall, bySplit, historicalComplete) {
  const alternatives = Object.fromEntries(ARMS.slice(1).map(arm => {
    const readings = [...Object.values(bySplit), overall];
    const recallImproved = readings.every(r => r[arm].overlapTargetRecall !== null && r.baseline.overlapTargetRecall !== null && r[arm].overlapTargetRecall > r.baseline.overlapTargetRecall);
    const soloSafe = readings.every(r => r[arm].soloTargetFalseReject !== null && r.baseline.soloTargetFalseReject !== null && r[arm].soloTargetFalseReject <= r.baseline.soloTargetFalseReject + .02);
    return [arm, { recallImproved, soloSafe, screen: recallImproved && soloSafe ? 'improved-descriptively' : 'no_go' }];
  }));
  return { alternatives, status: 'no_go', enterP02: false, historicalBaselineComplete: historicalComplete,
    significance: 'not-established-small-dependent-pilot-no-population-inference',
    reason: 'no statistically established non-degrading improvement',
    next: '不进入 P0-2；B2 的判决单元需要换成训练过的 personal VAD/TS-VAD，而不是改打分方式。若描述性筛选改善，先做独立有功效的确认实验再裁定；calibration 基线为 frozen-recompute，不是历史证据。' };
}
export function makeReport(rows, bindings) {
  const overall = aggregate(rows), bySplit = Object.fromEntries(['calibration', 'heldout'].map(split => [split, aggregate(rows.filter(r => r.split === split))]));
  const recorded = rows.filter(r => r.baselineParity.comparedSamples > 0);
  const report = { schema: 'target-decision-offline@1', newInferenceCalls: 0, conventions: CONVENTIONS, bindings,
    records: rows.map(({ points, ...r }) => r), overall, bySplit,
    baselineParity: { complete: recorded.length === rows.length, recordedRecords: recorded.length, missingHistoricalRecords: rows.length - recorded.length,
      comparedSamples: recorded.reduce((n, r) => n + r.baselineParity.comparedSamples, 0), mismatchSamples: 0 },
    decision: decision(overall, bySplit, recorded.length === rows.length) };
  report.reportSha256 = digest(report); assertReport(report); return report;
}
export function assertReport(report) {
  exact(report, ['schema', 'newInferenceCalls', 'conventions', 'bindings', 'records', 'overall', 'bySplit', 'baselineParity', 'decision', 'reportSha256'], 'report-shape');
  if (report.schema !== 'target-decision-offline@1' || report.newInferenceCalls !== 0) fail('report-shape');
  same(report.conventions, CONVENTIONS, 'conventions');
  exact(report.bindings, ['inputs', 'implementation', 'referenceImplementationSha256', 'preservedBefore', 'preservedAfter'], 'bindings');
  if (!/^[a-f0-9]{64}$/.test(report.bindings.referenceImplementationSha256)) fail('baseline-source');
  exact(report.bindings.inputs, ['calibrationInference', 'calibrationInvocation', 'calibrationManifest', 'heldoutInference', 'heldoutInvocation', 'heldoutManifest', 'historicalHeldoutScores', 'historicalPolicyLock'], 'bindings');
  same(Object.keys(report.bindings.implementation).sort(), ['check', 'run', ''].map(prefix => `tools/experiments/cascade/${prefix ? prefix + '-' : ''}target-decision-offline.mjs`).sort(), 'bindings');
  for (const hash of [...Object.values(report.bindings.inputs), ...Object.values(report.bindings.implementation)]) if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) fail('bindings');
  exact(report.bindings.preservedBefore, ['files', 'sha256'], 'bindings');
  if (!integer(report.bindings.preservedBefore.files) || report.bindings.preservedBefore.files < 1 || !/^[a-f0-9]{64}$/.test(report.bindings.preservedBefore.sha256)) fail('bindings');
  same(report.bindings.preservedBefore, report.bindings.preservedAfter, 'preserved-byte-drift');
  exact(report.bySplit, ['calibration', 'heldout'], 'aggregate');
  const { reportSha256, ...body } = report; same(reportSha256, digest(body), 'report-digest');
  same(report.records.map(r => `${r.split}:${r.id}`), Object.entries(IDS).flatMap(([s, ids]) => ids.map(id => `${s}:${id}`)), 'report-scope');
  for (const r of report.records) {
    exact(r, ['split', 'id', 'frames', 'arms', 'differences', 'baselineParity', 'baselineSource', 'referenceParity'], 'report-record');
    const historical = r.split === 'heldout';
    exact(r.baselineSource, ['mode', 'isHistoricalEvidence', 'implementationSha256', 'invocationSha256', 'artifactSha256', 'policyLockSha256', 'clusteringSha256'], 'baseline-source');
    same(r.baselineSource, { mode: historical ? 'historical' : 'frozen-recompute', isHistoricalEvidence: historical,
      implementationSha256: report.bindings.referenceImplementationSha256, invocationSha256: report.bindings.inputs[`${r.split}Invocation`],
      artifactSha256: historical ? report.bindings.inputs.historicalHeldoutScores : null,
      policyLockSha256: historical ? report.bindings.inputs.historicalPolicyLock : null,
      clusteringSha256: historical ? r.baselineSource.clusteringSha256 : null }, 'baseline-source');
    if (historical && !/^[a-f0-9]{64}$/.test(r.baselineSource.clusteringSha256)) fail('baseline-source');
    if (!integer(r.frames) || !r.frames) fail('report-record');
    same(r.referenceParity, { comparedSamples: r.frames, mismatchSamples: 0 }, 'reference-evidence');
    exact(r.differences, ARMS.slice(1), 'differences');
    for (const d of Object.values(r.differences)) {
      exact(d, ['keepChangedSamples', 'unknownChangedSamples'], 'differences');
      if (!Object.values(d).every(n => integer(n) && n <= r.frames)) fail('differences');
    }
    for (const m of Object.values(r.arms)) if (Object.values(m.counts).some(n => n > r.frames)) fail('metric-count');
  }
  for (const r of [...report.records, { arms: report.overall }, ...Object.values(report.bySplit).map(arms => ({ arms }))]) {
    same(Object.keys(r.arms), ARMS, 'metric-arms');
    for (const a of ARMS) {
      const m = r.arms[a], c = m.counts;
      exact(c, ['overlapTarget', 'overlapKept', 'soloTarget', 'soloKept', 'nonTarget', 'nonTargetKept', 'unknown', 'kept'], 'metric-count');
      if (!Object.values(c).every(integer) || c.overlapKept > c.overlapTarget || c.soloKept > c.soloTarget || c.nonTargetKept > c.nonTarget) fail('metric-count');
      exact(m.aucSupport, ['positiveSamples', 'negativeSamples'], 'metric-auc');
      if (!Object.values(m.aucSupport).every(integer) || (m.auc === null) !== !(m.aucSupport.positiveSamples && m.aucSupport.negativeSamples)) fail('metric-auc');
      const expected = metrics(c, { value: m.auc, ...m.aucSupport }); same(m, expected, 'metric-derived');
      if (m.auc !== null && (!Number.isFinite(m.auc) || m.auc < 0 || m.auc > 1)) fail('metric-auc');
    }
  }
  for (const [split, ids] of Object.entries({ overall: report.records, ...Object.fromEntries(['calibration', 'heldout'].map(s => [s, report.records.filter(r => r.split === s)])) })) {
    const agg = split === 'overall' ? report.overall : report.bySplit[split];
    for (const a of ARMS) for (const k of Object.keys(agg[a].counts)) same(agg[a].counts[k], ids.reduce((n, r) => n + r.arms[a].counts[k], 0), 'aggregate-count');
  }
  const recorded = report.records.filter(r => r.baselineParity.comparedSamples > 0);
  for (const r of report.records) same(r.baselineParity, r.split === 'heldout'
    ? { source: 'historical-heldout-scores', comparedSamples: r.frames, mismatchSamples: 0 }
    : { source: 'reference-implementation-only-no-historical-decisions', comparedSamples: 0, mismatchSamples: null }, 'baseline-evidence');
  same(report.baselineParity, { complete: false, recordedRecords: recorded.length, missingHistoricalRecords: report.records.length - recorded.length,
    comparedSamples: recorded.reduce((n, r) => n + r.frames, 0), mismatchSamples: 0 }, 'baseline-evidence');
  same(report.decision, decision(report.overall, report.bySplit, false), 'decision');
}
