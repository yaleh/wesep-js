#!/usr/bin/env node
// Additive read-only replay: the only block callback reads SHA-bound cached PCM.
import { readFile, writeFile, realpath, lstat, rename, unlink } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { readWav, routeAudio, wavBytes } from './real-detectors.mjs';
import { routesFor, decodeInput, targetSupport } from './long-target-probe.mjs';
import { priorityGain, measurePriority, verifyInheritedBindings, PRIORITY_CONTRACT } from './turn-taking-wrong-person.mjs';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/miss-forgiveness-caliber.json';
const BASE = '37595a1a00b6fa8e7c35a41088d4e673a7b52df0', REGISTRATION = '9620f86', ACCOUNTING_CORRECTION = '575ed8a';
const OLD = 'evidence/cascade/turn-taking-wrong-person.json', LONG = 'evidence/cascade/long-target-probe.json';
const DOC = 'docs/experiments/miss-forgiveness-caliber.md';
const SELF = 'tools/experiments/cascade/miss-forgiveness-caliber.mjs', CHECK = 'tools/experiments/cascade/check-miss-forgiveness-caliber.mjs';
const RATE = 16000, FRAME = 320, ARMS = ['B0', 'B2'], BUCKETS = ['>=20s', '8-12s', '<8s'];
const MODES = ['wholeRunForgiveness', 'boundaryOnlyForgiveness'];
export const CONTRACT = Object.freeze({ sampleRate: RATE, frameSamples: FRAME, threshold: .01,
  allowanceSamplesPerRun: RATE, boundaryWindowActiveSamples: RATE,
  axis: 'target-active non-unknown sample ordinal within inherited pause-joined run; pauses excluded',
  boundary: 'ordinal < 16000 OR ordinal >= targetSamples - 16000; union, not sum',
  wholeRunForgiveness: 'min(raw missed samples,16000), location-independent; descriptive partition allocates boundary-first',
  boundaryOnlyForgiveness: 'min(raw boundary-eligible missed samples,16000); geometric interior never forgiven',
  partition: 'boundary-only cap overflow is charged to counted interior per task; counted boundary is zero; raw geometric partitions and cap overflow are separately disclosed',
  monotonicity: 'new counted >= old counted per run; equality allowed',
  ordering: 'B0 minus B2 integer counted samples; positive favors B2; descriptive only',
  exposure: 'retrospective exposed owner-assumed target-only pool, not intelligibility or blind validation' });
