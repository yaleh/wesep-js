#!/usr/bin/env node
// Offline exposure diagnosis. Only CAM++ may run; WeSep outputs are immutable inputs.
import { readFile, writeFile, mkdir, lstat, rename, unlink } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { spawnSync, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { decodeOverlap, readWav, digest, fail } from './real-detectors.mjs';
import { defaultPrivateOut, admit, inputRecord, same } from './run-real-cascade.mjs';
import { checkRealCascade } from './check-real-cascade.mjs';
import { privateDirectory } from '../continuous/run-activity-gates.mjs';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { clusterWindows, cosine, intersection, exclusive, seconds } from '../continuous/activity-policy.mjs';
import { mergeIntervals } from '../continuous/metrics.mjs';
import { evaluatePilotMetrics } from '../continuous/pilot-metrics.mjs';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/cascade-offline-diagnosis.json';
const ARMS = ['B0', 'B1', 'B2'];
export const TAUS = Array.from({ length: 56 }, (_, i) => (15 + i) / 100);
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const bytes = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
export const median = a => {
  if (!a.length) return null;
  const sorted = [...a].sort((x, y) => x - y), n = sorted.length;
  return n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
};
export function distribution(a) {
  const sorted = [...a].sort((x, y) => x - y);
  const q = p => sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] : null;
  return { count: a.length, min: q(0), p10: q(.1), median: median(a), p90: q(.9), max: q(1) };
}
export function energyIntervals(audio) {
  const intervals = [];
  for (let start = 0; start < audio.length; start += 320) {
    const end = Math.min(start + 320, audio.length);
    let power = 0;
    for (let i = start; i < end; i++) power += audio[i] ** 2;
    if (Math.sqrt(power / (end - start)) >= .01) intervals.push([start / 16000, end / 16000]);
  }
  return mergeIntervals(intervals);
}
export function segmentWindows(audio) {
  // Segment spans merge <=0.2s gaps, but retained/scored support stays energy-only.
  const spans = [];
  for (const [a, b] of energyIntervals(audio)) {
    const start = Math.round(a * 16000), end = Math.round(b * 16000), previous = spans.at(-1);
    if (previous && start <= previous[1] + 3200) previous[1] = end;
    else spans.push([start, end]);
  }
  return spans.map(([a, b]) => {
    const windows = [];
    for (let start = a; start < b; start += 24000) windows.push([start, Math.min(start + 24000, b)]);
    return { start: a / 16000, end: b / 16000, windows };
  });
}

// Python receives float samples over stdin. No audio/path is written, no network or TSE API.
export const SV_PROGRAM = String.raw`
import sys,json,os,hashlib
os.environ['OMP_NUM_THREADS']='1';os.environ['OPENBLAS_NUM_THREADS']='1';os.environ['MKL_NUM_THREADS']='1'
import numpy as np
import sherpa_onnx as so
p=json.load(sys.stdin)
assert hashlib.sha256(open(p['model'],'rb').read()).hexdigest()==p['modelSha256']
e=so.SpeakerEmbeddingExtractor(so.SpeakerEmbeddingExtractorConfig(model=p['model'],num_threads=1,provider='cpu'))
rows=[]
for job in p['jobs']:
 x=np.asarray(job['samples'],dtype=np.float32)
 assert 0<len(x)<=24000 and np.isfinite(x).all()
 if len(x)<24000:x=np.pad(x,(0,24000-len(x)))
 s=e.create_stream();s.accept_waveform(16000,x);s.input_finished()
 if not e.is_ready(s):raise ValueError('embedding-not-ready')
 v=np.asarray(e.compute(s),dtype=np.float64).reshape(-1)
 assert len(v)==192 and np.isfinite(v).all() and np.linalg.norm(v)>0
 rows.append((v/np.linalg.norm(v)).tolist())
print(json.dumps({'vectors':rows,'runtime':so.__version__,'provider':'cpu','threads':1},allow_nan=False))
`;

