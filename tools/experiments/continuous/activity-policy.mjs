// Offline experimental policy and aggregate scoring. No production admission or I/O.
import { mergeIntervals } from './metrics.mjs';
import { evaluatePilotMetrics, PILOT_METRIC_CONVENTIONS } from './pilot-metrics.mjs';
import { LABEL_CONVENTIONS } from './pilot-contract.mjs';
import { canonicalJson } from './check-policy-lock.mjs';
import { sha256, fail } from './validate-manifest.mjs';

export const digest = v => sha256(canonicalJson(v));
export const ARMS = Object.freeze(['vad-all', 'sv', 'diarization']);
export const CONVENTIONS = Object.freeze({
  version: 'activity-policy@1', metrics: PILOT_METRIC_CONVENTIONS, labels: LABEL_CONVENTIONS,
  hopSeconds: 0.1, windowsSeconds: [0.5, 1, 1.5], thresholds: [0.3, 0.5, 0.7],
  hysteresis: 0.05, hangoversSeconds: [0, 0.2], clusterThreshold: 0.65, cacheEntries: 128,
  reference: 'source-3-primary;source-4-prespecified-sensitivity-only',
  cuts: 'Each merged tool target interval contributes onset and offset; fully missed contributes its full duration to both. Zeros included.',
  latency: 'Offline window-end availability minus retained onset; not streaming latency. Return uses first target after an absence >= 10s.',
  selection: 'Calibration duration recall then smaller kept duration then grid order; calibration has no interferer or overlap, so rejection discrimination is uncalibrated.',
  clustering: 'Offline per-record greedy cosine centroid clustering, then enrollment match; overlap score is activity only, never clean extraction.',
});
const finite = n => typeof n === 'number' && Number.isFinite(n);
export class BoundedCache {
  constructor(limit = CONVENTIONS.cacheEntries) {
    if (!Number.isSafeInteger(limit) || limit < 1) fail('activity-cache');
    this.limit = limit; this.values = new Map(); this.hits = 0;
  }
  get(key, compute) {
    if (this.values.has(key)) { const v = this.values.get(key); this.values.delete(key); this.values.set(key, v); this.hits++; return v; }
    const v = compute(); this.values.set(key, v);
    if (this.values.size > this.limit) this.values.delete(this.values.keys().next().value);
    return v;
  }
}
export function cosine(a, b) {
  if (!Array.isArray(a) || !a.length || !Array.isArray(b) || a.length !== b.length || ![...a, ...b].every(finite)) fail('activity-embedding');
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; aa += a[i] ** 2; bb += b[i] ** 2; }
  return aa > 0 && bb > 0 ? Math.max(-1, Math.min(1, dot / Math.sqrt(aa * bb))) : null;
}
export function referenceScore(embedding, references) {
  if (!Array.isArray(references) || !references.length) fail('activity-reference');
  const scores = references.map(r => cosine(embedding, r)).filter(s => s !== null);
  return scores.length ? Math.max(...scores) : null;
}
export function clusterWindows(windows, references, threshold = CONVENTIONS.clusterThreshold) {
  const clusters = [], assignments = [];
  for (const w of windows) {
    if (!w.embedding || !w.vad) { assignments.push(null); continue; }
    let best = -1, score = -Infinity;
    for (let i = 0; i < clusters.length; i++) { const s = cosine(w.embedding, clusters[i].mean); if (s !== null && s > score) { best = i; score = s; } }
    if (best < 0 || score < threshold) { best = clusters.length; clusters.push({ mean: [...w.embedding], n: 1 }); }
    else { const c = clusters[best]; c.mean = c.mean.map((x, i) => (x * c.n + w.embedding[i]) / (c.n + 1)); c.n++; }
    assignments.push(best);
  }
  const targetScores = clusters.map(c => referenceScore(c.mean, references));
  return { assignments, clusters: clusters.map((c, i) => ({ ...c, targetScore: targetScores[i] })), threshold,
    windows: windows.map((w, i) => ({ ...w, score: assignments[i] === null ? null : targetScores[assignments[i]] })) };
}
export function diarize(windows, references, threshold = CONVENTIONS.clusterThreshold) {
  return clusterWindows(windows, references, threshold).windows;
}
export function gateWindows(windows, { threshold, hysteresis, hangoverSeconds }, durationSeconds) {
  if (![threshold, hysteresis, hangoverSeconds, durationSeconds].every(finite) || hysteresis < 0 || hangoverSeconds < 0 || durationSeconds <= 0) fail('activity-policy');
  let active = false, lastKeep = -Infinity, previous = -1;
  const kept = [], unknown = [];
  for (const w of windows) {
    if (![w.start, w.end].every(finite) || w.start < 0 || w.end <= w.start || w.end > durationSeconds + 1e-8 || w.start < previous || typeof w.vad !== 'boolean' || (w.score !== null && (!finite(w.score) || w.score < -1 || w.score > 1))) fail('activity-scores');
    previous = w.start;
    if (w.score === null && w.vad) unknown.push([w.start, w.end]);
    const accept = w.vad && w.score !== null && w.score >= threshold - (active ? hysteresis : 0);
    if (accept) lastKeep = w.end;
    active = accept || (active && w.start + 1e-9 < lastKeep + hangoverSeconds);
    if (active) kept.push([w.start, Math.min(w.end, durationSeconds, accept ? w.end : lastKeep + hangoverSeconds)]);
  }
  return { kept: mergeIntervals(kept), unknown: mergeIntervals(unknown) };
}
export const seconds = ranges => ranges.reduce((n, [a, b]) => n + b - a, 0);
export function intersection(a, b) {
  const result = [];
  for (const [s, e] of a) for (const [x, y] of b) if (Math.max(s, x) < Math.min(e, y)) result.push([Math.max(s, x), Math.min(e, y)]);
  return mergeIntervals(result);
}
export function exclusive(a, b) {
  let result = mergeIntervals(a);
  for (const [x, y] of mergeIntervals(b)) result = result.flatMap(([s, e]) => e <= x || s >= y ? [[s, e]] : [...(s < x ? [[s, x]] : []), ...(e > y ? [[y, e]] : [])]);
  return result;
}
export function scoreRecord(record, label, output, windowSeconds) {
  if (label.identityProvenance !== 'fixed-selection-ownership' || label.reliableFrameTruth !== false || label.assumptionBased !== true || digest(label.activityProvenance) !== digest(LABEL_CONVENTIONS)) fail('activity-label-independence');
  const kept = output.kept, duration = record.durationSamples / 16000;
  const target = mergeIntervals(label.target), cuts = target.map(([a, b]) => {
    const retained = intersection([[a, b]], kept);
    return retained.length ? [retained[0][0] - a, b - retained.at(-1)[1]] : [b - a, b - a];
  });
  const falseKeeps = intersection(exclusive(label.nonTarget, target), kept);
  // Use exactly the pilot event contract's endpoint addition, not subtraction:
  // .8 <= .6 + .2 is true, whereas .8 - .6 <= .2 can round false.
  const caseRanges = [];
  for (const [start, end] of falseKeeps) {
    const previous = caseRanges.at(-1);
    if (previous && start <= previous[1] + PILOT_METRIC_CONVENTIONS.mergeGapSeconds) previous[1] = end;
    else caseRanges.push([start, end]);
  }
  const wrongPersonEvents = caseRanges.map((range, i) => ({
    caseId: `${record.id}-wrong-person-${i + 1}`, severity: 'severe', falseKeepSeconds: seconds(intersection([range], falseKeeps)),
  }));
  const metrics = evaluatePilotMetrics({ targetIntervals: target, nonTargetIntervals: label.nonTarget,
    keptIntervals: kept, listeningSeconds: duration, onsetCutsSeconds: cuts.map(c => c[0]), offsetCutsSeconds: cuts.map(c => c[1]),
    p0TargetIntervals: record.scene === 'P0' ? target : [], p3TargetIntervals: record.scene === 'P3' ? target : [],
    unknownSeconds: seconds(mergeIntervals([...label.unknown, ...output.unknown])), wrongPersonEvents });
  const returns = target.filter(([a], i) => i > 0 && a - target[i - 1][1] >= 10).map(([a, b]) => {
    const retained = intersection([[a, b]], kept); return { missed: !retained.length, delaySeconds: retained.length ? retained[0][0] - a + windowSeconds : null };
  });
  return { metrics, onsetCuts: cuts.map(c => c[0]), offsetCuts: cuts.map(c => c[1]),
    rejectionRate: 1 - metrics.support.keptSeconds / duration, returnEvents: returns,
    offlineAvailabilityDelaySeconds: windowSeconds, siSdriDb: null,
    siSdriReason: target.length ? 'activity-gate-not-clean-extraction' : 'target-absent' };
}
export function applyPolicy(rows, frozen, policy, sensitivity = false) {
  const references = rows.references;
  if (references.primaryId !== 'source-3' || references.sensitivityId !== 'source-4') fail('activity-reference');
  const refs = sensitivity ? [references.primary, references.sensitivity] : [references.primary];
  return rows.records.map(row => {
    const record = frozen.content.manifest.find(r => r.id === row.id), label = frozen.content.labels.find(r => r.recordId === row.id);
    if (!record || !label) fail('activity-score-scope');
    const windows = row.windows.filter(w => w.windowSeconds === policy.windowSeconds);
    if (!windows.length) fail('activity-score-scope');
    return { id: row.id, scene: record.scene, family: record.family, sourceGroups: [...new Set(record.parents.map(p => frozen.content.selection.find(s => s.id === p).ancestor))],
      arms: Object.fromEntries(ARMS.map(arm => {
        const clustering = arm === 'diarization' ? clusterWindows(windows, refs) : null;
        const scored = clustering ? clustering.windows : windows.map(w => ({ ...w, score: arm === 'vad-all' ? 1 : w.embedding ? referenceScore(w.embedding, refs) : null }));
        // Baseline is all VAD activity bins, never SV or a window-dependent VAD dilation.
        const output = gateWindows(scored, arm === 'vad-all' ? { threshold: 0, hysteresis: 0, hangoverSeconds: 0 } : policy, record.durationSamples / 16000);
        const details = clustering ? { clustering: { assignments: clustering.assignments, clusters: clustering.clusters, threshold: clustering.threshold } } : {};
        return [arm, { ...scoreRecord(record, label, output, policy.windowSeconds), kept: output.kept, unknown: output.unknown, ...details }];
      })) };
  });
}
export function selectPolicy(rows, frozen) {
  const ids = frozen.content.manifest.filter(r => r.split === 'calibration').map(r => r.id);
  if (rows.split !== 'calibration' || digest(rows.records.map(r => r.id).sort()) !== digest(ids.sort())) fail('activity-heldout-tuning');
  const candidates = [];
  for (const windowSeconds of CONVENTIONS.windowsSeconds) for (const threshold of CONVENTIONS.thresholds) for (const hangoverSeconds of CONVENTIONS.hangoversSeconds) {
    const p = { windowSeconds, threshold, hysteresis: CONVENTIONS.hysteresis, hangoverSeconds };
    const scored = applyPolicy(rows, frozen, p);
    const recall = scored.reduce((n, r) => n + r.arms.sv.metrics.support.targetKeptSeconds, 0);
    const retained = scored.reduce((n, r) => n + r.arms.sv.metrics.support.keptSeconds, 0);
    candidates.push({ policy: p, targetKeptSeconds: recall, keptSeconds: retained });
  }
  candidates.sort((a, b) => b.targetKeptSeconds - a.targetKeptSeconds || a.keptSeconds - b.keptSeconds);
  return { policy: candidates[0].policy, candidates, calibrationIds: ids, conventions: CONVENTIONS };
}
export function assertLock(lock, bindings) {
  if (!lock || lock.schema !== 'activity-lock@1' || digest(lock.bindings) !== digest(bindings) || digest(lock.conventions) !== digest(CONVENTIONS) || digest(lock.payload) !== lock.policySha256 || digest(lock.payload.conventions) !== digest(CONVENTIONS) || lock.payload.referenceSelection !== CONVENTIONS.reference) fail('activity-lock-drift');
}
export function assertOrder(receipt, lock) {
  if (!receipt || receipt.lockSha256 !== digest(lock) || receipt.finalHeldoutEvaluations !== 1 || receipt.tunedOn !== 'calibration' || receipt.referenceSelection !== CONVENTIONS.reference || digest(receipt.events) !== digest(['admitted','calibration-scored','policy-locked','heldout-lock-checked','heldout-scored-once'])) fail('activity-evaluation-order');
}
export function budgetReadings(metrics, budgets) {
  const pairs = [
    ['falseKeepSecondsPerNonTargetActiveMinute', 'maxFalseKeepSecondsPerNonTargetActiveMinute', 'max'],
    ['falseKeepEventsPerListeningHour', 'maxFalseKeepEventsPerListeningHour', 'max'],
    ['targetDurationRecall', 'minTargetDurationRecallOverall', 'min'],
    ['targetDurationRecallP0', 'minTargetOnlyP0DurationRecall', 'min'],
    ['targetDurationRecallP3', 'minOverlapP3DurationRecall', 'min'],
    ['p95OnsetCutSeconds', 'maxOnsetCutP95Seconds', 'max'], ['p95OffsetCutSeconds', 'maxOffsetCutP95Seconds', 'max'],
  ];
  return pairs.map(([metric, key, direction]) => {
    const value = metrics[metric], limit = budgets[key];
    if (!finite(limit)) fail('activity-budget');
    return { metric, limit, direction, value, passed: value === null ? null : direction === 'max' ? value <= limit : value >= limit };
  });
}
export function aggregate(scored, arm) {
  let offset = 0;
  const input = { targetIntervals: [], nonTargetIntervals: [], keptIntervals: [], p0TargetIntervals: [], p3TargetIntervals: [],
    onsetCutsSeconds: [], offsetCutsSeconds: [], wrongPersonEvents: [], unknownSeconds: 0, listeningSeconds: 0 };
  for (const row of scored) {
    const value = row.arms[arm];
    // Inputs attached privately by runner, never serialized in public report.
    const r = row.annotation;
    for (const [key, ranges] of Object.entries({ targetIntervals: r.target, nonTargetIntervals: r.nonTarget, keptIntervals: value.kept,
      p0TargetIntervals: row.scene === 'P0' ? r.target : [], p3TargetIntervals: row.scene === 'P3' ? r.target : [] })) {
      input[key].push(...ranges.map(([a, b]) => [a + offset, b + offset]));
    }
    input.onsetCutsSeconds.push(...value.onsetCuts); input.offsetCutsSeconds.push(...value.offsetCuts);
    input.wrongPersonEvents.push(...value.metrics.wrongPersonEvents); input.unknownSeconds += value.metrics.unknownSeconds;
    input.listeningSeconds += r.durationSeconds;
    // Separate records by >event merge gap; gaps are not added to listening denominator.
    offset += r.durationSeconds + 1;
  }
  // The shared metric API bounds intervals by listening duration. Use the spaced timeline,
  // then restore the actual playback denominator explicitly (never count artificial gaps).
  const actual = input.listeningSeconds;
  input.listeningSeconds = offset;
  const result = evaluatePilotMetrics(input);
  result.support.listeningSeconds = actual; result.denominators.falseKeepListeningHours = actual / 3600;
  result.falseKeepEventsPerListeningHour = actual ? result.counts.falseKeepEvents / (actual / 3600) : null;
  result.unknownRate = actual ? input.unknownSeconds / actual : null; result.denominators.unknownRateSeconds = actual;
  return result;
}

