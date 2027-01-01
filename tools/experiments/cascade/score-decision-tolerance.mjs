#!/usr/bin/env node
// Fixed, read-only interval derivation. No parameter search or inference entry point.
import { readFile, writeFile, rename, unlink, realpath, lstat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { digest, intersection, seconds, scoreRecord } from '../continuous/activity-policy.mjs';
import { mergeIntervals } from '../continuous/metrics.mjs';
import { LABEL_CONVENTIONS } from '../continuous/pilot-contract.mjs';
import { sha256 } from '../continuous/validate-manifest.mjs';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/decision-scoring-tolerance.json';
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
export const POLICY = freeze({ tauSeconds: .5, floors: { overall: .95, P0: .97 },
  selection: 'fixed-owner-listening-adjudication-not-eval-search',
  tauSource: 'owner-listened-to-all-21-losses-before-this-derivation',
  recall: 'target-intersect-union-of-bilaterally-expanded-kept-clamped-per-record',
  P0: 'frozen-manifest-scene-P0-duration-weighted',
  decision: 'candidate-tolerance-floors-and-nonworse-exclusive-false-accept-seconds',
  falseAcceptance: 'original-kept-only-no-tolerance-expansion',
});
export const OWNER_REVIEW = freeze({ source: 'task-proposal-owner-adjudication-not-new-worker-listening',
  lostFragments: 21, lostSeconds: 3.56, longestSeconds: .58, otherLossDbBelowPrecedingTarget: [10, 23],
  acceptedFragments: [
    { record: 'overlap-snr-0', start: 1.42, end: 1.5, reason: 'suspected-interferer-onset-labelled-target', relativeDb: 7.7 },
    { record: 'overlap-snr-10', start: 3.2, end: 3.78, reason: 'speech-level-utterance-tail' },
    { record: 'source-window-source-2', start: 9.5, end: 9.8, reason: 'utterance-tail' },
    { record: 'return-source-2', start: 36.9, end: 37.06, reason: 'first-syllable-on-return' },
  ], labelsChanged: false, manualRecallWaivers: false,
});
const LIMITATIONS = freeze(['previously-exposed-fixed-eval-not-blind', 'owner-informed-post-hoc-metric-not-prospective-validation',
  'coarse-tool-assisted-ownership-not-frame-truth', 'small-nonindependent-support',
  'tolerance-credit-is-not-restored-audio', 'activity-routing-not-clean-output-quality', 'no-new-inference-or-parameter-selection']);
export const fail = cause => { throw new Error(`CAUSE=decision-tolerance-${cause}`); };
export const same = (a, b, cause) => { if (!isDeepStrictEqual(a, b)) fail(cause); };
const finite = n => typeof n === 'number' && Number.isFinite(n);
const ratio = (n, d) => d ? n / d : null;
const keys = (v, expected) => { if (!v || typeof v !== 'object') fail('public'); same(Object.keys(v).sort(), [...expected].sort(), 'public'); };
export function fixedTau(tau) { if (tau !== POLICY.tauSeconds) fail('tau-fixed-at-0.5'); }
function intervals(value, duration) {
  const merged = mergeIntervals(value);
  if (merged.some(([, end]) => end > duration)) fail('interval-outside-duration');
  return merged;
}
export function expandKept(kept, duration, tau = POLICY.tauSeconds) {
  if (!finite(duration) || duration <= 0) fail('duration');
  if (!finite(tau) || tau < 0) fail('tau');
  return mergeIntervals(intervals(kept, duration).map(([a, b]) => [Math.max(0, a - tau), Math.min(duration, b + tau)]));
}
function outputFor(row, durationSamples, method) {
  const duration = durationSamples / 16000;
  if (method === 'windowThreshold') {
    const kept = intervals(row.baseline?.kept, duration), unknown = intervals(row.baseline?.unknown, duration);
    if (seconds(intersection(kept, unknown))) fail('overlapping-output-states');
    return { kept, unknown };
  }
  if (row.contract?.sampleRate !== 16000 || row.contract.frames !== durationSamples || !Array.isArray(row.contract.segments)) fail('duration');
  let previous = 0;
  for (const s of row.contract.segments) {
    if (!Number.isSafeInteger(s.start) || !Number.isSafeInteger(s.end) || s.start < previous || s.end <= s.start ||
        s.end > row.contract.frames || !['target', 'other', 'overlap', 'unknown'].includes(s.state)) fail('segment');
    previous = s.end;
  }
  const ranges = states => intervals(row.contract.segments.filter(s => states.includes(s.state)).map(s => [s.start / 16000, s.end / 16000]), duration);
  return { kept: ranges(['target', 'overlap']), unknown: ranges(['unknown']) };
}
export function validateInputs(scored, frozen) {
  if (!frozen?.content || digest(frozen.content) !== frozen.contentSha256) fail('frozen-labels');
  if (scored?.split !== 'heldout') fail('heldout-cache-required');
  const manifest = frozen.content.manifest, labels = frozen.content.labels;
  if (!Array.isArray(manifest) || !Array.isArray(labels) || !Array.isArray(scored.records) || !scored.records.length) fail('coverage');
  for (const [rows, key] of [[manifest, 'id'], [labels, 'recordId'], [scored.records, 'id']]) {
    if (rows.some(r => !r || typeof r[key] !== 'string' || !r[key]) || new Set(rows.map(r => r[key])).size !== rows.length) fail('coverage');
  }
  const expected = manifest.filter(r => r.split === 'heldout');
  same(scored.records.map(r => r.id).sort(), expected.map(r => r.id).sort(), 'coverage');
  for (const record of expected) {
    if (!Number.isSafeInteger(record.durationSamples) || record.durationSamples <= 0 || typeof record.scene !== 'string') fail('duration');
    const label = labels.find(l => l.recordId === record.id);
    if (!label) fail('coverage');
    for (const key of ['target', 'nonTarget', 'unknown']) intervals(label[key], record.durationSamples / 16000);
  }
  return expected;
}
function point(record, label, output) {
  const duration = record.durationSamples / 16000, target = intervals(label.target, duration);
  const metrics = scoreRecord(record, { ...label, identityProvenance: 'fixed-selection-ownership', reliableFrameTruth: false,
    assumptionBased: true, activityProvenance: LABEL_CONVENTIONS }, output, 1.5).metrics;
  const support = metrics.support;
  return { scene: record.scene, listeningSeconds: duration, targetSeconds: support.targetSeconds,
    rawKeptSeconds: support.targetKeptSeconds, toleranceKeptSeconds: seconds(intersection(target, expandKept(output.kept, duration))),
    rawRecall: metrics.targetDurationRecall,
    toleranceRecall: ratio(seconds(intersection(target, expandKept(output.kept, duration))), support.targetSeconds),
    nonTargetExclusiveSeconds: support.nonTargetExclusiveActiveSeconds, falseAcceptSeconds: support.falseKeepSeconds,
    falseAcceptEvents: metrics.counts.falseKeepEvents, unknownSeconds: support.unknownSeconds,
    severeWrongPersonCases: metrics.wrongPersonEvents.length };
}
const METHODS = ['windowThreshold', 'clusterNormalized'];
function aggregate(points) {
  const sum = (key, rows = points) => rows.reduce((n, p) => n + p[key], 0);
  const p0 = points.filter(p => p.scene === 'P0');
  const targetSeconds = sum('targetSeconds'), listeningSeconds = sum('listeningSeconds'), p0TargetSeconds = sum('targetSeconds', p0);
  return { recordSupport: points.length, p0RecordSupport: p0.length, listeningSeconds, targetSeconds, p0TargetSeconds,
    rawKeptSeconds: sum('rawKeptSeconds'), toleranceKeptSeconds: sum('toleranceKeptSeconds'),
    rawRecall: ratio(sum('rawKeptSeconds'), targetSeconds), toleranceRecall: ratio(sum('toleranceKeptSeconds'), targetSeconds),
    rawRecallP0: ratio(sum('rawKeptSeconds', p0), p0TargetSeconds), toleranceRecallP0: ratio(sum('toleranceKeptSeconds', p0), p0TargetSeconds),
    nonTargetExclusiveSeconds: sum('nonTargetExclusiveSeconds'), falseAcceptSeconds: sum('falseAcceptSeconds'),
    falseAcceptEvents: sum('falseAcceptEvents'), unknownSeconds: sum('unknownSeconds'), unknownRate: ratio(sum('unknownSeconds'), listeningSeconds),
    severeWrongPersonCases: sum('severeWrongPersonCases') };
}
export function computeTolerance(scored, frozen, tau = POLICY.tauSeconds) {
  fixedTau(tau);
  const manifest = validateInputs(scored, frozen), points = {};
  for (const method of METHODS) points[method] = scored.records.map(row => {
    const record = manifest.find(r => r.id === row.id), label = frozen.content.labels.find(l => l.recordId === row.id);
    return point(record, label, outputFor(row, record.durationSamples, method));
  });
  return { comparison: Object.fromEntries(METHODS.map(m => [m, aggregate(points[m])])), points };
}
const floorReadings = metric => ({ overall: metric.toleranceRecall !== null && metric.toleranceRecall >= POLICY.floors.overall,
  P0: metric.toleranceRecallP0 !== null && metric.toleranceRecallP0 >= POLICY.floors.P0 });
export function makeToleranceReport(scored, frozen, bindings) {
  const { comparison } = computeTolerance(scored, frozen);
  const a = comparison.clusterNormalized, b = comparison.windowThreshold;
  const floors = Object.fromEntries(METHODS.map(m => [m, floorReadings(comparison[m])]));
  const nonworseFalseAcceptance = a.falseAcceptSeconds <= b.falseAcceptSeconds;
  const delta = a.rawRecall === null || b.rawRecall === null ? null : a.rawRecall - b.rawRecall;
  const deltaP0 = a.rawRecallP0 === null || b.rawRecallP0 === null ? null : a.rawRecallP0 - b.rawRecallP0;
  const report = { schema: 'decision-scoring-tolerance@1', scope: 'offline-exploratory-not-deployment', status: 'complete',
    source: 'sealed-scored-cache-and-frozen-labels', newInferenceCalls: 0, untouchedBlindtest: false, policy: structuredClone(POLICY),
    ownerReview: structuredClone(OWNER_REVIEW), comparison, floorReadings: floors, nonworseFalseAcceptance,
    rawRecallDelta: { candidateMinusBaseline: delta, percentagePoints: delta === null ? null : delta * 100,
      P0CandidateMinusBaseline: deltaP0, P0PercentagePoints: deltaP0 === null ? null : deltaP0 * 100 },
    decision: floors.clusterNormalized.overall && floors.clusterNormalized.P0 && nonworseFalseAcceptance ? 'go' : 'no_go',
    deploymentGo: false, bindings, limitations: [...LIMITATIONS] };
  report.reportSha256 = digest(report); assertToleranceReport(report); return report;
}
export function assertToleranceReport(r) {
  keys(r, ['schema', 'scope', 'status', 'source', 'newInferenceCalls', 'untouchedBlindtest', 'policy', 'ownerReview', 'comparison',
    'floorReadings', 'nonworseFalseAcceptance', 'rawRecallDelta', 'decision', 'deploymentGo', 'bindings', 'limitations', 'reportSha256']);
  same(r.policy, POLICY, 'policy-fixed-no-eval-selection'); same(r.ownerReview, OWNER_REVIEW, 'public-owner-review');
  same(r.limitations, LIMITATIONS, 'public-limitations');
  if (r.schema !== 'decision-scoring-tolerance@1' || r.scope !== 'offline-exploratory-not-deployment' || r.status !== 'complete' ||
      r.source !== 'sealed-scored-cache-and-frozen-labels' || r.newInferenceCalls !== 0 || r.untouchedBlindtest !== false || r.deploymentGo !== false || !['go', 'no_go'].includes(r.decision)) fail('public');
  keys(r.bindings, ['scoredSha256', 'labelsSha256', 'originalReportSha256']);
  if (!Object.values(r.bindings).every(v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v))) fail('public-bindings');
  keys(r.comparison, METHODS); keys(r.floorReadings, METHODS);
  const metricKeys = Object.keys(aggregate([]));
  for (const method of METHODS) {
    const m = r.comparison[method]; keys(m, metricKeys);
    if (!Object.values(m).every(v => v === null || (finite(v) && v >= 0))) fail('public-metrics');
    for (const k of ['rawRecall', 'toleranceRecall', 'rawRecallP0', 'toleranceRecallP0', 'unknownRate']) if (m[k] !== null && m[k] > 1 + 1e-12) fail('public-metrics');
    for (const k of ['recordSupport', 'p0RecordSupport', 'falseAcceptEvents', 'severeWrongPersonCases']) if (!Number.isSafeInteger(m[k])) fail('public-metrics');
    same(r.floorReadings[method], floorReadings(m), 'public-floors');
  }
  keys(r.rawRecallDelta, ['candidateMinusBaseline', 'percentagePoints', 'P0CandidateMinusBaseline', 'P0PercentagePoints']);
  if (!Object.values(r.rawRecallDelta).every(v => v === null || finite(v)) || typeof r.nonworseFalseAcceptance !== 'boolean') fail('public');
  const { reportSha256, ...body } = r;
  if (digest(body) !== reportSha256) fail('public-digest');
}
export async function loadInputs(scoredPath, labelsPath) {
  const [scoredBytes, labelsBytes] = await Promise.all([readFile(scoredPath), readFile(labelsPath)]);
  const originalBytes = await readFile(resolve(ROOT, 'evidence/cascade/decision-scoring.json'));
  const original = JSON.parse(originalBytes), scored = JSON.parse(scoredBytes), frozen = JSON.parse(labelsBytes);
  const source = JSON.parse(await readFile(resolve(dirname(scoredPath), 'source.json')));
  same(source.manifest?.contentSha256, frozen.contentSha256, 'frozen-source-binding');
  same(source.manifest?.content, frozen.content, 'frozen-source-binding');
  if (original.tunedOn !== 'calibration' || original.evaluationSplit !== 'heldout' || original.scoringEvaluations !== 1) fail('source-selection');
  const { comparison } = computeTolerance(scored, frozen);
  // Recompute the legacy aggregates too. Stored metric fields are never trusted.
  for (const method of METHODS) {
    const m = comparison[method], old = original.comparison[method];
    const mapping = { targetKeptSeconds: 'rawKeptSeconds', targetRecall: 'rawRecall' };
    for (const [key, value] of Object.entries(old)) {
      const actual = m[mapping[key] || key];
      if (value === null ? actual !== null : !finite(actual) || Math.abs(actual - value) > 1e-9) fail('original-aggregate-binding');
    }
  }
  return { scored, frozen, bindings: { scoredSha256: sha256(scoredBytes), labelsSha256: sha256(labelsBytes), originalReportSha256: sha256(originalBytes) } };
}
async function publish(out, report, inputPaths) {
  const target = resolve(out), parent = await realpath(dirname(target));
  if (parent !== dirname(target) || basename(target) !== basename(PUBLIC) || inputPaths.some(p => target === resolve(p) || parent === dirname(resolve(p)))) fail('output-location');
  const existing = await lstat(target).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
  if (existing && (!existing.isFile() || existing.isSymbolicLink() || existing.nlink !== 1)) fail('output-location');
  if (existing) assertToleranceReport(JSON.parse(await readFile(target, 'utf8')));
  const temp = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await rename(temp, target);
  } finally { await unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values: v } = parseArgs({ options: { scored: { type: 'string' }, labels: { type: 'string' }, tau: { type: 'string', default: '0.5' }, out: { type: 'string', default: PUBLIC } } });
    fixedTau(Number(v.tau));
    if (!v.scored || !v.labels) fail('arguments');
    const data = await loadInputs(resolve(v.scored), resolve(v.labels));
    const report = makeToleranceReport(data.scored, data.frozen, data.bindings);
    await publish(v.out, report, [v.scored, v.labels]);
    console.log(JSON.stringify({ ok: true, decision: report.decision, newInferenceCalls: 0, comparison: report.comparison }));
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