export async function context(privateOut) {
  const dest = await privateDirectory(privateOut, false);
  const reportPath = resolve(ROOT, 'evidence/cascade/real-cascade-evaluation.json');
  // Includes full cache SHA validation, exact prediction/output reconstruction,
  // frozen source/placement admission, upstream SV lock, and reader migration.
  await checkRealCascade({ reportPath, privateOut: dest });
  const invocation = await json(resolve(dest, 'invocation.json'));
  const ctx = await admit({ ...invocation.options, activityReport: resolve(ROOT, invocation.options.activityReport) });
  const prediction = await json(resolve(dest, 'heldout-overlap.json'));
  const sourceReport = await json(reportPath);
  const outputs = {}, records = {}, audio = {}, inputs = {};
  for (const split of ['calibration', 'heldout']) {
    records[split] = ctx.source.frozen.content.manifest.filter(r => r.split === split);
    outputs[split] = await json(resolve(dest, `${split}-outputs.json`));
    for (const record of records[split]) inputs[record.id] = await inputRecord(ctx.source, record);
    for (const r of outputs[split].receipts.filter(r => r.referenceRole === 'primary')) {
      const raw = await readFile(resolve(dest, r.file));
      if (sha256(raw) !== r.canonicalWavSha256) fail('offline-output-hash');
      audio[`${split}:${r.recordOrdinal}:${r.arm}`] = readWav(raw);
    }
  }
  const labelFor = id => ctx.source.frozen.content.labels.find(l => l.recordId === id);
  const bindings = {
    cascadeStableSha256: sourceReport.stableSha256,
    cacheSha256: digest(sourceReport.cacheHashes),
    corpusSha256: digest(ctx.source.frozen.content),
    inputPredictionSha256: sha256(await readFile(resolve(dest, 'heldout-overlap.json'))),
    referenceSha256: digest(ctx.inferences.calibration.references),
    svModelSha256: ctx.registry.sv.sha256,
    programSha256: sha256(SV_PROGRAM),
    windowConvention: '1.5s; segment aligned; final right zero pad; 20ms RMS>=.01; merge-gap=.2; primary ref3 only',
  };
  return { dest, ctx, prediction, outputs, records, audio, inputs, labelFor, bindings };
}

export function overlapMeasurement(c) {
  const classes = Array(7).fill(0), sampleCounts = { silence: 0, solo: 0, overlap: 0, unknown: 0 };
  let tp = 0, fp = 0, fn = 0, tn = 0, p3Records = 0, nativeFrames = 0, validNativeFrames = 0;
  for (const r of c.prediction.records) {
    const decoded = decodeOverlap(r);
    for (const k of Object.keys(sampleCounts)) sampleCounts[k] += decoded.counts[k];
    const recipe = c.ctx.source.frozen.content.recipes.find(v => v.id === r.id);
    const p3 = recipe.scene === 'P3' && recipe.family === 'synthetic';
    if (p3) p3Records++;
    for (const chunk of r.chunks) for (const [i, logits] of chunk.logits.entries()) {
      nativeFrames++;
      const center = chunk.start + 495 + i * 270;
      // Do not score native logits centered in right padding.
      if (center >= chunk.start + chunk.validSamples) continue;
      const state = logits.indexOf(Math.max(...logits)); classes[state]++; validNativeFrames++;
      if (!p3) continue;
      // Placement occupancy, not intersection of unrelated source coordinates.
      const occupied = recipe.parts.filter(p => center >= p.offsetSamples && center < p.offsetSamples + p.range[1] - p.range[0]).length >= 2;
      const guess = state >= 4;
      if (occupied && guess) tp++; else if (occupied) fn++; else if (guess) fp++; else tn++;
    }
  }
  if (p3Records !== 4 || tp + fn === 0) fail('offline-p3-support');
  const total = Object.values(sampleCounts).reduce((a, b) => a + b, 0);
  return { sevenClassCounts: classes, nativeFrames, validNativeFrames, paddingFramesExcluded: nativeFrames - validNativeFrames,
    nativeOverlapRate: classes.slice(4).reduce((a, b) => a + b, 0) / validNativeFrames,
    sampleCounts, sampleOverlapRate: sampleCounts.overlap / total,
    p3: { records: p3Records, tp, fp, fn, tn, recall: tp / (tp + fn), precision: tp + fp ? tp / (tp + fp) : null },
    truth: 'known placement occupancy at native receptive-field centers; not human speech-overlap truth' };
}