export function applyBaseline(rows, frozen) {
  return rows.records.map(row => {
    const record = frozen.content.manifest.find(r => r.id === row.id);
    const label = frozen.content.labels.find(r => r.recordId === row.id);
    if (!record || !label) fail('activity-score-scope');
    const windows = row.windows.filter(w => w.windowSeconds === .5).map(w => ({ ...w, score: 1 }));
    const output = gateWindows(windows, { threshold: 0, hysteresis: 0, hangoverSeconds: 0 }, record.durationSamples / 16000);
    return { id: row.id, scene: record.scene, family: record.family,
      sourceGroups: [...new Set(record.parents.map(p => frozen.content.selection.find(s => s.id === p).ancestor))],
      arms: { 'vad-all': { ...scoreRecord(record, label, output, .5), ...output } } };
  });
}

export function annotateScores(rows, frozen) {
  return rows.map(row => {
    const label = frozen.content.labels.find(l => l.recordId === row.id);
    const record = frozen.content.manifest.find(r => r.id === row.id);
    if (!label || !record) fail('activity-score-scope');
    return { ...row, annotation: { ...label, durationSeconds: record.durationSamples / 16000 } };
  });
}

export function summarizeScores(scored, budgets, arms = ARMS) {
  const summary = rows => Object.fromEntries(arms.map(arm => {
    const metrics = aggregate(rows, arm);
    metrics.wrongPersonEvents = metrics.wrongPersonEvents.map((e, i) => ({ caseId: `case-${i + 1}`, severity: e.severity, falseKeepSeconds: e.falseKeepSeconds }));
    const returns = rows.flatMap(r => r.arms[arm].returnEvents);
    return [arm, { metrics, budgetReadings: budgetReadings(metrics, budgets),
      rejectionRate: metrics.support.listeningSeconds ? 1 - metrics.support.keptSeconds / metrics.support.listeningSeconds : null,
      returnSupport: returns.length, returnMisses: returns.filter(r => r.missed).length,
      returnDelaySeconds: returns.map(r => r.delaySeconds),
      offlineAvailabilityDelaySeconds: rows.length ? rows[0].arms[arm].offlineAvailabilityDelaySeconds : null,
      confidenceInterval: null, confidenceIntervalReason: 'too-few-independent-source-components-no-population-inference',
      siSdriDb: null, siSdriReason: 'activity-not-clean-extraction-no-clean-natural-stems' }];
  }));
  const strata = ['silence', 'environment', 'P0', 'P1', 'P2', 'P3', 'P4', 'return'].flatMap(scene => ['natural', 'synthetic'].map(family => {
    const rows = scored.filter(r => r.scene === scene && r.family === family);
    return { scene, family, recordSupport: rows.length, status: rows.length ? 'evaluated' : 'unverified', result: rows.length ? summary(rows) : null };
  }));
  const snr = [-5, 0, 5, 10].map(snrDb => {
    const rows = scored.filter(r => r.id === `overlap-snr-${snrDb}`);
    return { snrDb, recordSupport: rows.length, result: rows.length ? summary(rows) : null };
  });
  const groups = [...new Set(scored.flatMap(r => r.sourceGroups))].map(group => {
    const rows = scored.filter(r => r.sourceGroups.includes(group));
    return { groupId: digest(group).slice(0, 16), recordSupport: rows.length, result: summary(rows) };
  });
  const overall = summary(scored);
  const worstSourceGroup = Object.fromEntries(arms.map(arm => [arm, {
    minTargetRecall: groups.filter(g => g.result[arm].metrics.targetDurationRecall !== null)
      .sort((a, b) => a.result[arm].metrics.targetDurationRecall - b.result[arm].metrics.targetDurationRecall)[0]?.groupId ?? null,
    maxFalseKeepRate: groups.filter(g => g.result[arm].metrics.falseKeepSecondsPerNonTargetActiveMinute !== null)
      .sort((a, b) => b.result[arm].metrics.falseKeepSecondsPerNonTargetActiveMinute - a.result[arm].metrics.falseKeepSecondsPerNonTargetActiveMinute)[0]?.groupId ?? null,
  }]));
  const armDecisions = Object.fromEntries(arms.map(arm => [arm,
    overall[arm].budgetReadings.every(b => b.passed === true) && overall[arm].metrics.wrongPersonEvents.length === 0 ? 'go' : 'no_go']));
  return { overall, strata, snr, sourceGroups: groups, worstSourceGroup, armDecisions,
    pilotDecision: Object.values(armDecisions).some(d => d === 'go') ? 'go' : 'no_go' };
}
