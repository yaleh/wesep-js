// Additive offline measurement. Input energy, never detector predictions, defines support.
import { readFile, readdir, lstat, realpath, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { decodePcm16 } from '../continuous/pilot-contract.mjs';
import { activityGates, decodeOverlap, makeRoutes, routeAudio, readWav, wavBytes } from './real-detectors.mjs';
import { validateInference } from '../continuous/run-activity-gates.mjs';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/long-target-probe.json';
export const SCOPE = '本报告不回答重叠/分离问题；只测长目标交付、丢失与计算负担。';
export const LIMITATIONS = Object.freeze([
  'Owner self-reports these as their recordings. Whole-file target ownership is assumed, not independently verified.',
  'Any other person in a selected file is miscounted as target. No VAD, SV or clustering output supplies truth.',
  '20ms RMS>=0.01 is an energy proxy, not intelligibility, identity, exact-nonzero physical delivery or human frame truth.',
  'Gaps <=0.5s join runs for length and bucketing only; silent gap samples never increase targetSeconds.',
  '本池最多只有 2 个 ≥20 s 连续段样本，"目标连续说 30 s 以上"在这个语料里无法测量。',
  'Buckets disclose n. No bucket with n<3 may independently support population inference; all readings remain descriptive.',
  'File duration >=20s is the eligibility floor, not continuous-run support; content SHA deduplication precedes longest-run selection.',
  'Whole-file active-time rates are descriptive; one exposed owner pool is not independent population support.',
  'tseDuty is routed samples / file samples. tseContextDuty separately counts full padded model blocks / file samples.',
  'Timing is offline CPU wall time, not measured streaming latency. No conclusion beyond long-target delivery.',
]);
export const CONVENTIONS = Object.freeze({ sampleRate: 16000, frameSamples: 320, rmsThreshold: .01,
  joinGapSamples: 8000, minimumFileSamples: 320000, maximumSelectedSamples: 9600000,
  selection: 'eligible file duration>=20s; content SHA256 dedup; descending longest run then SHA256; all >=20s runs mandatory, then prefix within 600s',
  target: 'input-energy-active samples only; run length includes bridged <=0.5s pauses',
  delivery: 'output 20ms RMS>=0.01 intersect input-energy-active support; whole file, not only its longest run',
  duty: 'routedSamples/fileSamples; context separately includes padded 2s model blocks', threads: 1, provider: 'cpu' });
export const PRESERVED = ['evidence/cascade/real-cascade-evaluation.json', 'evidence/cascade/cascade-v2-evaluation.json',
  'evidence/cascade/recall-physical-delivery.json', 'evidence/cascade/activity-root-reader-derivation.json'];
export const IMPLEMENTATION = ['tools/experiments/cascade/long-target-probe.mjs',
  'tools/experiments/cascade/run-long-target-probe.mjs', 'tools/experiments/cascade/check-long-target-probe.mjs'];
export const fail = cause => { throw new Error(`CAUSE=long-target-${cause}`); };
export const same = (a, b, cause) => { if (!isDeepStrictEqual(a, b)) fail(cause); };
export const json = async p => JSON.parse(await readFile(p, 'utf8'));
export const hashes = async paths => Object.fromEntries(await Promise.all(paths.map(async p => [p, sha256(await readFile(resolve(ROOT, p)))])));
export async function sealedBindings() {
  const { codeBindings } = await import('./cascade-v2.mjs');
  const reader = (await json(resolve(ROOT, 'evidence/cascade/activity-root-reader-derivation.json'))).reader.implementation;
  same(await hashes(Object.keys(reader)), reader, 'sealed-reader-drift');
  // Snapshot the current producer file set, not a new authorization to reinterpret an
  // older report's historical pin (its report-only checker has its own provenance).
  return { ...reader, ...await codeBindings() };
}
export const put = (p, value) => writeFile(p, JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
const integer = n => Number.isSafeInteger(n) && n >= 0;
const hash = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
function validAudio(x) {
  if (!(x instanceof Float32Array) || !x.length || !x.every(Number.isFinite)) fail('samples');
}
export function activeFrames(x) {
  validAudio(x);
  const spans = [];
  for (let a = 0; a < x.length; a += 320) {
    const b = Math.min(a + 320, x.length); let e = 0;
    for (let i = a; i < b; i++) e += x[i] ** 2;
    if (Math.sqrt(e / (b - a)) >= .01) spans.push([a, b]);
  }
  return spans;
}
export function targetSupport(input) {
  const spans = activeFrames(input), runs = [];
  for (const [a, b] of spans) {
    if (runs.length && a - runs.at(-1)[1] <= 8000) runs.at(-1)[1] = b;
    else runs.push([a, b]);
  }
  const targetSamples = spans.reduce((n, [a, b]) => n + b - a, 0);
  return { spans, runs, targetSamples, targetSeconds: targetSamples / 16000,
    longestTargetRunSeconds: runs.reduce((n, [a, b]) => Math.max(n, b - a), 0) / 16000 };
}
export function deliveryMetrics(input, output, routedSamples, contextSamples = 0, modelCalls = 0, wallSeconds = 0) {
  validAudio(output);
  if (input.length !== output.length || !integer(routedSamples) || routedSamples > input.length ||
      !integer(contextSamples) || !integer(modelCalls) || !Number.isFinite(wallSeconds) || wallSeconds < 0) fail('measurement');
  const t = targetSupport(input), kept = new Set(activeFrames(output).map(([a]) => a));
  const deliveredSamples = t.spans.reduce((n, [a, b]) => n + (kept.has(a) ? b - a : 0), 0);
  return { fileSamples: input.length, targetSamples: t.targetSamples, deliveredSamples, droppedSamples: t.targetSamples - deliveredSamples,
    longestTargetRunSeconds: t.longestTargetRunSeconds, targetSeconds: t.targetSeconds, deliveredSeconds: deliveredSamples / 16000,
    droppedSeconds: (t.targetSamples - deliveredSamples) / 16000, deliveryRate: t.targetSamples ? deliveredSamples / t.targetSamples : null,
    routedSamples, tseDuty: routedSamples / input.length, contextSamples, tseContextDuty: contextSamples / input.length, modelCalls, wallSeconds };
}
export const BINS = ['>=20s', '8-12s', '<8s'];
export function bucket(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) fail('bucket');
  if (seconds >= 20) return '>=20s';
  if (seconds > 12) fail('unsupported-12-to-20s-bucket');
  return seconds >= 8 ? '8-12s' : '<8s';
}
const selectionOrder = (a, b) => b.longestTargetRunSeconds - a.longestTargetRunSeconds || a.sha256.localeCompare(b.sha256) || a.path.localeCompare(b.path);
export function summarize(rows) {
  const sum = k => rows.reduce((n, r) => n + r[k], 0), file = sum('fileSamples'), target = sum('targetSamples');
  return { n: rows.length, populationInferenceAllowed: false, listeningSeconds: file / 16000, targetSeconds: target / 16000,
    deliveredSeconds: sum('deliveredSamples') / 16000, droppedSeconds: sum('droppedSamples') / 16000,
    deliveryRate: target ? sum('deliveredSamples') / target : null, tseDuty: file ? sum('routedSamples') / file : null,
    tseContextDuty: file ? sum('contextSamples') / file : null, modelCalls: sum('modelCalls'), wallSeconds: sum('wallSeconds') };
}
export async function selectFiles(pool) {
  const base = await realpath(pool), found = [];
  // Do not inspect transcript sidecars or use SV to select ownership. No recursion/symlinks.
  for (const name of (await readdir(base)).sort()) {
    if (!name.toLowerCase().endsWith('.wav')) continue;
    const path = resolve(base, name), st = await lstat(path);
    if (!st.isFile() || st.isSymbolicLink()) fail('pool-file');
    const raw = await readFile(path), input = Float32Array.from(decodePcm16(raw));
    if (input.length < CONVENTIONS.minimumFileSamples) continue;
    found.push({ path, sha256: sha256(raw), frames: input.length, seconds: input.length / 16000,
      longestTargetRunSeconds: targetSupport(input).longestTargetRunSeconds });
  }
  const unique = [...new Map(found.map(r => [r.sha256, r])).values()].sort(selectionOrder);
  const mandatory = unique.filter(r => r.longestTargetRunSeconds >= 20);
  if (mandatory.reduce((n, r) => n + r.frames, 0) > CONVENTIONS.maximumSelectedSamples) fail('mandatory-budget');
  const records = []; let totalSamples = 0;
  for (const r of unique) {
    if (totalSamples + r.frames > CONVENTIONS.maximumSelectedSamples) break;
    bucket(r.longestTargetRunSeconds);
    totalSamples += r.frames; records.push({ id: `file-${String(records.length + 1).padStart(3, '0')}`, ...r });
  }
  if (!records.length) fail('empty-selection');
  return { schema: 'long-target-selection@1', status: 'selected', conventions: CONVENTIONS,
    totalSamples, totalSeconds: totalSamples / 16000, records };
}
export function validateSelection(s) {
  if (s?.schema !== 'long-target-selection@1' || s.status !== 'selected' || !Array.isArray(s.records) || !s.records.length) fail('selection');
  same(s.conventions, CONVENTIONS, 'selection-conventions');
  let total = 0; const seen = new Set();
  for (const [i, r] of s.records.entries()) {
    if (r.id !== `file-${String(i + 1).padStart(3, '0')}` || !hash(r.sha256) || seen.has(r.sha256) ||
        typeof r.path !== 'string' || !r.path.startsWith('/') || !integer(r.frames) || r.frames < 320000 || r.seconds !== r.frames / 16000 ||
        !Number.isFinite(r.longestTargetRunSeconds) || r.longestTargetRunSeconds < 0 || r.longestTargetRunSeconds > r.seconds ||
        (i > 0 && selectionOrder(s.records[i - 1], r) > 0)) fail('selection');
    bucket(r.longestTargetRunSeconds); seen.add(r.sha256); total += r.frames;
  }
  if (total > 9600000 || total !== s.totalSamples || s.totalSeconds !== total / 16000) fail('selection-budget');
}
export async function selectedInput(r) {
  const st = await lstat(r.path); if (!st.isFile() || st.isSymbolicLink()) fail('input');
  const raw = await readFile(r.path);
  if (sha256(raw) !== r.sha256) fail('input-sha');
  const input = Float32Array.from(decodePcm16(raw));
  if (input.length !== r.frames || targetSupport(input).longestTargetRunSeconds !== r.longestTargetRunSeconds) fail('input-support');
  return input;
}
export function assembleReport(rows, selection, bindings, execution) {
  const groups = BINS.flatMap(bin => ['B0', 'B2'].map(arm => ({ bucket: bin, arm,
    ...summarize(rows.filter(r => r.bucket === bin && r.arm === arm)) })));
  return { schema: 'long-target-probe@1', scope: SCOPE, limitations: LIMITATIONS, conventions: CONVENTIONS,
    selection: { files: selection.records.length, totalSeconds: selection.totalSeconds,
      records: selection.records.map(({ id, sha256, seconds, longestTargetRunSeconds }) => ({ id, sha256, seconds, longestTargetRunSeconds })) },
    bindings, execution, records: rows, groups };
}
function exact(v, keys) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail('public-schema');
  same(Object.keys(v).sort(), [...keys].sort(), 'public-schema');
}
export function assertReport(r) {
  // Deny semantic expansion at any nesting depth, including innocuous-looking extras.
  const walk = v => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) { if (/overlap|separab|separation|重叠|分离/i.test(k)) fail('scope'); walk(x); } }
    else if (typeof v === 'number' && !Number.isFinite(v)) fail('public-schema');
    else if (typeof v === 'string' && /(?:\/home\/|\/data\/|file:\/|PRIVATE_SENTINEL)/.test(v)) fail('privacy');
  };
  walk(r); exact(r, ['schema', 'scope', 'limitations', 'conventions', 'selection', 'bindings', 'execution', 'records', 'groups']);
  if (r.schema !== 'long-target-probe@1' || r.scope !== SCOPE) fail('scope');
  same(r.limitations, LIMITATIONS, 'limitations'); same(r.conventions, CONVENTIONS, 'conventions');
  exact(r.selection, ['files', 'totalSeconds', 'records']);
  if (!integer(r.selection.files) || r.selection.files < 1 || r.selection.files > 30 || !Array.isArray(r.selection.records) ||
      r.selection.files !== r.selection.records.length || !Number.isFinite(r.selection.totalSeconds) || r.selection.totalSeconds > 600) fail('selection');
  let total = 0; const seen = new Set();
  for (const [i, s] of r.selection.records.entries()) {
    exact(s, ['id', 'sha256', 'seconds', 'longestTargetRunSeconds']);
    if (s.id !== `file-${String(i + 1).padStart(3, '0')}` || !hash(s.sha256) || seen.has(s.sha256) || !Number.isFinite(s.seconds) || s.seconds < 20 ||
        !Number.isFinite(s.longestTargetRunSeconds) || s.longestTargetRunSeconds < 0 || s.longestTargetRunSeconds > s.seconds ||
        (i > 0 && selectionOrder(r.selection.records[i - 1], s) > 0)) fail('selection');
    bucket(s.longestTargetRunSeconds); seen.add(s.sha256); total += s.seconds;
  }
  if (Math.abs(total - r.selection.totalSeconds) > 1e-9) fail('selection');
  if (!r.selection.records.some(s => s.longestTargetRunSeconds >= 20)) fail('no-long-run-support');
  exact(r.bindings, ['selectionSha256', 'receiptSha256', 'implementation', 'sealedImplementation', 'preservedBefore', 'preservedAfter']);
  if (!hash(r.bindings.selectionSha256) || !hash(r.bindings.receiptSha256) || !r.bindings.sealedImplementation ||
      Array.isArray(r.bindings.sealedImplementation) || !Object.keys(r.bindings.sealedImplementation).length ||
      !Object.entries(r.bindings.sealedImplementation).every(([p, h]) => /^(src|tools)\/[a-zA-Z0-9/_.-]+$/.test(p) && hash(h))) fail('bindings');
  for (const [key, paths] of [['implementation', IMPLEMENTATION], ['preservedBefore', PRESERVED], ['preservedAfter', PRESERVED]]) {
    exact(r.bindings[key], paths); if (!Object.values(r.bindings[key]).every(hash)) fail('bindings');
  }
  same(r.bindings.preservedBefore, r.bindings.preservedAfter, 'preserved');
  exact(r.execution, ['mode', 'provider', 'threads', 'files', 'detectorWallSeconds', 'totalWallSeconds']);
  if (r.execution.mode !== 'local-inference' || r.execution.provider !== 'cpu' || r.execution.threads !== 1 || r.execution.files !== r.selection.files ||
      ![r.execution.detectorWallSeconds, r.execution.totalWallSeconds].every(v => Number.isFinite(v) && v >= 0) || r.execution.totalWallSeconds < r.execution.detectorWallSeconds) fail('execution');
  if (!Array.isArray(r.records) || r.records.length !== r.selection.files * 2) fail('coverage');
  const keys = Object.keys(deliveryMetrics(new Float32Array([1]), new Float32Array([1]), 0));
  for (const [i, row] of r.records.entries()) {
    exact(row, ['id', 'arm', 'bucket', 'inputSha256', 'outputSha256', ...keys]);
    const s = r.selection.records[Math.floor(i / 2)];
    if (row.id !== s.id || row.arm !== ['B0', 'B2'][i % 2] || row.bucket !== bucket(s.longestTargetRunSeconds) || row.inputSha256 !== s.sha256 || !hash(row.outputSha256)) fail('coverage');
    for (const k of ['fileSamples', 'targetSamples', 'deliveredSamples', 'droppedSamples', 'routedSamples', 'contextSamples', 'modelCalls']) if (!integer(row[k])) fail('measurement');
    if (row.fileSamples !== Math.round(s.seconds * 16000) || row.targetSamples > row.fileSamples || row.routedSamples > row.fileSamples ||
        row.deliveredSamples + row.droppedSamples !== row.targetSamples || row.longestTargetRunSeconds !== s.longestTargetRunSeconds ||
        row.targetSeconds !== row.targetSamples / 16000 || row.deliveredSeconds !== row.deliveredSamples / 16000 || row.droppedSeconds !== row.droppedSamples / 16000 ||
        row.deliveryRate !== (row.targetSamples ? row.deliveredSamples / row.targetSamples : null) || row.tseDuty !== row.routedSamples / row.fileSamples ||
        row.tseContextDuty !== row.contextSamples / row.fileSamples || row.contextSamples !== row.modelCalls * 32000 || !Number.isFinite(row.wallSeconds) || row.wallSeconds < 0) fail('measurement');
  }
  const groups = BINS.flatMap(bin => ['B0', 'B2'].map(arm => ({ bucket: bin, arm, ...summarize(r.records.filter(row => row.bucket === bin && row.arm === arm)) })));
  same(r.groups, groups, 'groups');
}
export function detectorManifest(selection, admitted) {
  const enrollment = ['source-window-source-3', 'source-window-source-4'].map(id => {
    const r = admitted.content.manifest.find(r => r.id === id);
    if (!r || r.split !== 'enrollment') fail('enrollment-manifest');
    return { ...r, asset: resolve(admitted.locations.assetRoot, r.asset) };
  });
  return { content: { manifest: [...enrollment, ...selection.records.map(r => ({ id: r.id, sha256: r.sha256,
    asset: r.path, durationSamples: r.frames, split: 'long-target' }))] }, locations: { assetRoot: '/' } };
}
export async function validateDetectorInputs(selection, stage, segmentation, policy, baselineReferenceRaw) {
  const baseline = await json(resolve(ROOT, PRESERVED[0]));
  const activityRaw = await readFile(resolve(ROOT, 'evidence/continuous/activity-gate-evaluation.json'));
  if (sha256(activityRaw) !== baseline.stable.activityReportSha256) fail('baseline-activity-report');
  const activity = JSON.parse(activityRaw);
  if (typeof baselineReferenceRaw !== 'string' || sha256(baselineReferenceRaw) !== activity.artifactHashes['heldout-inference.json']) fail('baseline-reference-source');
  same(stage.references, JSON.parse(baselineReferenceRaw).references, 'baseline-references');
  same(policy, baseline.stable.activityPolicy, 'baseline-policy');
  const frozen = { content: { manifest: selection.records.map(r => ({ id: r.id, sha256: r.sha256, durationSamples: r.frames, split: 'long-target' })) } };
  validateInference(stage, frozen, 'long-target', [policy.windowSeconds]);
  if (segmentation.split !== 'long-target' || segmentation.execution?.provider !== 'CPUExecutionProvider' || segmentation.execution.threads !== 1) fail('detector-runtime');
  same(segmentation.records.map(r => [r.id, r.inputSha256, r.frames]), selection.records.map(r => [r.id, r.sha256, r.frames]), 'detector-input-bindings');
  for (const r of segmentation.records) decodeOverlap(r);
}
export function routesFor(record, stage, segmentation, policy, frames, arm) {
  const gates = activityGates(stage.records.find(r => r.id === record.id), stage.references, policy, frames / 16000, 'primary');
  return makeRoutes({ frames, arm, gates, overlap: decodeOverlap(segmentation.records.find(r => r.id === record.id)) });
}
export async function checkReport({ reportPath, privateOut }) {
  const report = await json(reportPath); assertReport(report);
  if (!privateOut) fail('private-receipt-required');
  const receiptRaw = await readFile(resolve(privateOut, 'receipt.json')), receipt = JSON.parse(receiptRaw);
  if (sha256(receiptRaw) !== report.bindings.receiptSha256) fail('receipt-sha');
  const selectionRaw = await readFile(resolve(privateOut, 'selection.json')), selection = JSON.parse(selectionRaw);
  if (sha256(selectionRaw) !== report.bindings.selectionSha256 || receipt.selectionSha256 !== report.bindings.selectionSha256) fail('selection-sha');
  validateSelection(selection);
  if (!selection.records.some(s => s.longestTargetRunSeconds >= 20)) fail('no-long-run-support');
  await validateDetectorInputs(selection, receipt.stage, receipt.segmentation, receipt.policy, receipt.baselineReferenceRaw);
  same(await hashes(IMPLEMENTATION), report.bindings.implementation, 'implementation');
  same(await sealedBindings(), report.bindings.sealedImplementation, 'sealed-implementation');
  same(await hashes(PRESERVED), report.bindings.preservedAfter, 'preserved');
  // Reapply routes and recompute every metric from actual input/output PCM; scalar self-consistency is insufficient.
  const rows = [];
  for (const [ordinal, selected] of selection.records.entries()) {
    const input = await selectedInput(selected);
    for (const arm of ['B0', 'B2']) {
      const rec = receipt.records[ordinal * 2 + (arm === 'B2' ? 1 : 0)];
      if (rec.id !== selected.id || rec.arm !== arm) fail('receipt-coverage');
      const routes = routesFor(selected, receipt.stage, receipt.segmentation, receipt.policy, input.length, arm);
      let index = 0;
      const replay = await routeAudio(input, routes, async () => {
        const block = rec.blocks[index++];
        if (!block || !/^[a-z0-9-]+\.wav$/.test(block.file)) fail('block');
        const raw = await readFile(resolve(privateOut, block.file));
        if (sha256(raw) !== block.sha256) fail('block-sha'); return readWav(raw);
      });
      if (index !== rec.blocks.length || !/^[a-z0-9-]+\.wav$/.test(rec.file)) fail('receipt');
      const raw = await readFile(resolve(privateOut, rec.file));
      same(raw, wavBytes(replay.audio), 'output-route-replay');
      rows.push({ id: selected.id, arm, bucket: bucket(selected.longestTargetRunSeconds), inputSha256: selected.sha256,
        outputSha256: sha256(raw), ...deliveryMetrics(input, readWav(raw), replay.routedSamples, replay.contextSamples, replay.modelCalls, rec.wallSeconds) });
    }
  }
  if (receipt.records.length !== rows.length) fail('receipt-coverage');
  const actual = assembleReport(rows, selection, report.bindings, receipt.execution);
  same(report, actual, 'rederivation'); return { ok: true, files: selection.records.length, newInferenceCalls: 0 };
}