function makeJobs(c) {
  const jobs = [], segments = {}, drift = {};
  const add = (audio, start, end) => {
    const samples = audio.slice(start, end);
    if (!samples.length) fail('offline-window');
    jobs.push({ samples: Array.from(samples), sampleSha256: sha256(bytes(samples)) });
    return jobs.length - 1;
  };
  for (const [ordinal, record] of c.records.calibration.entries()) if (record.scene === 'P0') {
    const original = c.inputs[record.id];
    for (let start = 0; start < original.length; start += 24000) {
      const end = Math.min(start + 24000, original.length), key = `${ordinal}:${start}`;
      if (!energyIntervals(original.slice(start, end)).length) continue;
      drift[key] = { input: add(original, start, end) };
      for (const arm of ARMS) drift[key][arm] = add(c.audio[`calibration:${ordinal}:${arm}`], start, end);
    }
  }
  for (const [ordinal] of c.records.heldout.entries()) for (const arm of ARMS) {
    const audio = c.audio[`heldout:${ordinal}:${arm}`];
    segments[`${ordinal}:${arm}`] = segmentWindows(audio).map(s => ({ start: s.start, end: s.end,
      jobs: s.windows.map(([a, b]) => add(audio, a, b)) }));
  }
  if (!jobs.length || !Object.keys(drift).length) fail('offline-empty-jobs');
  return { jobs, segments, drift };
}
function assertVectors(vectors, count) {
  if (!Array.isArray(vectors) || vectors.length !== count) fail('offline-sv-coverage');
  for (const v of vectors) if (!Array.isArray(v) || v.length !== 192 || !v.every(Number.isFinite) ||
      Math.abs(v.reduce((s, x) => s + x * x, 0) - 1) > 1e-6) fail('offline-sv-vector');
}
// Preserve v1 readings as the audit trail for the former floating-point segment plan.
export function readingDirectory(privateOut) { return `${resolve(privateOut)}-offline-diagnosis-v2`; }
export async function loadReadings(c, { create = false } = {}) {
  const plan = makeJobs(c), jobSha256 = digest(plan), path = readingDirectory(c.dest);
  await privateDirectory(path, create);
  const file = resolve(path, 'sv-readings.json');
  const st = await lstat(file).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
  let reading;
  if (st) {
    if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || (st.mode & 0o077)) fail('offline-private-permissions');
    reading = await json(file);
  } else {
    if (!create) fail('offline-sv-readings-missing');
    const child = spawnSync(c.ctx.registry.python, ['-I', '-c', SV_PROGRAM], {
      cwd: '/', input: JSON.stringify({ model: c.ctx.registry.sv.path, modelSha256: c.ctx.registry.sv.sha256, jobs: plan.jobs }),
      encoding: 'utf8', timeout: 1800000, maxBuffer: 128 * 1024 * 1024,
      env: { ...process.env, OMP_NUM_THREADS: '1', MKL_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' },
    });
    if (child.error || child.status !== 0) throw Object.assign(new Error('offline CAM++ inference failed'), {
      causeCode: 'cascade-offline-sv-startup', privateDiagnostic: child.stderr || child.error?.message });
    let result; try { result = JSON.parse(child.stdout); } catch { fail('offline-sv-malformed'); }
    assertVectors(result.vectors, plan.jobs.length);
    reading = { schema: 'cascade-offline-private@1', bindings: c.bindings, jobSha256, result };
    await writeFile(file, JSON.stringify(reading) + '\n', { mode: 0o600, flag: 'wx' });
  }
  if (reading.schema !== 'cascade-offline-private@1') fail('offline-private-schema');
  same(reading.bindings, c.bindings, 'offline-input-binding');
  if (reading.jobSha256 !== jobSha256 || reading.result.provider !== 'cpu' || reading.result.threads !== 1) fail('offline-job-binding');
  assertVectors(reading.result.vectors, plan.jobs.length);
  return { reading, plan, readingSha256: sha256(await readFile(file)) };
}

