// Additive, model-free derivation. Never change a sealed producer or reader map.
import { readFile, writeFile, rename, unlink, lstat, realpath } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { readWav } from './real-detectors.mjs';
import { checkRealCascade } from './check-real-cascade.mjs';
import { admit, inputRecord, defaultPrivateOut } from './run-real-cascade.mjs';
import { placementTruth } from './cascade-v2.mjs';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/recall-physical-delivery.json';
const PRESERVED = ['evidence/cascade/real-cascade-evaluation.json', 'evidence/cascade/cascade-v2-evaluation.json'];
const NEW_MODULES = ['tools/experiments/cascade/recall-physical.mjs', 'tools/experiments/cascade/check-recall-physical-delivery.mjs'];
// Read-only dependency pin: placementTruth is not in the baseline verifier's map.
const IMPLEMENTATION = [...NEW_MODULES, 'tools/experiments/cascade/cascade-v2.mjs'];
const ALLOWED = [...NEW_MODULES, PUBLIC, 'test/cascade-recall-physical.test.ts',
  'docs/experiments/cascade-recall-physical.md', 'tasks/gap-cascade-recall-physical-delivery.md'];
const RATE = 16000;
const fail = cause => { throw new Error(`CAUSE=recall-physical-${cause}`); };
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const hashes = async paths => Object.fromEntries(await Promise.all(paths.map(async p => [p, sha256(await readFile(resolve(ROOT, p)))])));
export const CONVENTIONS = Object.freeze({
  sampleRate: RATE,
  physical: 'exact nonzero output on target support with exact-zero input samples excluded from the denominator; not speaker identity or audibility',
  digitalSilence: 'input PCM === 0 on target support; excluded and counted, never a dropped target sample',
  intervals: 'half-open seconds, round endpoints to integer samples, union before counting',
  historicalTruth: 'immutable pilot-energy-ownership@1 support; historical RMS uses original denominator, physical excludes counted input-silent samples',
  placementTruth: 'exact-placement-ownership@1; separate placement column, never substituted for historical GT',
  targetRoutedSeconds: 'compatibility name requested by task: historical output 20ms RMS>=0.01 kept seconds, NOT a route-declaration measurement',
  actualTargetRoutedSeconds: 'target support intersect frozen solo OR tse routes, excluding input digital silence',
  scoringGapSeconds: 'targetDeliveredSeconds minus targetRoutedSeconds; signed, not clamped',
  overlapUnavailable: 'target-absent, input-digital-silence, no-interferer, no-GT-overlap or overlap-input-digital-silence => overlap recall null with reason; historical denominator remains independent',
  comparison: 'future arms use placement.targetDeliveredRecall with identical input and placement support; historical reconciliation uses top-level physical column on frozen historical GT',
});
function samples(v, length) {
  if (!(v instanceof Float32Array) || !v.length || (length !== undefined && v.length !== length) || !v.every(Number.isFinite)) fail('samples');
}
function mask(intervals, frames) {
  if (!Array.isArray(intervals)) fail('interval');
  const m = new Uint8Array(frames);
  for (const r of intervals) {
    if (!Array.isArray(r) || r.length !== 2 || !r.every(Number.isFinite) || r[0] < 0 || r[1] <= r[0] || r[1] > frames / RATE) fail('interval');
    m.fill(1, Math.round(r[0] * RATE), Math.round(r[1] * RATE));
  }
  return m;
}
export function physicalDelivery({ input, output, targetIntervals, nonTargetIntervals, targetRoutedSeconds, routedIntervals = [] }) {
  samples(input); samples(output, input.length);
  if (!Number.isFinite(targetRoutedSeconds) || targetRoutedSeconds < 0 || targetRoutedSeconds > input.length / RATE + 1e-9) fail('reported-seconds');
  const target = mask(targetIntervals, input.length), other = mask(nonTargetIntervals, input.length), route = mask(routedIntervals, input.length);
  let referenceTargetSamples = 0, inputSilentTargetSamples = 0, targetDeliveredSamples = 0, actualTargetRoutedSamples = 0;
  let otherSamples = 0, referenceOverlapTargetSamples = 0, overlapTargetSamples = 0, overlapTargetDeliveredSamples = 0;
  for (let i = 0; i < input.length; i++) {
    otherSamples += other[i];
    if (!target[i]) continue;
    referenceTargetSamples++;
    if (other[i]) referenceOverlapTargetSamples++;
    if (input[i] === 0) { inputSilentTargetSamples++; continue; }
    if (output[i] !== 0) targetDeliveredSamples++;
    if (route[i]) actualTargetRoutedSamples++;
    if (other[i]) { overlapTargetSamples++; if (output[i] !== 0) overlapTargetDeliveredSamples++; }
  }
  const targetSamples = referenceTargetSamples - inputSilentTargetSamples, targetDroppedSamples = targetSamples - targetDeliveredSamples;
  const targetDeliveredSeconds = targetDeliveredSamples / RATE;
  const overlapExclusionReason = !referenceTargetSamples ? 'target-absent' : !targetSamples ? 'input-digital-silence' :
    !otherSamples ? 'no-interferer' : !referenceOverlapTargetSamples ? 'no-GT-overlap' :
      !overlapTargetSamples ? 'overlap-input-digital-silence' : null;
  return { referenceTargetSamples, inputSilentTargetSamples, targetSamples, targetSeconds: targetSamples / RATE,
    targetDeliveredSamples, targetDeliveredSeconds, targetDroppedSamples, targetDroppedSeconds: targetDroppedSamples / RATE,
    targetDeliveredRecall: targetSamples ? targetDeliveredSamples / targetSamples : null,
    targetRoutedSeconds, reportedTargetRecall: referenceTargetSamples ? targetRoutedSeconds / (referenceTargetSamples / RATE) : null,
    scoringGapSeconds: targetDeliveredSeconds - targetRoutedSeconds, actualTargetRoutedSeconds: actualTargetRoutedSamples / RATE,
    referenceOverlapTargetSamples, overlapTargetSamples, overlapTargetDeliveredSamples, overlapTargetDroppedSeconds: (overlapTargetSamples - overlapTargetDeliveredSamples) / RATE,
    overlapTargetDeliveredRecall: overlapExclusionReason === null ? overlapTargetDeliveredSamples / overlapTargetSamples : null,
    overlapExclusionReason };
}
function rmsSeconds(output, intervals) {
  const t = mask(intervals, output.length); let kept = 0;
  for (let a = 0; a < output.length; a += 320) {
    const b = Math.min(a + 320, output.length); let e = 0;
    for (let i = a; i < b; i++) e += output[i] ** 2;
    if (Math.sqrt(e / (b - a)) >= .01) for (let i = a; i < b; i++) kept += t[i];
  }
  return kept / RATE;
}
const NAMED = ['overlap-snr--5', 'overlap-snr-0', 'source-window-source-2', 'constructed-B-then-C'];
function findings(records) {
  const rows = NAMED.map(recordId => {
    const get = arm => records.find(r => r.recordId === recordId && r.referenceRole === 'primary' && r.arm === arm);
    const a = get('B0'), b = get('B2'); if (!a || !b) fail('named-coverage');
    return { recordId, b0ReportedRecall: a.reportedTargetRecall, b0PhysicalRecall: a.targetDeliveredRecall,
      b0ScoringGapSeconds: a.scoringGapSeconds, b2ReportedRecall: b.reportedTargetRecall,
      b2PhysicalRecall: b.targetDeliveredRecall, b2ScoringGapSeconds: b.scoringGapSeconds,
      b2GapPercentagePoints: 100 * (b.targetDeliveredRecall - b.reportedTargetRecall) };
  });
  return { rows, b2WithinOnePercentagePoint: rows.every(r => Math.abs(r.b2GapPercentagePoints) <= 1),
    maxAbsoluteB2GapPercentagePoints: Math.max(...rows.map(r => Math.abs(r.b2GapPercentagePoints))),
    acceptanceStatus: 'owner-adjudication-required-no-threshold-change' };
}
export async function deriveReport({ privateOut = defaultPrivateOut() } = {}) {
  const before = await hashes(PRESERVED), implementation = await hashes(IMPLEMENTATION);
  const baselinePath = resolve(ROOT, PRESERVED[0]);
  // This existing verifier admits the source/model package and verifies all cached
  // routes, canonical WAVs, historical metrics and producer bindings without inference.
  await checkRealCascade({ reportPath: baselinePath, privateOut });
  const baseline = await json(baselinePath), invocation = await json(resolve(privateOut, 'invocation.json'));
  const ctx = await admit({ ...invocation.options, activityReport: resolve(ROOT, invocation.options.activityReport) });
  const content = ctx.source.frozen.content, records = [];
  for (const split of ['calibration', 'heldout']) {
    const cache = await json(resolve(privateOut, `${split}-outputs.json`));
    for (const [ordinal, record] of content.manifest.filter(r => r.split === split).entries()) {
      const input = await inputRecord(ctx.source, record), label = content.labels.find(l => l.recordId === record.id);
      const recipe = content.recipes.find(r => r.id === record.id), truth = placementTruth(recipe, content.selection);
      const placementTarget = truth.target.map(([a, b]) => [a / RATE, b / RATE]);
      const placementOther = truth.nonTarget.map(([a, b]) => [a / RATE, b / RATE]);
      for (const referenceRole of ['primary', 'sensitivity']) for (const arm of ['B0', 'B1', 'B2']) {
        const matches = r => r.recordOrdinal === ordinal && r.referenceRole === referenceRole && r.arm === arm;
        const receipt = cache.receipts.find(matches), historical = cache.rows.find(matches);
        if (!receipt || !historical || receipt.file !== `${split}-${referenceRole}-${ordinal}-${arm}.wav`) fail('receipt');
        const raw = await readFile(resolve(privateOut, receipt.file));
        if (sha256(raw) !== receipt.canonicalWavSha256 || sha256(raw) !== baseline.cacheHashes[receipt.file]) fail('canonical-hash');
        const output = readWav(raw), routedIntervals = [...receipt.routes.solo, ...receipt.routes.tse];
        const metric = physicalDelivery({ input, output, targetIntervals: label.target, nonTargetIntervals: label.nonTarget,
          targetRoutedSeconds: historical.metrics.support.targetKeptSeconds, routedIntervals });
        if (Math.abs(rmsSeconds(output, label.target) - metric.targetRoutedSeconds) > 1e-9) fail('historical-rms');
        const placement = physicalDelivery({ input, output, targetIntervals: placementTarget, nonTargetIntervals: placementOther,
          targetRoutedSeconds: rmsSeconds(output, placementTarget), routedIntervals });
        records.push({ recordId: record.id, split, referenceRole, arm, canonicalWavSha256: sha256(raw), ...metric, placement });
      }
    }
  }
  const after = await hashes(PRESERVED);
  if (!isDeepStrictEqual(before, after)) fail('preserved-report-mutated');
  if (!isDeepStrictEqual(implementation, await hashes(IMPLEMENTATION))) fail('implementation-drift');
  return { schema: 'cascade-recall-physical-delivery@1', execution: { mode: 'offline-canonical-recompute', newInferenceCalls: 0 },
    conventions: CONVENTIONS, bindings: { preservedBefore: before, preservedAfter: after, implementation,
      corpusContentSha256: ctx.source.frozen.contentSha256, canonicalCacheSha256: sha256(JSON.stringify(baseline.cacheHashes)) },
    acceptanceReadings: findings(records), records };
}
// Closed aggregate schema, so the public artifact cannot become a private payload index.
function exact(v, keys) { return v && typeof v === 'object' && !Array.isArray(v) && isDeepStrictEqual(Object.keys(v).sort(), [...keys].sort()); }
const hash = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const prototype = physicalDelivery({ input: new Float32Array([1]), output: new Float32Array([1]), targetIntervals: [], nonTargetIntervals: [], targetRoutedSeconds: 0 });
const metricKeys = Object.keys(prototype);
export function assertReport(r) {
  const bad = () => fail('public-schema');
  if (!exact(r, ['schema', 'execution', 'conventions', 'bindings', 'acceptanceReadings', 'records']) || r.schema !== 'cascade-recall-physical-delivery@1' ||
      !isDeepStrictEqual(r.execution, { mode: 'offline-canonical-recompute', newInferenceCalls: 0 }) || !isDeepStrictEqual(r.conventions, CONVENTIONS)) bad();
  const b = r.bindings;
  if (!exact(b, ['preservedBefore', 'preservedAfter', 'implementation', 'corpusContentSha256', 'canonicalCacheSha256']) ||
      !exact(b.preservedBefore, PRESERVED) || !exact(b.preservedAfter, PRESERVED) || !exact(b.implementation, IMPLEMENTATION) ||
      ![...Object.values(b.preservedBefore), ...Object.values(b.preservedAfter), ...Object.values(b.implementation), b.corpusContentSha256, b.canonicalCacheSha256].every(hash) ||
      !isDeepStrictEqual(b.preservedBefore, b.preservedAfter) || !Array.isArray(r.records) || !r.records.length || r.records.length > 1000) bad();
  const seen = new Set();
  for (const row of r.records) {
    if (!exact(row, ['recordId', 'split', 'referenceRole', 'arm', 'canonicalWavSha256', ...metricKeys, 'placement']) ||
        !/^[a-zA-Z0-9-]{1,80}$/.test(row.recordId) || !['calibration', 'heldout'].includes(row.split) ||
        !['primary', 'sensitivity'].includes(row.referenceRole) || !['B0', 'B1', 'B2'].includes(row.arm) || !hash(row.canonicalWavSha256) || !exact(row.placement, metricKeys)) bad();
    const key = [row.recordId, row.split, row.referenceRole, row.arm].join(':'); if (seen.has(key)) bad(); seen.add(key);
    for (const m of [row, row.placement]) for (const k of metricKeys) {
      const v = m[k];
      if (k === 'overlapExclusionReason') { if (![null, 'target-absent', 'input-digital-silence', 'no-interferer', 'no-GT-overlap', 'overlap-input-digital-silence'].includes(v)) bad(); }
      else if (v === null) { if (!['targetDeliveredRecall', 'reportedTargetRecall', 'overlapTargetDeliveredRecall'].includes(k)) bad(); }
      else if (typeof v !== 'number' || !Number.isFinite(v) || (k !== 'scoringGapSeconds' && v < 0) || (k.endsWith('Samples') && !Number.isSafeInteger(v))) bad();
    }
  }
  if (!isDeepStrictEqual(r.acceptanceReadings, findings(r.records))) bad();
}
export async function checkReport({ reportPath, privateOut = defaultPrivateOut() }) {
  const report = await json(reportPath); assertReport(report);
  const actual = await deriveReport({ privateOut });
  if (!isDeepStrictEqual(report, actual)) fail('rederivation');
  return { ok: true, records: report.records.length, newInferenceCalls: 0,
    b2WithinOnePercentagePoint: report.acceptanceReadings.b2WithinOnePercentagePoint,
    maxAbsoluteB2GapPercentagePoints: report.acceptanceReadings.maxAbsoluteB2GapPercentagePoints };
}
export async function checkScope(injected) {
  let entries = injected;
  if (!entries) {
    const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    if (git('branch', '--show-current').trim() !== 'task/gap-cascade-recall-physical-delivery') {
      assertReport(await json(resolve(ROOT, PUBLIC))); return { ok: true, evaluated: false };
    }
    const base = git('merge-base', 'develop', 'HEAD').trim();
    const paths = new Set([...git('diff', '--name-only', '-z', base).split('\0'), ...git('ls-files', '--others', '--exclude-standard', '-z').split('\0')].filter(Boolean));
    entries = await Promise.all([...paths].map(async path => ({ path, bytes: await readFile(resolve(ROOT, path), 'utf8') })));
  }
  const violations = [];
  for (const { path, bytes } of entries) {
    if (!ALLOWED.includes(path) || /\.(wav|f32|onnx|npz|mp3|m4a)$/i.test(path)) violations.push('scope-or-private-media');
    if (path === PUBLIC) { try { assertReport(JSON.parse(bytes)); } catch { violations.push('public-payload'); } }
  }
  return { ok: !violations.length, evaluated: true, checkedFiles: entries.length, violations };
}
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { all: { type: 'boolean' }, 'private-out': { type: 'string' }, out: { type: 'string' } } });
    if (!v.all) fail('arguments');
    const out = resolve(v.out ?? resolve(ROOT, PUBLIC));
    if (out !== resolve(ROOT, PUBLIC) || await realpath(dirname(out)) !== dirname(out)) fail('destination');
    const st = await lstat(out).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
    if (st && (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1)) fail('destination-alias');
    const report = await deriveReport({ privateOut: v['private-out'] ?? defaultPrivateOut() }); assertReport(report);
    const temp = `${out}.${randomUUID()}.tmp`;
    try { await writeFile(temp, JSON.stringify(report, null, 2) + '\n', { mode: 0o600, flag: 'wx' }); await rename(temp, out); }
    finally { await unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
    process.stdout.write(JSON.stringify({ ok: true, records: report.records.length, newInferenceCalls: 0, preservedReportsUnchanged: true,
      ...report.acceptanceReadings }) + '\n'); return 0;
  } catch (e) { process.stderr.write(`${e.message?.startsWith('CAUSE=') ? e.message : 'CAUSE=recall-physical-input'}\n`); return 1; }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
