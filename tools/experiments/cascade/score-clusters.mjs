#!/usr/bin/env node
// Offline calibration-only AS-norm selection, followed by one reserved fixed-eval pass.
import { readFile, writeFile, readdir, lstat, realpath, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { defaultLocatorPath } from '../continuous/activity-evidence-root.mjs';
import { privateDirectory } from '../continuous/run-activity-gates.mjs';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { clusterWindows, cosine, digest, gateWindows, scoreRecord } from '../continuous/activity-policy.mjs';
import { mergeIntervals } from '../continuous/metrics.mjs';
import { LABEL_CONVENTIONS } from '../continuous/pilot-contract.mjs';
import { decideSegments, contractRecord, STATES } from './decision-stage.mjs';
import { decodeOverlap } from './real-detectors.mjs';
import { validatePrediction } from './check-real-cascade.mjs';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/decision-scoring.json';
export const fail = cause => { throw new Error(`CAUSE=scoring-${cause}`); };
export const same = (a, b, cause) => { if (!isDeepStrictEqual(a, b)) fail(cause); };
const finite = n => typeof n === 'number' && Number.isFinite(n);
const hash = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const put = (p, v) => writeFile(p, JSON.stringify(v) + '\n', { flag: 'wx', mode: 0o600 });
export const CONVENTIONS = Object.freeze({ version: 'cluster-scoring@1', windowSeconds: 1.5, clusterThreshold: .65,
  topKs: [3, 5, 10], marginFloors: [0, .2, .5], absoluteFloors: [-1, 0, 1], rawFloors: [.15, .3],
  baselineThresholds: [.15, .25, .3, .4, .5], minClusterSeconds: .5, stdFloor: .05,
  cohort: 'calibration-P1-only; greedy-centroids; EOT-declared-groups-are-not-certified-speakers; no-eval-prototypes',
  normalization: 'AS-norm symmetric top-k population z-scores; exclude scored cohort prototype on both sides',
  margin: 'absolute difference between normalized enrollment score and highest normalized cohort competitor; target must win',
  selection: 'calibration-only lexicographic max-target-kept then min-exclusive-false-keep then min-unknown then grid-order',
  decision: 'go only for nonworse recall/false-seconds/severe-count/unknown and a strict recall or false-seconds improvement',
  exposure: 'one new scoring access to previously exposed fixed heldout; never an untouched blind test',
  overlap: 'independent frozen seven-class detector; target winner + solo=>target, +overlap=>overlap, else unknown',
});

function vector(v, dimension) {
  if (!Array.isArray(v) || !v.length || (dimension && v.length !== dimension) || !v.every(finite) || !v.some(x => x !== 0)) fail('embedding');
}
function cohortCheck(cohort, dimension, k = 2) {
  if (!Array.isArray(cohort) || cohort.length < k + 1) fail('cohort');
  for (const v of cohort) vector(v, dimension);
}
function topStats(values, k) {
  if (!Number.isSafeInteger(k) || k < 2 || !Array.isArray(values) || values.length < k || !values.every(finite)) fail('cohort');
  const a = [...values].sort((a, b) => b - a).slice(0, k);
  const mean = a.reduce((s, x) => s + x, 0) / k;
  return { mean, sd: Math.max(CONVENTIONS.stdFloor, Math.sqrt(a.reduce((s, x) => s + (x - mean) ** 2, 0) / k)) };
}
export function asNorm(raw, enrollmentCohort, testCohort, k) {
  if (!finite(raw)) fail('embedding');
  const z = topStats(enrollmentCohort, k), t = topStats(testCohort, k);
  return .5 * ((raw - z.mean) / z.sd + (raw - t.mean) / t.sd);
}
function validatePolicy(p) {
  if (!p || !Number.isSafeInteger(p.topK) || p.topK < 2 || ![p.marginFloor, p.absoluteFloor, p.rawFloor, p.minClusterSeconds, p.windowSeconds].every(finite) ||
      p.marginFloor < 0 || p.minClusterSeconds <= 0 || p.windowSeconds !== 1.5 || p.rawFloor < -1 || p.rawFloor > 1) fail('policy');
}
export function scoreCluster(cluster, references, cohort, policy) {
  validatePolicy(policy);
  if (!Array.isArray(references) || references.length !== 1) fail('reference');
  vector(references[0]); vector(cluster.mean, references[0].length); cohortCheck(cohort, references[0].length, policy.topK);
  if (!finite(cluster.seconds) || cluster.seconds <= 0) fail('input');
  const queryScores = cohort.map(v => cosine(cluster.mean, v));
  const rawCos = cosine(cluster.mean, references[0]);
  const normalized = asNorm(rawCos, cohort.map(v => cosine(references[0], v)), queryScores, policy.topK);
  const competitors = cohort.map((v, i) => asNorm(queryScores[i], cohort.filter((_, j) => i !== j).map(c => cosine(v, c)), queryScores.filter((_, j) => i !== j), policy.topK));
  const otherScore = Math.max(...competitors), targetWins = normalized > otherScore;
  const margin = Math.abs(normalized - otherScore);
  const confident = cluster.seconds >= policy.minClusterSeconds && margin >= policy.marginFloor && Math.max(normalized, otherScore) >= policy.absoluteFloor;
  const state = !confident || (targetWins && (normalized < policy.absoluteFloor || rawCos < policy.rawFloor)) ? 'unknown' : targetWins ? 'target' : 'other';
  return { rawCos, normalized, otherScore, margin, targetWins, state };
}
export function validateDataset(data) {
  if (!data || !['calibration', 'heldout'].includes(data.split) || !Array.isArray(data.records) || !data.records.length ||
      !Array.isArray(data.references) || data.references.length !== 1) fail('input');
  vector(data.references[0]); cohortCheck(data.cohort, data.references[0].length);
  const ids = new Set();
  for (const row of data.records) {
    if (!row || typeof row.id !== 'string' || ids.has(row.id) || !Number.isSafeInteger(row.frames) || row.frames < 1 || !Array.isArray(row.windows) || !row.windows.length) fail('input');
    ids.add(row.id); let previous = 0;
    for (const w of row.windows) {
      if (![w.start, w.end].every(finite) || w.start < previous || w.end <= w.start || w.start !== previous || w.end > row.frames / 16000 + 1e-8 ||
          typeof w.vad !== 'boolean' || w.windowSeconds !== 1.5) fail('timeline');
      if (w.embedding !== null) vector(w.embedding, data.references[0].length);
      previous = w.end;
    }
    if (Math.abs(previous - row.frames / 16000) > 1e-8) fail('timeline');
    for (const key of ['target', 'nonTarget', 'unknown']) {
      if (!Array.isArray(row.label?.[key])) fail('input');
      let end = 0;
      for (const range of row.label[key]) {
        if (!Array.isArray(range) || range.length !== 2 || !range.every(finite) || range[0] < end || range[1] <= range[0] || range[1] > row.frames / 16000 + 1e-8) fail('input');
        end = range[1];
      }
    }
    if (row.overlap !== null && (!Array.isArray(row.overlap) || row.overlap.length !== row.frames || !row.overlap.every(s => [0, 1, 2, 3].includes(s)))) fail('overlap');
  }
}
function metricRow(row, output) {
  // Use the shared pilot metric implementation and its severe-event merge contract.
  const label = { ...row.label, identityProvenance: 'fixed-selection-ownership', reliableFrameTruth: false, assumptionBased: true,
    activityProvenance: LABEL_CONVENTIONS };
  return scoreRecord({ id: row.id, scene: row.scene || 'P0', durationSamples: row.frames }, label, output, 1.5).metrics;
}
function aggregate(metrics) {
  const sum = key => metrics.reduce((s, r) => s + r.support[key], 0);
  const listeningSeconds = sum('listeningSeconds'), targetSeconds = sum('targetSeconds'), unknownSeconds = sum('unknownSeconds');
  return { listeningSeconds, targetSeconds, targetKeptSeconds: sum('targetKeptSeconds'),
    targetRecall: targetSeconds ? sum('targetKeptSeconds') / targetSeconds : null,
    nonTargetExclusiveSeconds: sum('nonTargetExclusiveActiveSeconds'), falseAcceptSeconds: sum('falseKeepSeconds'),
    falseAcceptEvents: metrics.reduce((s, r) => s + r.counts.falseKeepEvents, 0),
    unknownSeconds, unknownRate: listeningSeconds ? unknownSeconds / listeningSeconds : null,
    severeWrongPersonCases: metrics.reduce((s, r) => s + r.wrongPersonEvents.length, 0) };
}
function toContract(row, clustering, clusters) {
  const activity = [], judgments = [];
  for (const [i, w] of row.windows.entries()) {
    if (!w.vad) continue;
    const start = Math.round(w.start * 16000), end = Math.round(w.end * 16000);
    activity.push([start, end]);
    const identity = clustering.assignments[i] === null ? 'unknown' : clusters[clustering.assignments[i]].state;
    for (let j = start; j < end;) {
      const stateAt = k => identity !== 'target' || row.overlap === null ? identity : row.overlap[k] === 1 ? 'target' : row.overlap[k] === 2 ? 'overlap' : 'unknown';
      const state = stateAt(j); let until = j + 1;
      while (until < end && stateAt(until) === state) until++;
      judgments.push({ start: j, end: until, state }); j = until;
    }
  }
  const active = mergeIntervals(activity);
  return contractRecord({ frames: row.frames, activity: active, segments: decideSegments({ frames: row.frames, activity: active, judgments }) });
}
const clusterSupport = (row, assignments, index) => row.windows.reduce((samples, w, j) => samples +
  (assignments[j] === index ? Math.round(w.end * 16000) - Math.round(w.start * 16000) : 0), 0) / 16000;
export function scoreDataset(data, policy, baselineThreshold) {
  validateDataset(data); validatePolicy(policy); cohortCheck(data.cohort, data.references[0].length, policy.topK);
  if (!finite(baselineThreshold) || baselineThreshold < -1 || baselineThreshold > 1) fail('policy');
  const rows = [], clusterMetrics = [], baselineMetrics = [];
  for (const row of data.records) {
    const clustering = clusterWindows(row.windows, data.references);
    const clusters = clustering.clusters.map((c, i) => {
      const support = clusterSupport(row, clustering.assignments, i);
      return { seconds: support, ...scoreCluster({ mean: c.mean, seconds: support }, data.references, data.cohort, policy) };
    });
    const contract = toContract(row, clustering, clusters);
    const kept = mergeIntervals(contract.segments.filter(s => ['target', 'overlap'].includes(s.state)).map(s => [s.start / 16000, s.end / 16000]));
    const unknown = mergeIntervals(contract.segments.filter(s => s.state === 'unknown').map(s => [s.start / 16000, s.end / 16000]));
    const baseline = gateWindows(row.windows.map(w => ({ ...w, score: w.embedding ? cosine(w.embedding, data.references[0]) : null })),
      { threshold: baselineThreshold, hysteresis: 0, hangoverSeconds: 0 }, row.frames / 16000);
    const a = metricRow(row, { kept, unknown }), b = metricRow(row, baseline);
    clusterMetrics.push(a); baselineMetrics.push(b);
    rows.push({ id: row.id, assignments: clustering.assignments, clusters, contract, baseline, clusterMetrics: a, baselineMetrics: b });
  }
  return { split: data.split, records: rows, comparison: { windowThreshold: aggregate(baselineMetrics), clusterNormalized: aggregate(clusterMetrics) } };
}
export function selectConfig(data) {
  if (data?.split !== 'calibration') fail('calibration-only');
  validateDataset(data);
  const rank = (a, b) => b.targetKeptSeconds - a.targetKeptSeconds || a.falseAcceptSeconds - b.falseAcceptSeconds || a.unknownSeconds - b.unknownSeconds;
  // Score each top-k once: thresholds are decisions over frozen cluster points.
  const candidates = [];
  for (const topK of CONVENTIONS.topKs.filter(k => data.cohort.length > k)) {
    const base = { topK, marginFloor: 0, absoluteFloor: -1, rawFloor: .15, minClusterSeconds: .5, windowSeconds: 1.5 };
    const points = data.records.map(row => {
      const clustering = clusterWindows(row.windows, data.references);
      return { row, clustering, clusters: clustering.clusters.map((c, i) => {
        const support = clusterSupport(row, clustering.assignments, i);
        return { seconds: support, ...scoreCluster({ mean: c.mean, seconds: support }, data.references, data.cohort, base) };
      }) };
    });
    for (const marginFloor of CONVENTIONS.marginFloors) for (const absoluteFloor of CONVENTIONS.absoluteFloors) for (const rawFloor of CONVENTIONS.rawFloors) {
      const policy = { ...base, marginFloor, absoluteFloor, rawFloor };
      const metrics = points.map(({ row, clustering, clusters }) => {
        const decided = clusters.map(c => ({ ...c, state: c.seconds < .5 || c.margin < marginFloor || Math.max(c.normalized, c.otherScore) < absoluteFloor ||
          (c.targetWins && (c.normalized < absoluteFloor || c.rawCos < rawFloor)) ? 'unknown' : c.targetWins ? 'target' : 'other' }));
        const contract = toContract(row, clustering, decided);
        return metricRow(row, { kept: mergeIntervals(contract.segments.filter(s => ['target', 'overlap'].includes(s.state)).map(s => [s.start / 16000, s.end / 16000])),
          unknown: mergeIntervals(contract.segments.filter(s => s.state === 'unknown').map(s => [s.start / 16000, s.end / 16000])) });
      });
      candidates.push({ policy, metrics: aggregate(metrics) });
    }
  }
  if (!candidates.length) fail('cohort');
  candidates.sort((a, b) => rank(a.metrics, b.metrics));
  const baselines = CONVENTIONS.baselineThresholds.map(threshold => ({ threshold, metrics: aggregate(data.records.map(row => metricRow(row,
    gateWindows(row.windows.map(w => ({ ...w, score: w.embedding ? cosine(w.embedding, data.references[0]) : null })),
      { threshold, hysteresis: 0, hangoverSeconds: 0 }, row.frames / 16000)))) }));
  baselines.sort((a, b) => rank(a.metrics, b.metrics));
  return { schema: 'decision-scoring-config@1', tunedOn: 'calibration', conventions: CONVENTIONS, calibrationSha256: digest(data),
    policy: candidates[0].policy, baselineThreshold: baselines[0].threshold, candidates, baselines };
}
export function makeReport(scored, bindings) {
  const a = scored.comparison.clusterNormalized, b = scored.comparison.windowThreshold;
  const go = a.targetRecall !== null && b.targetRecall !== null && a.targetRecall >= b.targetRecall && a.falseAcceptSeconds <= b.falseAcceptSeconds &&
    a.severeWrongPersonCases <= b.severeWrongPersonCases && a.unknownRate <= b.unknownRate && (a.targetRecall > b.targetRecall || a.falseAcceptSeconds < b.falseAcceptSeconds);
  const report = { schema: 'decision-scoring@1', status: 'complete', scope: 'offline-exploratory-not-deployment', tunedOn: 'calibration',
    evaluationSplit: 'heldout', scoringEvaluations: 1, untouchedBlindtest: false, states: STATES, comparison: scored.comparison,
    decision: go ? 'go' : 'no_go', deploymentGo: false, bindings,
    limitations: ['previously-exposed-fixed-eval', 'coarse-tool-assisted-ownership-not-frame-truth', 'calibration-has-no-interferer-or-overlap',
      'EOT-calibration-cohort-unknown-speaker-identities', 'small-nonindependent-support-no-population-inference', 'unknown-separate-from-false-accept-and-recall',
      'activity-routing-not-clean-output-quality', 'missing-cohort-is-fatal-no-raw-fallback'] };
  report.reportSha256 = digest(report); assertPublicReport(report); return report;
}
export function assertPublicReport(r) {
  const keys = ['schema', 'status', 'scope', 'tunedOn', 'evaluationSplit', 'scoringEvaluations', 'untouchedBlindtest', 'states', 'comparison', 'decision', 'deploymentGo', 'bindings', 'limitations', 'reportSha256'];
  if (!r || !isDeepStrictEqual(Object.keys(r).sort(), keys.sort()) || r.schema !== 'decision-scoring@1' || r.status !== 'complete' || r.scope !== 'offline-exploratory-not-deployment' ||
      r.tunedOn !== 'calibration' || r.evaluationSplit !== 'heldout' || r.scoringEvaluations !== 1 || r.untouchedBlindtest !== false || r.deploymentGo !== false || !['go', 'no_go'].includes(r.decision)) fail('public');
  same(r.states, STATES, 'public');
  same(Object.keys(r.bindings).sort(), ['calibrationSha256', 'configSha256', 'evaluationSha256'].sort(), 'public');
  if (!Object.values(r.bindings).every(hash)) fail('public');
  same(Object.keys(r.comparison).sort(), ['clusterNormalized', 'windowThreshold'], 'public');
  const metrics = ['listeningSeconds', 'targetSeconds', 'targetKeptSeconds', 'targetRecall', 'nonTargetExclusiveSeconds', 'falseAcceptSeconds', 'falseAcceptEvents', 'unknownSeconds', 'unknownRate', 'severeWrongPersonCases'];
  for (const m of Object.values(r.comparison)) {
    same(Object.keys(m).sort(), [...metrics].sort(), 'public');
    if (!Object.values(m).every(v => v === null || (finite(v) && v >= 0))) fail('public');
    if (m.targetKeptSeconds > m.targetSeconds + 1e-8 || m.falseAcceptSeconds > m.nonTargetExclusiveSeconds + 1e-8 || m.unknownSeconds > m.listeningSeconds + 1e-8) fail('public');
    for (const key of ['targetRecall', 'unknownRate']) if (m[key] !== null && m[key] > 1 + 1e-8) fail('public');
    for (const key of ['falseAcceptEvents', 'severeWrongPersonCases']) if (!Number.isSafeInteger(m[key])) fail('public');
  }
  if (!Array.isArray(r.limitations) || !r.limitations.every(v => typeof v === 'string' && /^[A-Za-z0-9-]+$/.test(v))) fail('public');
  const { reportSha256, ...body } = r;
  if (!hash(reportSha256) || digest(body) !== reportSha256) fail('public-digest');
}

async function secureJson(path) {
  const st = await lstat(path);
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || st.mode & 0o077) fail('private-permissions');
  return json(path);
}
async function sourceCalibration(activityReport) {
  // Deliberately NOT resolveActivityEvidenceRoot: that reader hashes heldout files.
  // Admission for this phase reads ONLY the locator, public report, invocation,
  // frozen metadata and calibration predictions. Eval bytes are untouched.
  const locator = await secureJson(defaultLocatorPath()), reportBytes = await readFile(activityReport);
  if (sha256(reportBytes) !== locator.reportSha256 || locator.schema !== 'wesep-activity-evidence-root@1') fail('source-locator');
  const report = JSON.parse(reportBytes), source = await privateDirectory(locator.privateRoot, false);
  const invocationBytes = await readFile(resolve(source, 'invocation.json'));
  const calibrationBytes = await readFile(resolve(source, 'calibration-inference.json'));
  for (const [name, bytes] of [['invocation.json', invocationBytes], ['calibration-inference.json', calibrationBytes]]) {
    if (sha256(bytes) !== report.artifactHashes[name] || report.artifactHashes[name] !== locator.artifactHashes[name]) fail('source-hash');
  }
  const invocation = JSON.parse(invocationBytes), inference = JSON.parse(calibrationBytes);
  const manifest = await secureJson(invocation.options.manifestPath);
  if (digest(manifest.content) !== manifest.contentSha256 || manifest.contentSha256 !== invocation.bindings.content || inference.split !== 'calibration') fail('source-hash');
  return { source, manifest, inference, reportSha256: sha256(reportBytes), artifactHashes: report.artifactHashes };
}
export function validateInferenceBinding(inference, manifest, split) {
  const expected = manifest.content.manifest.filter(r => r.split === split);
  if (inference?.split !== split || !expected.length) fail('source-split');
  same(inference.records?.map(r => r.id), expected.map(r => r.id), 'inference-coverage');
  same(inference.inference?.inputs, expected.map(r => ({ id: r.id, sha256: r.sha256, durationSamples: r.durationSamples })), 'inference-input-binding');
}
export function validateOverlapBinding(predictions, manifest, split) {
  validatePrediction(predictions, manifest.content.manifest.filter(r => r.split === split).map(r => ({ id: r.id, sha256: r.sha256, frames: r.durationSamples })), split);
}
function datasetFrom(inference, manifest, cohort, split, predictions = null) {
  const expected = manifest.content.manifest.filter(r => r.split === split);
  validateInferenceBinding(inference, manifest, split);
  if (predictions) validateOverlapBinding(predictions, manifest, split);
  if (inference.split !== split || inference.references.primaryId !== 'source-3') fail('source-split');
  same(inference.records.map(r => r.id).sort(), expected.map(r => r.id).sort(), 'source-coverage');
  const records = expected.map(r => {
    const row = inference.records.find(v => v.id === r.id), label = manifest.content.labels.find(v => v.recordId === r.id);
    const overlap = predictions ? Array.from(decodeOverlap(predictions.records.find(v => v.id === r.id)).states) : null;
    return { id: r.id, frames: r.durationSamples, scene: r.scene, windows: row.windows.filter(w => w.windowSeconds === 1.5),
      label: { target: label.target, nonTarget: label.nonTarget, unknown: label.unknown }, overlap };
  });
  const data = { split, references: [inference.references.primary], cohort, records };
  validateDataset(data); return data;
}
async function loadCohort(inferencePath, manifestPath, targetManifest, reference) {
  if (!inferencePath || !manifestPath) fail('cohort-required');
  const inference = await secureJson(inferencePath), manifest = await secureJson(manifestPath);
  if (inference.split !== 'calibration' || digest(manifest.content) !== manifest.contentSha256) fail('cohort-calibration-only');
  validateInferenceBinding(inference, manifest, 'calibration');
  same(inference.references.primary, reference, 'cohort-reference');
  const forbidden = new Set(targetManifest.content.selection.map(s => s.ancestor));
  const selected = manifest.content.manifest.filter(r => r.split === 'calibration' && r.scene === 'P1');
  if (!selected.length) fail('cohort');
  const cohort = [];
  for (const r of selected) {
    const label = manifest.content.labels.find(l => l.recordId === r.id);
    if (!label || label.target.length || !label.nonTarget.length) fail('cohort-ownership');
    for (const parent of r.parents) {
      const s = manifest.content.selection.find(s => s.id === parent);
      if (!s || s.split !== 'calibration' || forbidden.has(s.ancestor) || !s.ancestor.startsWith('eot-declared-group:')) fail('cohort-isolation');
    }
    const row = inference.records.find(v => v.id === r.id);
    if (!row) fail('cohort');
    const windows = row.windows.filter(w => w.windowSeconds === 1.5);
    for (const w of windows) if (w.embedding !== null) vector(w.embedding, reference.length);
    cohort.push(...clusterWindows(windows, [reference]).clusters.map(c => c.mean));
  }
  cohortCheck(cohort, reference.length, 3);
  return { cohort, inferenceSha256: sha256(await readFile(inferencePath)), manifestSha256: manifest.contentSha256 };
}
export async function reserveEvaluation(dest, configSha256) {
  try { await put(resolve(dest, 'evaluation-reservation.json'), { configSha256, evaluations: 1 }); }
  catch (e) { if (e.code === 'EEXIST') fail('evaluation-already-reserved'); throw e; }
}
export async function calibrate(options) {
  if (options.selectionSplit && options.selectionSplit !== 'calibration') fail('calibration-only');
  // Fail missing cohort before opening any source, or creating any output.
  if (!options.cohort || !options.cohortManifest) fail('cohort-required');
  const dest = await privateDirectory(options.privateOut, true);
  if ((await readdir(dest)).length) fail('output-exists');
  if (resolve(options.configOut) !== resolve(dest, 'config.json')) fail('config-location');
  const source = await sourceCalibration(resolve(options.activityReport));
  const cohort = await loadCohort(options.cohort, options.cohortManifest, source.manifest, source.inference.references.primary);
  const data = datasetFrom(source.inference, source.manifest, cohort.cohort, 'calibration');
  const config = selectConfig(data);
  config.source = { activityReportSha256: source.reportSha256, cohortInferenceSha256: cohort.inferenceSha256, cohortManifestSha256: cohort.manifestSha256 };
  await put(resolve(dest, 'source.json'), { source: source.source, manifest: source.manifest, artifactHashes: source.artifactHashes,
    activityReport: resolve(options.activityReport), cohortInference: resolve(options.cohort), cohortManifest: resolve(options.cohortManifest) });
  await put(resolve(dest, 'calibration.json'), data);
  await put(resolve(dest, 'config.json'), config);
  return { ok: true, configSha256: sha256(await readFile(resolve(dest, 'config.json'))), candidates: config.candidates.length, cohortPrototypes: cohort.cohort.length, evalReads: 0 };
}
export async function verifyPrivateSources(dest, config, calibration, evaluation) {
  const source = await secureJson(resolve(dest, 'source.json'));
  const reportBytes = await readFile(resolve(ROOT, 'evidence/continuous/activity-gate-evaluation.json'));
  if (sha256(reportBytes) !== config.source.activityReportSha256) fail('source-hash');
  const upstream = JSON.parse(reportBytes);
  same(source.artifactHashes, upstream.artifactHashes, 'source-hash');
  const calibrationRaw = await readFile(resolve(source.source, 'calibration-inference.json'));
  const evaluationRaw = await readFile(resolve(source.source, 'heldout-inference.json'));
  for (const [name, raw] of [['calibration-inference.json', calibrationRaw], ['heldout-inference.json', evaluationRaw]]) {
    if (sha256(raw) !== upstream.artifactHashes[name]) fail('source-hash');
  }
  const invocationRaw = await readFile(resolve(source.source, 'invocation.json'));
  if (sha256(invocationRaw) !== upstream.artifactHashes['invocation.json']) fail('source-hash');
  const invocation = JSON.parse(invocationRaw), manifest = await secureJson(invocation.options.manifestPath);
  if (digest(manifest.content) !== invocation.bindings.content) fail('source-hash');
  same(source.manifest, manifest, 'source-hash');
  const inference = JSON.parse(calibrationRaw);
  const cohort = await loadCohort(source.cohortInference, source.cohortManifest, manifest, inference.references.primary);
  same(cohort.inferenceSha256, config.source.cohortInferenceSha256, 'cohort-binding');
  same(cohort.manifestSha256, config.source.cohortManifestSha256, 'cohort-binding');
  same(calibration, datasetFrom(inference, manifest, cohort.cohort, 'calibration'), 'calibration-source');
  const receipt = await secureJson(resolve(dest, 'receipt.json'));
  const overlapRoot = await privateDirectory(receipt.overlapPrivate, false);
  const overlapRaw = await readFile(resolve(overlapRoot, 'heldout-overlap.json'));
  const baseline = await json(resolve(ROOT, 'evidence/cascade/real-cascade-evaluation.json'));
  if (sha256(overlapRaw) !== baseline.cacheHashes['heldout-overlap.json'] || sha256(overlapRaw) !== receipt.overlapSha256 || sha256(evaluationRaw) !== receipt.heldoutInferenceSha256) fail('source-hash');
  same(evaluation, datasetFrom(JSON.parse(evaluationRaw), manifest, cohort.cohort, 'heldout', JSON.parse(overlapRaw)), 'evaluation-source');
}
export async function publishScoringReport(out, report, publish = rename) {
  assertPublicReport(report);
  const temp = `${out}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await publish(temp, out);
  } finally { await unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
}
export async function evaluate(options) {
  const dest = await privateDirectory(options.privateOut, false);
  if (resolve(options.config) !== resolve(dest, 'config.json')) fail('config-location');
  const out = resolve(options.out);
  if (out !== resolve(ROOT, PUBLIC) || await realpath(dirname(out)) !== dirname(out)) fail('public-location');
  const previous = await lstat(out).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
  if (previous) { if (!previous.isFile() || previous.isSymbolicLink() || previous.nlink !== 1) fail('public-location'); assertPublicReport(await json(out)); }
  const configBytes = await readFile(options.config), config = JSON.parse(configBytes), calibration = await secureJson(resolve(dest, 'calibration.json'));
  const { source: configSource, ...selection } = config;
  same(selection, selectConfig(calibration), 'config-drift');
  const source = await secureJson(resolve(dest, 'source.json'));
  const baseline = process.env.WESEP_SCORING_OVERLAP_PRIVATE;
  if (!baseline) fail('overlap-required');
  const baselineRoot = await privateDirectory(baseline, false);
  // Preflight configuration and destination metadata before consuming the one shot.
  await reserveEvaluation(dest, sha256(configBytes));
  const raw = await readFile(resolve(source.source, 'heldout-inference.json'));
  if (sha256(raw) !== source.artifactHashes['heldout-inference.json']) fail('source-hash');
  const overlapRaw = await readFile(resolve(baselineRoot, 'heldout-overlap.json'));
  const baselineReport = await json(resolve(ROOT, 'evidence/cascade/real-cascade-evaluation.json'));
  if (sha256(overlapRaw) !== baselineReport.cacheHashes['heldout-overlap.json']) fail('overlap-hash');
  const inference = JSON.parse(raw);
  same(inference.references.primary, calibration.references[0], 'source-reference');
  const data = datasetFrom(inference, source.manifest, calibration.cohort, 'heldout', JSON.parse(overlapRaw));
  const scored = scoreDataset(data, config.policy, config.baselineThreshold);
  await put(resolve(dest, 'evaluation.json'), data);
  await put(resolve(dest, 'scored.json'), scored);
  const report = makeReport(scored, { configSha256: sha256(configBytes), calibrationSha256: digest(calibration), evaluationSha256: digest(data) });
  await put(resolve(dest, 'receipt.json'), { configSha256: sha256(configBytes), tunedOn: 'calibration', scoringEvaluations: 1,
    events: ['calibration-only-selected', 'config-frozen', 'evaluation-reserved', 'heldout-scored-once'],
    source: configSource, heldoutInferenceSha256: sha256(raw), overlapSha256: sha256(overlapRaw), overlapPrivate: baselineRoot });
  await publishScoringReport(out, report);
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values: v } = parseArgs({ options: { calibrate: { type: 'boolean' }, evaluate: { type: 'boolean' }, 'selection-split': { type: 'string' },
      'activity-report': { type: 'string', default: 'evidence/continuous/activity-gate-evaluation.json' }, 'private-out': { type: 'string' },
      'config-out': { type: 'string' }, config: { type: 'string' }, out: { type: 'string', default: PUBLIC } } });
    if (Boolean(v.calibrate) === Boolean(v.evaluate)) fail('arguments');
    const options = { selectionSplit: v['selection-split'], activityReport: v['activity-report'], privateOut: v['private-out'], configOut: v['config-out'], config: v.config, out: v.out,
      cohort: process.env.WESEP_SCORING_COHORT, cohortManifest: process.env.WESEP_SCORING_COHORT_MANIFEST };
    console.log(JSON.stringify(v.calibrate ? await calibrate(options) : await evaluate(options)));
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