function driftMeasurement(c, plan, scores) {
  const input = [], outputs = Object.fromEntries(ARMS.map(a => [a, []])), differences = Object.fromEntries(ARMS.map(a => [a, []]));
  for (const row of Object.values(plan.drift)) {
    input.push(scores[row.input]);
    for (const arm of ARMS) { outputs[arm].push(scores[row[arm]]); differences[arm].push(scores[row.input] - scores[row[arm]]); }
  }
  return { calibrationP0Records: c.records.calibration.filter(r => r.scene === 'P0').length,
    input: distribution(input), byArm: Object.fromEntries(ARMS.map(arm => [arm, {
      output: distribution(outputs[arm]), inputMinusOutputMedian: median(input) - median(outputs[arm]),
      pairedInputMinusOutput: distribution(differences[arm]),
    }])), convention: 'same input-active 1.5s windows; silence outputs included; positive delta is loss of ref3 similarity' };
}
export function scoreGate(record, label, audio, segments, scores, tau) {
  const accepted = segments.filter(s => tau === null || median(s.jobs.map(i => scores[i])) >= tau).map(s => [s.start, s.end]);
  const kept = intersection(energyIntervals(audio), accepted);
  const falseKeeps = intersection(exclusive(label.nonTarget, label.target), kept);
  // Preserve cascade severe proxy convention (sample-domain event spans).
  const severe = mergeIntervals(falseKeeps, .2).length;
  const metrics = evaluatePilotMetrics({ targetIntervals: label.target, nonTargetIntervals: label.nonTarget,
    keptIntervals: kept, listeningSeconds: record.durationSamples / 16000 });
  return { metrics, severe };
}
function summarizeGate(rows, receipts) {
  const sum = key => rows.reduce((n, r) => n + r.metrics.support[key], 0);
  return { recall: sum('targetKeptSeconds') / sum('targetSeconds'), targetSeconds: sum('targetSeconds'),
    targetKeptSeconds: sum('targetKeptSeconds'), falseKeepSeconds: sum('falseKeepSeconds'),
    falseKeepEvents: rows.reduce((n, r) => n + r.metrics.counts.falseKeepEvents, 0),
    severe: rows.reduce((n, r) => n + r.severe, 0),
    duty: receipts.reduce((n, r) => n + r.validModelSamples, 0) / (sum('listeningSeconds') * 16000) };
}
function curveMeasurement(c, plan, scores) {
  const byArm = {};
  for (const arm of ARMS) {
    const receipts = c.outputs.heldout.receipts.filter(r => r.arm === arm && r.referenceRole === 'primary');
    const at = tau => summarizeGate(c.records.heldout.map((r, i) => scoreGate(r, c.labelFor(r.id),
      c.audio[`heldout:${i}:${arm}`], plan.segments[`${i}:${arm}`], scores, tau)), receipts);
    const baseline = at(null), curve = TAUS.map(tau => { const point = at(tau); return { tau, ...point, recallLoss: baseline.recall - point.recall }; });
    // Sanity check that the no-gate arm exactly recovers frozen cascade metrics.
    const cached = c.outputs.heldout.rows.filter(r => r.arm === arm && r.referenceRole === 'primary');
    const targetKept = cached.reduce((n, r) => n + r.metrics.support.targetKeptSeconds, 0);
    if (Math.abs(targetKept - baseline.targetKeptSeconds) > 1e-8 || cached.reduce((n, r) => n + r.wrongPerson.length, 0) !== baseline.severe) fail('offline-baseline');
    const pareto = curve.filter(p => !curve.some(q => q.recall >= p.recall && q.falseKeepSeconds <= p.falseKeepSeconds &&
      q.severe <= p.severe && (q.recall > p.recall || q.falseKeepSeconds < p.falseKeepSeconds || q.severe < p.severe)));
    byArm[arm] = { baseline, curve, pareto, qualifyingPoints: curve.filter(p => p.severe <= 2 && p.recallLoss <= .03) };
  }
  return { heldoutRecords: c.records.heldout.length, windowsSeconds: 1.5, byArm,
    scoring: 'segment median cosine against ref3; energy retained support rescored with frozen ownership labels and pilot-metrics; duty is unchanged sunk TSE compute',
    selection: 'no threshold selected or locked; B2 qualifying points are diagnostic feasibility only' };
}
export function classifyWindow(label, start, end) {
  const span = [[start, end]], t = seconds(intersection(span, label.target)), n = seconds(intersection(span, label.nonTarget));
  const both = seconds(intersection(intersection(span, label.target), label.nonTarget));
  if (both > 0) return 'overlap';
  if (t > 0 && n === 0) return 'soloTarget';
  if (n > 0 && t === 0) return 'soloNonTarget';
  return 'excluded'; // silence or sequential/mixed ownership, never classified by cosine
}
function contaminationMeasurement(c) {
  const values = { soloTarget: [], soloNonTarget: [], overlap: [] }, purity = [];
  let excluded = 0, targetClusters = 0, ambiguousSeconds = 0, unlabelledClusters = 0;
  for (const record of c.records.heldout) {
    const source = c.ctx.inferences.heldout.records.find(r => r.id === record.id), label = c.labelFor(record.id);
    const windows = source.windows.filter(w => w.windowSeconds === 1.5);
    const clustered = clusterWindows(windows, [c.ctx.inferences.heldout.references.primary]);
    for (const w of windows) if (w.embedding) {
      const category = classifyWindow(label, w.start, Math.min(w.start + 1.5, record.durationSamples / 16000));
      if (category === 'excluded') excluded++; else values[category].push(cosine(w.embedding, c.ctx.inferences.heldout.references.primary));
    }
    for (const [i, cluster] of clustered.clusters.entries()) if (cluster.targetScore >= c.ctx.activityLock.payload.policy.threshold) {
      targetClusters++;
      const support = windows.filter((w, j) => clustered.assignments[j] === i).map(w => [w.start, w.end]);
      const t = seconds(intersection(support, exclusive(label.target, label.nonTarget)));
      const n = seconds(intersection(support, exclusive(label.nonTarget, label.target)));
      ambiguousSeconds += seconds(intersection(intersection(support, label.target), label.nonTarget));
      if (t + n) purity.push(t / (t + n)); else unlabelledClusters++;
    }
  }
  return { classes: Object.fromEntries(Object.entries(values).map(([key, v]) => [key, distribution(v)])), excludedWindows: excluded,
    targetClusters, labelledClusterPurity: distribution(purity), unlabelledClusters, ambiguousSeconds,
    convention: 'frozen placement-derived energy ownership, original cached 1.5s input windows; purity from assigned 0.1s bins with exclusive labels; simultaneous overlap excluded from purity denominator' };
}
export function assemble(c, data) {
  const ref = c.ctx.inferences.calibration.references.primary;
  const scores = data.reading.result.vectors.map(v => cosine(v, ref));
  const overlap = overlapMeasurement(c), drift = driftMeasurement(c, data.plan, scores), svGate = curveMeasurement(c, data.plan, scores);
  const contamination = contaminationMeasurement(c);
  const overlapWeak = overlap.p3.recall < .5;
  const driftHigh = ARMS.some(arm => drift.byArm[arm].inputMinusOutputMedian > .15);
  const gateFeasible = svGate.byArm.B2.qualifyingPoints.length > 0;
  const l1 = gateFeasible; // drift alone is not evidence that a stricter gate can help
  const decision = { overlapRecallBelowHalf: overlapWeak, medianDriftAbovePoint15: driftHigh, b2GateMeetsSevereRecallBudget: gateFeasible,
    conclusion: l1 && overlapWeak ? 'go-both' : l1 ? 'go-L1' : overlapWeak ? 'go-L2' : '都不足以解释' };
  return { schema: 'cascade-offline-diagnosis@1', exposure: 'heldout-exposed-diagnostic',
    thresholdPolicy: { overlapRecallBelow: .5, medianDriftAbove: .15, severeAtMost: 2, recallLossAtMost: .03,
      tauMin: .15, tauMax: .70, tauStep: .01, tauMayBeLocked: false, lockRequires: 'calibration-only-v3-EOT-or-future-Chinese-material' },
    bindings: { ...c.bindings, privateReadingsSha256: data.readingSha256 },
    execution: { newTseCalls: 0, svCalls: data.plan.jobs.length, provider: 'cpu', threads: 1 },
    measurements: { overlap, drift, svGate, contamination }, decision,
    limitations: ['heldout already exposed by T2; no generalization claim or threshold lock',
      'placement occupancy is not human speech overlap; energy ownership is a proxy',
      'zero-padded short segments can shift CAM++ scores; no new TSE inference',
      'small nonindependent corpus; no population confidence interval'] };
}
// Every field has a position-specific shape; arrays exist only at declared list sites.
const numberField = v => typeof v === 'number' && Number.isFinite(v);
const countField = v => Number.isSafeInteger(v) && v >= 0;
const booleanField = v => typeof v === 'boolean';
const textField = v => typeof v === 'string' && v.length <= 1000 && !/\/home\/|\/data\/|\.wav|PRIVATE_SENTINEL/.test(v);
const hashField = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const literalField = expected => v => v === expected;
const nullableField = validate => v => v === null || validate(v);
const listField = (validate, min, max = min) => v => Array.isArray(v) && v.length >= min && v.length <= max &&
  Array.from(v).every(validate);