export const fail = cause => { throw new Error(`CAUSE=miss-caliber-${cause}`); };
const same = (a, b, cause) => { if (!isDeepStrictEqual(a, b)) fail(cause); };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const gitOptions = { cwd: ROOT, maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] };
const gitBytes = (ref, path) => execFileSync('git', ['show', `${ref}:${path}`], gitOptions);
function defaultLongCache() {
  const common = execFileSync('git', ['rev-parse', '--git-common-dir'], gitOptions).toString('utf8').trim();
  return resolve(dirname(resolve(ROOT, common)), '.quay/long-target-outputs');
}
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);
function mask(intervals, size) {
  if (!Array.isArray(intervals)) fail('interval');
  const result = new Uint8Array(size);
  for (const p of intervals) {
    if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isSafeInteger) || p[0] < 0 || p[1] <= p[0] || p[1] > size) fail('interval');
    result.fill(1, p[0], p[1]);
  }
  return result;
}
function prepare(f) {
  if (!(f?.input instanceof Float32Array) || !(f.output instanceof Float32Array) || !f.input.length || f.input.length !== f.output.length ||
      !f.input.every(Number.isFinite) || !f.output.every(Number.isFinite)) fail('samples');
  const target = mask(f.target, f.input.length), unknown = mask(f.unknown || [], f.input.length);
  const coverage = f.targetRuns ? mask(f.targetRuns, f.input.length) : target;
  if (target.some((v, i) => v && !coverage[i])) fail('run-coverage');
  return { target, unknown, coverage };
}
function ranges(mask) {
  const result = []; let start = null;
  for (let i = 0; i <= mask.length; i++) {
    if (mask[i] && start === null) start = i;
    if (!mask[i] && start !== null) { result.push([start, i]); start = null; }
  }
  return result;
}
function metric(interiorMissSamples, boundaryMissSamples, forgivenSamples) {
  const countedMissSamples = interiorMissSamples + boundaryMissSamples;
  return { countedMissSamples, missedTargetSeconds: countedMissSamples / RATE,
    interiorMissSamples, interiorMissSeconds: interiorMissSamples / RATE,
    boundaryMissSamples, boundaryMissSeconds: boundaryMissSamples / RATE,
    forgivenSamples, forgivenSeconds: forgivenSamples / RATE };
}
function combine(rows, mode) {
  const values = rows.map(r => r[mode]);
  return metric(sum(values, 'interiorMissSamples'), sum(values, 'boundaryMissSamples'), sum(values, 'forgivenSamples'));
}
export function measureCaliber(f, gain) {
  if (typeof gain !== 'number' || !Number.isFinite(gain) || gain <= 0) fail('invalid-gain');
  const { target, unknown, coverage } = prepare(f), delivered = new Uint8Array(f.input.length);
  // Re-extract delivery, independently of the legacy run aggregates. Ownership
  // boundaries split each fixed frame before RMS, exactly as the inherited ruler.
  for (let a = 0; a < f.input.length; a += FRAME) {
    const b = Math.min(a + FRAME, f.input.length);
    for (let i = a; i < b;) {
      if (!target[i] || unknown[i]) { i++; continue; }
      const start = i; let energy = 0;
      while (i < b && target[i] && !unknown[i]) { energy += f.output[i] ** 2; i++; }
      delivered.fill(Number(Math.sqrt(energy / (i - start)) / gain >= CONTRACT.threshold), start, i);
    }
  }
  const targetRuns = ranges(coverage).map(([startSample, endSample]) => {
    let targetSamples = 0, missedSamples = 0, rawBoundaryMissSamples = 0;
    for (let i = startSample; i < endSample; i++) if (target[i] && !unknown[i]) targetSamples++;
    let ordinal = 0;
    for (let i = startSample; i < endSample; i++) if (target[i] && !unknown[i]) {
      if (!delivered[i]) {
        missedSamples++;
        if (ordinal < RATE || ordinal >= targetSamples - RATE) rawBoundaryMissSamples++;
      }
      ordinal++;
    }
    const rawInteriorMissSamples = missedSamples - rawBoundaryMissSamples;
    const forgivenSamples = Math.min(missedSamples, RATE), boundaryForgiven = Math.min(rawBoundaryMissSamples, RATE);
    const wholeRunForgiveness = metric(Math.max(0, rawInteriorMissSamples - Math.max(0, RATE - rawBoundaryMissSamples)),
      rawBoundaryMissSamples - boundaryForgiven, forgivenSamples);
    const boundaryCapOverflowSamples = rawBoundaryMissSamples - boundaryForgiven;
    // The task charges cap overflow to counted interior, not geometric location.
    // Keep raw geometry and the overflow diagnostic so attribution stays visible.
    const boundaryOnlyForgiveness = metric(rawInteriorMissSamples + boundaryCapOverflowSamples, 0, boundaryForgiven);
    if (boundaryOnlyForgiveness.countedMissSamples < wholeRunForgiveness.countedMissSamples ||
        rawInteriorMissSamples + rawBoundaryMissSamples !== missedSamples ||
        MODES.some(m => ({ wholeRunForgiveness, boundaryOnlyForgiveness })[m].countedMissSamples + ({ wholeRunForgiveness, boundaryOnlyForgiveness })[m].forgivenSamples !== missedSamples)) fail('partition-or-monotonicity');
    return { startSample, endSample, targetSamples, missedSamples, forgivenSamples,
      rawInteriorMissSamples, rawBoundaryMissSamples, boundaryCapOverflowSamples,
      boundaryCapOverflowSeconds: boundaryCapOverflowSamples / RATE, wholeRunForgiveness, boundaryOnlyForgiveness };
  });
  return { listeningSamples: f.input.length, targetSamples: sum(targetRuns, 'targetSamples'), missedSamples: sum(targetRuns, 'missedSamples'),
    wholeRunForgiveness: combine(targetRuns, MODES[0]), boundaryOnlyForgiveness: combine(targetRuns, MODES[1]), targetRuns };
}
function distribution(samples) {
  const counts = new Map();
  for (const n of samples) counts.set(n, (counts.get(n) || 0) + 1);
  return [...counts].sort((a, b) => a[0] - b[0]).map(([n, runCount]) => ({ interiorMissSamples: n, interiorMissSeconds: n / RATE, runCount }));
}
function summarize(rows) {
  const runs = rows.flatMap(r => r.targetRuns);
  return { records: rows.length, runs: runs.length, listeningSamples: sum(rows, 'listeningSamples'), listeningSeconds: sum(rows, 'listeningSamples') / RATE,
    targetSamples: sum(rows, 'targetSamples'), rawMissSamples: sum(rows, 'missedSamples'), rawMissSeconds: sum(rows, 'missedSamples') / RATE,
    rawInteriorMissSamples: sum(runs, 'rawInteriorMissSamples'), rawBoundaryMissSamples: sum(runs, 'rawBoundaryMissSamples'),
    boundaryCapOverflowSamples: sum(runs, 'boundaryCapOverflowSamples'), boundaryCapOverflowSeconds: sum(runs, 'boundaryCapOverflowSamples') / RATE,
    ...Object.fromEntries(MODES.map(m => [m, combine(runs, m)])),
    runsWithInteriorMiss: runs.filter(r => r.boundaryOnlyForgiveness.interiorMissSamples > 0).length,
    runsWithGeometricInteriorMiss: runs.filter(r => r.rawInteriorMissSamples > 0).length,
    interiorMissDistribution: distribution(runs.map(r => r.boundaryOnlyForgiveness.interiorMissSamples)),
    geometricInteriorMissDistribution: distribution(runs.map(r => r.rawInteriorMissSamples)) };
}
function agreement(rows, legacyRows) {
  const fields = ['startSample', 'endSample', 'targetSamples', 'missedSamples', 'forgivenSamples'];
  const ids = xs => xs.map(r => `${r.arm}:${r.record}`).sort();
  same(ids(rows), ids(legacyRows), 'run-agreement-records');
  if (new Set(ids(rows)).size !== rows.length) fail('run-agreement-duplicates');
  let comparedRuns = 0, mismatchedEntries = 0;
  for (const row of rows) {
    const old = legacyRows.find(r => r.arm === row.arm && r.record === row.record);
    if (row.targetRuns.length !== old.targetRuns.length) fail('run-agreement-count');
    for (const [i, run] of row.targetRuns.entries()) {
      comparedRuns++;
      if (fields.some(k => run[k] !== old.targetRuns[i][k])) mismatchedEntries++;
    }
  }
  if (mismatchedEntries) fail('run-agreement-fields');
  return { comparedRuns, mismatchedEntries, fields, sampleError: 0 };
}
function contrast(arms, mode) {
  const delta = arms.find(r => r.arm === 'B0')[mode].countedMissSamples - arms.find(r => r.arm === 'B2')[mode].countedMissSamples;
  return { b0MinusB2Samples: delta, b0MinusB2Seconds: delta / RATE, sign: Math.sign(delta), b2StillBetter: delta > 0 };
}
export function makeReport(rows, legacyRows, bindings, fixture = false) {
  const arms = ARMS.map(arm => ({ arm, ...summarize(rows.filter(r => r.arm === arm)) }));
  const whole = contrast(arms, MODES[0]), boundary = contrast(arms, MODES[1]);
  let change;
  if (boundary.sign !== whole.sign) change = boundary.sign === 0 ? 'tied' : whole.sign === 0 ? 'tie-broken' : 'reversed';
  else change = Math.abs(boundary.b0MinusB2Samples) === Math.abs(whole.b0MinusB2Samples) ? 'maintained'
    : Math.abs(boundary.b0MinusB2Samples) > Math.abs(whole.b0MinusB2Samples) ? 'widened' : 'narrowed';
  const report = { schema: fixture ? 'miss-forgiveness-caliber-fixture@1' : 'miss-forgiveness-caliber@1', status: 'complete', newInferenceCalls: 0,
    productionGo: false, contract: CONTRACT, bindings, segmentAgreement: agreement(rows, legacyRows),
    arms, buckets: ARMS.flatMap(arm => BUCKETS.map(bucket => ({ arm, bucket, ...summarize(rows.filter(r => r.arm === arm && r.bucket === bucket)) }))),
    records: rows, comparison: { wholeRunForgiveness: whole, boundaryOnlyForgiveness: boundary, change,
      contrastChangeSamples: boundary.b0MinusB2Samples - whole.b0MinusB2Samples,
      contrastChangeSeconds: (boundary.b0MinusB2Samples - whole.b0MinusB2Samples) / RATE,
      authority: 'descriptive comparison only; completed prior task unchanged; owner adjudicates convention if ranking reverses' },
    limitations: ['retrospective exposed small nonindependent owner-assumed target-only pool',
      'energy proxy, not listening or intelligibility; no rejection-capability or deployment claim',
      'contract-counted interior includes boundary-cap overflow; geometric interior diagnostics remain separate',
      'no new inference, threshold selection, labels, output routing, or prior-report changes'] };
  assertPublicPayload(report); return report;
}
export async function protectedHashes() {
  const hashes = {};
  for (const path of ['tools/experiments/cascade/turn-taking-wrong-person.mjs', OLD, 'docs/experiments/turn-taking-wrong-person.md']) {
    const expected = sha(gitBytes(BASE, path));
    if (sha(await readFile(resolve(ROOT, path))) !== expected) fail('protected-bytes');
    hashes[path] = expected;
  }
  return hashes;
}
async function readBound(path, hash, cause) {
  const bytes = await readFile(path);
  if (sha(bytes) !== hash) fail(cause);
  return bytes;
}
async function replayRows(privateRoot, baseline) {
  const selectionBytes = await readBound(resolve(privateRoot, 'selection.json'), baseline.bindings.selectionSha256, 'selection-sha');
  const receiptBytes = await readBound(resolve(privateRoot, 'receipt.json'), baseline.bindings.receiptSha256, 'receipt-sha');
  const selection = JSON.parse(selectionBytes), receipt = JSON.parse(receiptBytes), rows = [], records = [];
  if (selection.records?.length !== 16 || receipt.records?.length !== 32 || baseline.records?.length !== 32) fail('coverage');
  let blocksVerified = 0;
  for (const [ordinal, selected] of selection.records.entries()) {
    const inputBytes = await readBound(selected.path, selected.sha256, 'input-sha'), input = decodeInput(inputBytes), support = targetSupport(input);
    if (input.length !== selected.frames || support.longestTargetRunSeconds !== selected.longestTargetRunSeconds) fail('input-support');
    for (const [ai, arm] of ARMS.entries()) {
      const rec = receipt.records[ordinal * 2 + ai], old = baseline.records[ordinal * 2 + ai];
      if (rec.id !== selected.id || rec.arm !== arm || old.id !== selected.id || old.arm !== arm || old.inputSha256 !== selected.sha256 || !BUCKETS.includes(old.bucket)) fail('record-binding');
      const routes = routesFor(selected, receipt.stage, receipt.segmentation, receipt.policy, input.length, arm);
      let index = 0;
      const replay = await routeAudio(input, routes, async () => {
        const block = rec.blocks[index++];
        if (!block || !/^[a-z0-9-]+\.wav$/.test(block.file)) fail('block-name');
        const bytes = await readBound(resolve(privateRoot, block.file), block.sha256, 'block-sha');
        blocksVerified++; return readWav(bytes);
      });
      if (index !== rec.blocks.length || !/^[a-z0-9-]+\.wav$/.test(rec.file)) fail('block-coverage');
      await readBound(resolve(privateRoot, rec.file), old.outputSha256, 'complete-output-sha');
      const reconstructedOutputSha256 = sha(wavBytes(replay.audio));
      if (reconstructedOutputSha256 !== old.outputSha256) fail('reconstructed-output-sha');
      records.push({ record: selected.id, arm, blocksVerified: index, expectedOutputSha256: old.outputSha256, reconstructedOutputSha256 });
      rows.push({ record: selected.id, arm, bucket: old.bucket, inputSha256: selected.sha256, outputSha256: old.outputSha256,
        f: { input, output: replay.audio, target: support.spans, targetRuns: support.runs, nonTarget: [], unknown: [] } });
    }
  }
  if (blocksVerified !== 306 || records.length !== 32) fail('reconstruction-coverage');
  return { rows, reconstruction: { inputsVerified: 16, blocksVerified, outputsVerified: records.length, verified: true, records },
    selectionSha256: sha(selectionBytes), receiptSha256: sha(receiptBytes) };
}
export async function deriveReport(privateRoot = defaultLongCache()) {
  const protectedFiles = await protectedHashes(), old = await json(resolve(ROOT, OLD));
  const baselineBytes = await readBound(resolve(ROOT, LONG), sha(gitBytes(BASE, LONG)), 'long-probe-sha'), baseline = JSON.parse(baselineBytes);
  same(old.longPool.contract, PRIORITY_CONTRACT, 'inherited-contract');
  const inheritedSources = await verifyInheritedBindings(baseline.bindings);
  const registration = gitBytes(REGISTRATION, DOC).toString('utf8');
  const accountingCorrection = gitBytes(ACCOUNTING_CORRECTION, DOC).toString('utf8').split('## Results')[0];
  const doc = await readFile(resolve(ROOT, DOC), 'utf8');
  if (!doc.startsWith(registration) || !doc.startsWith(accountingCorrection)) fail('registration-drift');
  const replay = await replayRows(privateRoot, baseline);
  const gains = Object.fromEntries(ARMS.map(arm => [arm, priorityGain(replay.rows.filter(r => r.arm === arm).map(r => r.f))]));
  for (const arm of ARMS) same(gains[arm], old.longPool.arms.find(r => r.arm === arm)?.medianGain, 'gain-agreement');
  const rows = replay.rows.map(({ f, ...key }) => ({ ...key, ...measureCaliber(f, gains[key.arm]) }));
  const bindings = { protected: protectedFiles, longProbeSha256: sha(baselineBytes), inheritedSources,
    selectionSha256: replay.selectionSha256, receiptSha256: replay.receiptSha256,
    registrationCommit: REGISTRATION, registrationSha256: sha(registration),
    accountingCorrectionCommit: ACCOUNTING_CORRECTION, accountingCorrectionSha256: sha(accountingCorrection), medianGains: gains, reconstruction: replay.reconstruction,
    implementation: Object.fromEntries(await Promise.all([SELF, CHECK].map(async path => [path, sha(await readFile(resolve(ROOT, path)))]))) };
  const report = makeReport(rows, old.longPool.records, bindings);
  if (report.segmentAgreement.comparedRuns !== 292 || report.comparison.wholeRunForgiveness.b0MinusB2Samples !== 70080) fail('legacy-baseline-agreement');
  for (const arm of report.arms) {
    const prior = old.longPool.arms.find(r => r.arm === arm.arm);
    same(arm.wholeRunForgiveness.countedMissSamples, prior.countedMissSamples, 'legacy-total');
    same(arm.wholeRunForgiveness.forgivenSamples, prior.forgivenSamples, 'legacy-total');
    for (const bucket of BUCKETS) {
      const row = report.buckets.find(r => r.arm === arm.arm && r.bucket === bucket), previous = old.longPool.groups.find(r => r.arm === arm.arm && r.bucket === bucket);
      same(row.wholeRunForgiveness.countedMissSamples, previous.countedMissSamples, 'legacy-bucket');
    }
  }
  return report;
}
export async function deriveFixtureReport(path) {
  const bytes = await readFile(path), source = JSON.parse(bytes), rows = [], legacy = [];
  if (source?.schema !== 'miss-caliber-synthetic-wavs@1' || !Array.isArray(source.rows) || !source.rows.length) fail('fixture');
  const wav = async name => {
    if (typeof name !== 'string' || !/^[a-zA-Z0-9_-]+\.wav$/.test(name)) fail('fixture-name');
    return readWav(await readFile(resolve(dirname(path), name)));
  };
  for (const r of source.rows) {
    if (!ARMS.includes(r.arm) || !BUCKETS.includes(r.bucket) || typeof r.record !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(r.record)) fail('fixture-row');
    const f = { input: await wav(r.input), output: await wav(r.output), target: r.target, targetRuns: r.targetRuns, nonTarget: [], unknown: [] };
    rows.push({ arm: r.arm, record: r.record, bucket: r.bucket, ...measureCaliber(f, 1) });
    legacy.push({ arm: r.arm, record: r.record, targetRuns: measurePriority(f, 1).targetRuns });
  }
  for (const record of new Set(rows.map(r => r.record))) for (const arm of ARMS) if (!rows.some(r => r.record === record && r.arm === arm)) fail('fixture-coverage');
  return makeReport(rows, legacy, { fixtureSha256: sha(bytes) }, true);
}
export function assertPublicPayload(value) {
  if (Array.isArray(value)) return value.forEach(assertPublicPayload);
  if (value && typeof value === 'object') return Object.entries(value).forEach(([key, v]) => {
    if (/^(audio|samples|frames|embeddings?|frame[-_]?scores?|path|privatePath)$/i.test(key)) fail('privacy');
    assertPublicPayload(v);
  });
  if (typeof value === 'string' && /(?:\/home\/|\/data\/|file:\/)/.test(value)) fail('privacy');
  if (typeof value === 'number' && !Number.isFinite(value)) fail('public-values');
}
export const compareReport = (actual, expected) => same(actual, expected, 'rederivation');
export const safeError = error => error.message?.startsWith('CAUSE=miss-caliber-') ? error.message : 'CAUSE=miss-caliber-input-or-runtime';
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { out: { type: 'string' }, 'long-private': { type: 'string' } } });
    const out = resolve(v.out || resolve(ROOT, PUBLIC));
    if (out !== resolve(ROOT, PUBLIC) || await realpath(dirname(out)) !== dirname(out)) fail('public-location');
    const st = await lstat(out).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
    if (st && (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1)) fail('public-location');
    const report = await deriveReport(v['long-private']), temp = `${out}.${randomUUID()}.tmp`;
    try { await writeFile(temp, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); await rename(temp, out); }
    finally { await unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
    console.log(JSON.stringify({ ok: true, newInferenceCalls: 0, segmentAgreement: report.segmentAgreement, comparison: report.comparison })); return 0;
  } catch (e) { console.error(safeError(e)); return 1; }
}
if (process.argv[1] && await realpath(resolve(process.argv[1])).catch(() => null) === fileURLToPath(import.meta.url)) process.exitCode = await main();