const objectField = fields => v => v !== null && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length === Object.keys(fields).length && Object.entries(fields).every(([key, validate]) =>
    Object.hasOwn(v, key) && validate(v[key]));
const numbers = keys => Object.fromEntries(keys.split(' ').map(k => [k, numberField]));
const counts = keys => Object.fromEntries(keys.split(' ').map(k => [k, countField]));
const armsField = validate => objectField(Object.fromEntries(ARMS.map(arm => [arm, validate])));
const distributionField = objectField({ count: countField,
  ...Object.fromEntries('min p10 median p90 max'.split(' ').map(k => [k, nullableField(numberField)])) });
const gateFields = { ...numbers('recall targetSeconds targetKeptSeconds falseKeepSeconds duty'), ...counts('falseKeepEvents severe') };
const curvePointField = objectField({ ...gateFields, ...numbers('tau recallLoss') });
const PUBLIC_SCHEMA = objectField({
  schema: literalField('cascade-offline-diagnosis@1'), exposure: literalField('heldout-exposed-diagnostic'),
  thresholdPolicy: objectField({ overlapRecallBelow: literalField(.5), medianDriftAbove: literalField(.15),
    severeAtMost: literalField(2), recallLossAtMost: literalField(.03), tauMin: literalField(.15),
    tauMax: literalField(.70), tauStep: literalField(.01), tauMayBeLocked: literalField(false),
    lockRequires: literalField('calibration-only-v3-EOT-or-future-Chinese-material') }),
  bindings: objectField({ ...Object.fromEntries(('cascadeStableSha256 cacheSha256 corpusSha256 inputPredictionSha256 '+
    'referenceSha256 svModelSha256 programSha256 privateReadingsSha256').split(' ').map(k => [k, hashField])), windowConvention: textField }),
  execution: objectField({ newTseCalls: literalField(0), svCalls: countField, provider: literalField('cpu'), threads: literalField(1) }),
  measurements: objectField({
    overlap: objectField({ sevenClassCounts: listField(countField, 7),
      ...counts('nativeFrames validNativeFrames paddingFramesExcluded'), ...numbers('nativeOverlapRate sampleOverlapRate'),
      sampleCounts: objectField(counts('silence solo overlap unknown')),
      p3: objectField({ ...counts('records tp fp fn tn'), recall: numberField, precision: nullableField(numberField) }), truth: textField }),
    drift: objectField({ calibrationP0Records: countField, input: distributionField,
      byArm: armsField(objectField({ output: distributionField, inputMinusOutputMedian: numberField,
        pairedInputMinusOutput: distributionField })), convention: textField }),
    svGate: objectField({ heldoutRecords: countField, windowsSeconds: literalField(1.5),
      byArm: armsField(objectField({ baseline: objectField(gateFields), curve: listField(curvePointField, TAUS.length),
        pareto: listField(curvePointField, 0, TAUS.length), qualifyingPoints: listField(curvePointField, 0, TAUS.length) })),
      scoring: textField, selection: textField }),
    contamination: objectField({ classes: objectField({ soloTarget: distributionField, soloNonTarget: distributionField, overlap: distributionField }),
      ...counts('excludedWindows targetClusters unlabelledClusters'), labelledClusterPurity: distributionField,
      ambiguousSeconds: numberField, convention: textField }),
  }),
  decision: objectField({ overlapRecallBelowHalf: booleanField, medianDriftAbovePoint15: booleanField,
    b2GateMeetsSevereRecallBudget: booleanField, conclusion: v => ['go-L1', 'go-L2', 'go-both', '都不足以解释'].includes(v) }),
  limitations: listField(textField, 4),
});
export function assertPublic(r) {
  if (!PUBLIC_SCHEMA(r)) fail('offline-public-schema');
}
export async function diagnose({ privateOut = process.env.WESEP_CASCADE_PRIVATE || defaultPrivateOut(), out = resolve(ROOT, PUBLIC),
  dryRun = false, calibrationSplit = 'calibration' } = {}) {
  if (calibrationSplit !== 'calibration') fail('offline-exposed-heldout-calibration');
  if (!dryRun && resolve(out) !== resolve(ROOT, PUBLIC)) fail('offline-public-destination');
  const c = await context(privateOut), data = await loadReadings(c, { create: !dryRun });
  const report = assemble(c, data); assertPublic(report);
  if (!dryRun) {
    const p = resolve(out), st = await lstat(p).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
    if (st && (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1)) fail('offline-public-alias');
    await mkdir(dirname(p), { recursive: true });
    const tmp = `${p}.${randomUUID()}.tmp`;
    try { await writeFile(tmp, JSON.stringify(report, null, 2) + '\n', { mode: 0o600, flag: 'wx' }); await rename(tmp, p); }
    finally { await unlink(tmp).catch(() => {}); }
  }
  return report;
}
const ALLOWED = ['tools/experiments/cascade/diagnose-offline.mjs', 'tools/experiments/cascade/check-offline-diagnosis.mjs',
  'test/cascade-offline-diagnosis.test.ts', PUBLIC, 'docs/experiments/cascade-offline-diagnosis.md', 'tasks/gap-cascade-offline-diagnosis.md'];
export async function checkScope(injected) {
  let entries = injected;
  if (!entries) {
    const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    if (git('branch', '--show-current').trim() !== 'task/gap-cascade-offline-diagnosis') return { ok: true, evaluated: false };
    const base = git('merge-base', 'develop', 'HEAD').trim();
    const names = [...new Set([...git('diff', '--name-only', '-z', base).split('\0'), ...git('ls-files', '--others', '--exclude-standard', '-z').split('\0')].filter(Boolean))];
    entries = await Promise.all(names.map(async path => ({ path, bytes: await readFile(resolve(ROOT, path), 'utf8') })));
  }
  const violations = [];
  for (const e of entries) {
    if (!ALLOWED.includes(e.path)) violations.push('scope');
    if (/\.(wav|mp3|m4a|f32|npz|onnx)$/i.test(e.path)) violations.push('private-media');
    if (e.path === PUBLIC) try { assertPublic(JSON.parse(e.bytes)); } catch { violations.push('public-payload'); }
  }
  return { ok: !violations.length, evaluated: true, violations, checkedFiles: entries.length };
}
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { all: { type: 'boolean' }, 'private-out': { type: 'string' }, out: { type: 'string' } } });
    if (!v.all) fail('offline-arguments');
    const r = await diagnose({ privateOut: v['private-out'] || process.env.WESEP_CASCADE_PRIVATE || defaultPrivateOut(), out: v.out || resolve(ROOT, PUBLIC) });
    process.stdout.write(JSON.stringify({ ok: true, measurements: Object.keys(r.measurements), conclusion: r.decision.conclusion }) + '\n'); return 0;
  } catch (e) { process.stderr.write(`CAUSE=${e.causeCode || 'cascade-offline-input'}\n`); return 1; }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
