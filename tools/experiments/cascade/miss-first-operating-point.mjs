#!/usr/bin/env node
// Read-only replay of existing arms. No model construction or inference callbacks.
import { readFile, writeFile, mkdir, realpath, lstat, rename, unlink } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { spawnSync, execFileSync } from 'node:child_process';
import { deriveReport, compareReport, measureCaliber } from './miss-forgiveness-caliber.mjs';
import { routesFor, decodeInput, targetSupport } from './long-target-probe.mjs';
import { activityGates, makeRoutes, decodeOverlap, readWav, wavBytes } from './real-detectors.mjs';
export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/miss-first-operating-point.json';
export const DOC = 'docs/experiments/miss-first-operating-point.md';
const SELF = 'tools/experiments/cascade/miss-first-operating-point.mjs';
const CHECK = 'tools/experiments/cascade/check-miss-first-operating-point.mjs';
const CALIBER = 'evidence/cascade/miss-forgiveness-caliber.json', LONG = 'evidence/cascade/long-target-probe.json';
const PILOT = 'evidence/cascade/turn-taking-wrong-person.json';
const SOURCES = [CALIBER, LONG, PILOT, 'evidence/cascade/output-domain-precheck-matched-negatives.json', SELF, CHECK,
  'tools/experiments/cascade/real-detectors.mjs', 'tools/experiments/continuous/activity-policy.mjs',
  'tools/experiments/cascade/miss-forgiveness-caliber.mjs'];
export const PROTOCOL = Object.freeze({ version: 3, windowSeconds: 1.5, thresholds: [-1, 0, .1, .3, .5, .7, 1],
  hysteresis: [0, .05], hangoversSeconds: [0, .2], maximumExcludedFraction: .1,
  allowanceSecondsPerRun: 1, maximumLeakEventSeconds: 2, leakSecondsPer600Seconds: 10,
  defaultPolicy: { windowSeconds: 1.5, threshold: .3, hysteresis: .05, hangoverSeconds: .2 },
  gain: 'freeze inherited whole-pool per-arm default gain; B1 uses B0 gain; never renormalize for each threshold',
  metric: 'inherited boundaryOnlyForgiveness; end windows share one-second cap; overflow charged to interior',
  duty: 'valid cached model context samples / evaluated listening samples; routed fraction and padded context separate',
  exclusion: 'exclude entire unavailable 2s context from listening and target support; preserve inherited active ordinal boundary windows',
  decision: 'primary-only, complete-support zero required for primary_reachable; no deployment point selection',
  missing: 'missing decision input or >10% requested contexts excluded => not_computable, omit miss metrics',
  provenance: 'own output first; nondefault only: substitute B0 at identical input/context hash, start, valid length and enrollment/model receipt',
  noSubsetAssumption: true, noSplit: true, noSelection: true, newInferenceCalls: 0 });
const fail = reason => { throw new Error(`CAUSE=miss-first-${reason}`); };
const equal = (a, b, reason) => { if (!isDeepStrictEqual(a, b)) fail(reason); };
export const hash = b => createHash('sha256').update(b).digest('hex');
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);
const git = args => execFileSync('git', args, { cwd: ROOT, maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
export function assertPrivateFree(value) {
  if (Array.isArray(value)) return value.forEach(assertPrivateFree);
  if (value && typeof value === 'object') return Object.entries(value).forEach(([k, v]) => {
    if (/^(audio|samples|embeddings?|frameScores|cosineScores|privatePath)$/i.test(k)) fail('privacy');
    assertPrivateFree(v);
  });
  if (typeof value === 'string' && /\/(?:home|data)\/|file:\/\//.test(value)) fail('privacy');
  if (typeof value === 'number' && !Number.isFinite(value)) fail('nonfinite');
}
export function grid() {
  const points = [{ id: 'B0-default', arm: 'B0', kind: 'default', policy: PROTOCOL.defaultPolicy }];
  for (const threshold of PROTOCOL.thresholds) points.push({ id: `B1-t${threshold}`, arm: 'B1', kind: 'scan',
    policy: { ...PROTOCOL.defaultPolicy, threshold } });
  for (const threshold of PROTOCOL.thresholds) for (const hysteresis of PROTOCOL.hysteresis) for (const hangoverSeconds of PROTOCOL.hangoversSeconds) {
    const policy = { windowSeconds: 1.5, threshold, hysteresis, hangoverSeconds };
    const kind = isDeepStrictEqual(policy, PROTOCOL.defaultPolicy) ? 'default' : 'scan';
    points.push({ id: kind === 'default' ? 'B2-default' : `B2-t${threshold}-h${hysteresis}-o${hangoverSeconds}`, arm: 'B2', kind, policy });
  }
  return points;
}
export function coverageState(ownOutputWindows, substitutedB0Windows, excludedWindows) {
  if (![ownOutputWindows, substitutedB0Windows, excludedWindows].every(n => Number.isSafeInteger(n) && n >= 0)) fail('coverage-shape');
  const routedWindows = ownOutputWindows + substitutedB0Windows + excludedWindows;
  return { ownOutputWindows, substitutedB0Windows, excludedWindows, routedWindows,
    fraction: routedWindows ? (routedWindows - excludedWindows) / routedWindows : 1,
    sufficient: 10 * excludedWindows <= routedWindows };
}
export function decisionAvailability(stage, segmentation, records, arm) {
  if (!stage?.records || !stage.references) return ['detectors.json:stage.records/references'];
  const missing = [];
  for (const r of records) {
    const row = stage.records.find(s => s.id === r.id);
    if (!row?.windows?.some(w => w.windowSeconds === 1.5)) missing.push(`detectors.json:stage:${r.id}:1.5s-windows`);
    if (arm === 'B2' && !segmentation?.records?.some(s => s.id === r.id)) missing.push(`detectors.json:segmentation:${r.id}`);
  }
  return missing;
}
const blockKey = (record, arm, start) => `${record}:${arm}:${start}`;
export function replayCached(input, codes, cache, record, arm, defaultPoint = false) {
  if (!(input instanceof Float32Array) || !(codes instanceof Uint8Array) || input.length !== codes.length) fail('replay-input');
  const output = new Float32Array(input.length), exclusions = []; let own = 0, substituted = 0, excluded = 0, validModelSamples = 0, routedSamples = 0;
  for (let start = 0; start < input.length; start += 32000) {
    const end = Math.min(input.length, start + 32000), c = codes.subarray(start, end);
    if (!c.includes(2)) { for (let i = start; i < end; i++) if (codes[i] === 1) output[i] = input[i]; continue; }
    const padded = new Float32Array(32000); padded.set(input.subarray(start, end));
    const contextSha256 = hash(wavBytes(padded));
    const matches = b => b && b.inputSha256 === record.sha256 && b.contextSha256 === contextSha256 &&
      b.start === start && b.validSamples === end - start && b.audio.length === 32000;
    let b = cache.get(blockKey(record.id, arm, start));
    if (matches(b)) own++;
    else if (!defaultPoint && matches(b = cache.get(blockKey(record.id, 'B0', start)))) substituted++;
    else {
      excluded++; exclusions.push({ record: record.id, start, validSamples: end - start, contextSha256,
        reason: 'no-identity-matched-own-or-B0-context' }); continue;
    }
    validModelSamples += end - start;
    for (let i = start; i < end; i++) {
      if (codes[i] === 1) output[i] = input[i];
      if (codes[i] === 2) { output[i] = b.audio[i - start]; routedSamples++; }
    }
  }
  const coverage = coverageState(own, substituted, excluded);
  if (defaultPoint && (substituted || excluded)) fail('default-must-use-own-complete-cache');
  return { output, exclusions, coverage, validModelSamples, routedSamples, modelCalls: own + substituted, newInferenceCalls: 0 };
}
// Excluded windows never become zeros in the metric. Runs intersecting missing
// target support are excluded whole, keeping the inherited boundary ordinal intact.
export function scoreReplay(input, support, replay, gain) {
  const touches = ([a, b], [x, y]) => a < y && x < b;
  const excludedRanges = replay.exclusions.map(e => [e.start, e.start + e.validSamples]);
  const excludedRuns = support.runs.filter(r => excludedRanges.some(e => touches(r, e)));
  const unknown = [...excludedRanges, ...excludedRuns].sort((a, b) => a[0] - b[0]);
  const measured = measureCaliber({ input, output: replay.output, target: support.spans, targetRuns: support.runs, unknown }, gain);
  return { listeningSamples: input.length - sum(replay.exclusions, 'validSamples'), excludedTargetRuns: excludedRuns.length,
    targetSamples: measured.targetSamples, interiorMissSamples: measured.boundaryOnlyForgiveness.interiorMissSamples,
    boundaryMissSamples: measured.boundaryOnlyForgiveness.boundaryMissSamples,
    geometricInteriorMissSamples: sum(measured.targetRuns, 'rawInteriorMissSamples'),
    geometricBoundaryMissSamples: sum(measured.targetRuns, 'rawBoundaryMissSamples'),
    forgivenSamples: measured.boundaryOnlyForgiveness.forgivenSamples };
}
export function tableRow(point, records, missing = []) {
  const coverage = coverageState(sum(records, 'ownOutputWindows'), sum(records, 'substitutedB0Windows'), sum(records, 'excludedWindows'));
  const base = { ...point, ...coverage, exclusions: records.flatMap(r => r.exclusions),
    status: missing.length || !coverage.sufficient ? 'not_computable' : 'computed', missingArtifacts: missing,
    leak: { status: 'not-evaluable', exclusiveNonTargetSamples: 0 }, leakSeconds: null, maxLeakEventSeconds: null };
  if (base.status === 'not_computable') return { ...base, reason: missing.length ? 'missing-decision-cache' : 'coverage-below-90-percent' };
  const listeningSamples = sum(records, 'listeningSamples'), validModelSamples = sum(records, 'validModelSamples');
  return { ...base, interiorMissSeconds: sum(records, 'interiorMissSamples') / 16000,
    boundaryMissSeconds: sum(records, 'boundaryMissSamples') / 16000,
    geometricInteriorMissSeconds: sum(records, 'geometricInteriorMissSamples') / 16000,
    geometricBoundaryMissSeconds: sum(records, 'geometricBoundaryMissSamples') / 16000,
    forgivenSeconds: sum(records, 'forgivenSamples') / 16000, targetSamples: sum(records, 'targetSamples'),
    excludedTargetRuns: sum(records, 'excludedTargetRuns'), listeningSamples,
    duty: listeningSamples ? validModelSamples / listeningSamples : null,
    contextDuty: listeningSamples ? sum(records, 'modelCalls') * 32000 / listeningSamples : null,
    routedSampleFraction: listeningSamples ? sum(records, 'routedSamples') / listeningSamples : null,
    modelCalls: sum(records, 'modelCalls'), validModelSamples };
}
export function primaryVerdict(rows) {
  const measured = rows.filter(r => r.status === 'computed'), zero = measured.filter(r => r.interiorMissSeconds === 0 && r.excludedWindows === 0);
  const min = measured.length ? Math.min(...measured.map(r => r.interiorMissSeconds)) : null;
  return { value: zero.length ? 'primary_reachable' : !measured.length || rows.some(r => r.status !== 'computed' || r.excludedWindows) ? 'not_computable' : 'requirement_unreachable',
    minimumInteriorMissSeconds: min, minimumPointIds: measured.filter(r => r.interiorMissSeconds === min).map(r => r.id),
    minimumDutyForZero: zero.length ? Math.min(...zero.map(r => r.duty)) : null,
    minimumModelCallsForZero: zero.length ? Math.min(...zero.map(r => r.modelCalls)) : null,
    authority: 'finite-grid primary-only; never a selected operating point',
    bottleneck: zero.length ? 'primary-only-reached' : measured.length ? 'cached-pipeline-and-finite-grid; residual VAD/unknown/segmentation and separator energy losses, not threshold alone; no global impossibility claim' : 'missing-support' };
}
async function sourceBindings() { return Object.fromEntries(await Promise.all(SOURCES.map(async p => [p, hash(await readFile(resolve(ROOT, p)))]))); }
export async function registration(frozenCommit) {
  const doc = (await readFile(resolve(ROOT, DOC), 'utf8')).split('\n## Results')[0];
  const commit = 'dee9d0ace97072afa508b7cfe961803d62c5f86b';
  if (frozenCommit && frozenCommit !== commit) fail('registration-commit');
  // Original preregistration is immutable; reporting/checker fixes must not
  // silently become a new post-exposure registration when the JSON is absent.
  const original = { [SELF]: '6e94bdb6fa13bebe8da082bfee07a0a4bd44746851ba0c045bb5df1385bf3c9c',
    [CHECK]: '1545ed66e5430454091d0800eb8581ac41b5a6ece3dc426a48c75caf84de6928' };
  for (const p of [SELF, CHECK]) {
    equal(hash(git(['show', `${commit}:${p}`])), original[p], 'original-producer');
    equal(hash(git(['show', `HEAD:${p}`])), hash(await readFile(resolve(ROOT, p))), 'uncommitted-reader');
  }
  equal(hash(git(['show', `${commit}:${DOC}`]).toString().split('\n## Results')[0]), hash(doc), 'uncommitted-registration');
  const protocolSha256 = hash(JSON.stringify(PROTOCOL));
  if (protocolSha256 !== '53e8e0b3473eb2650e054e183b6322e1aea558f98018ba9b82ef59d8382cad28') fail('frozen-protocol');
  const gridBody = source => source.slice(source.indexOf('export function grid()'), source.indexOf('export function coverageState'));
  equal(gridBody(git(['show', `${commit}:${SELF}`]).toString()), gridBody(await readFile(resolve(ROOT, SELF), 'utf8')), 'frozen-grid');
  return { commit, documentSha256: hash(doc), protocolSha256 };
}
async function rawContext(longPrivate) {
  const caliber = await json(resolve(ROOT, CALIBER)), long = await json(resolve(ROOT, LONG));
  compareReport(caliber, await deriveReport(longPrivate));
  const receiptRaw = await readFile(resolve(longPrivate, 'receipt.json'));
  if (hash(receiptRaw) !== long.bindings.receiptSha256) fail('receipt-sha');
  const receipt = JSON.parse(receiptRaw), selection = await json(resolve(longPrivate, 'selection.json'));
  const detectorRaw = await readFile(resolve(longPrivate, 'detectors.json')).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
  const detectors = detectorRaw ? JSON.parse(detectorRaw) : null;
  if (detectors) for (const key of ['stage', 'segmentation', 'policy']) equal(detectors[key], receipt[key], 'detectors-receipt-identity');
  const ledger = [], cache = new Map(), records = [];
  for (const selected of selection.records) {
    const bytes = await readFile(selected.path); if (hash(bytes) !== selected.sha256) fail('input-sha');
    const input = decodeInput(bytes); records.push({ ...selected, input, support: targetSupport(input), overlap: decodeOverlap(receipt.segmentation.records.find(r => r.id === selected.id)) });
    for (const arm of ['B0', 'B2']) {
      const rec = receipt.records.find(r => r.id === selected.id && r.arm === arm);
      const routes = routesFor(selected, receipt.stage, receipt.segmentation, receipt.policy, input.length, arm); let cursor = 0;
      for (let start = 0; start < input.length; start += 32000) {
        const validSamples = Math.min(32000, input.length - start);
        if (!routes.codes.subarray(start, start + validSamples).includes(2)) continue;
        const block = rec.blocks[cursor++]; if (!block || !/^[a-z0-9-]+\.wav$/.test(block.file)) fail('block-identity');
        const raw = await readFile(resolve(longPrivate, block.file)); if (hash(raw) !== block.sha256) fail('block-sha');
        const padded = new Float32Array(32000); padded.set(input.subarray(start, start + validSamples));
        const identity = { record: selected.id, arm, start, validSamples, inputSha256: selected.sha256,
          contextSha256: hash(wavBytes(padded)), outputSha256: block.sha256, verified: true };
        ledger.push(identity); cache.set(blockKey(selected.id, arm, start), { ...identity, audio: readWav(raw) });
      }
      if (cursor !== rec.blocks.length) fail('block-count');
    }
  }
  if (ledger.length !== 306) fail('306-block-coverage');
  return { caliber, long, receipt, detectors, detectorSha256: detectorRaw ? hash(detectorRaw) : null, records, ledger, cache };
}
function pilotDescription(pilot) {
  return { split: 'heldout', role: 'descriptive-only-not-in-any-decision', calibratedLeakage: false,
    calibration: { status: 'not-evaluable', exclusiveNonTargetSamples: 0, leakSeconds: null },
    readings: pilot.priority.arms.map(a => ({ arm: a.arm, records: a.records, listeningSeconds: a.listeningSeconds,
      exclusiveNonTargetSeconds: a.exclusiveNonTargetSamples / 16000, leakSeconds: a.leakSeconds,
      maxLeakEventSeconds: Math.max(0, ...pilot.priority.records.filter(r => r.arm === a.arm).flatMap(r => r.leakEvents.map(e => e.spanSeconds))),
      allowedLeakSeconds: a.allowedLeakSeconds, withinTotalLeakBudget: a.withinTotalLeakBudget })),
    source: PILOT, rawReplay: false, mode: 'existing-canonical-output-derived-historical-reading' };
}
export function paretoFrontier(table) {
  const complete = table.filter(r => r.status === 'computed' && r.excludedWindows === 0 && r.excludedTargetRuns === 0);
  return complete.filter(r => !complete.some(s => s.interiorMissSeconds <= r.interiorMissSeconds && s.duty <= r.duty &&
    (s.interiorMissSeconds < r.interiorMissSeconds || s.duty < r.duty))).map(r => r.id);
}
function analysis(facts, pilot) {
  equal(facts.points.map(p => p.point), grid(), 'grid-coverage');
  const table = facts.points.map(p => tableRow(p.point, p.records, p.missingArtifacts));
  const defaults = ['B0', 'B2'].map(arm => table.find(r => r.arm === arm && r.kind === 'default'));
  const old = facts.defaultExpected;
  for (const r of defaults) if (!r || r.substitutedB0Windows || r.excludedWindows || Math.abs(r.interiorMissSeconds - old[r.arm]) > .02) fail('default-reconciliation');
  return { table, primary: primaryVerdict(table), byArm: Object.fromEntries(['B0', 'B1', 'B2'].map(arm => [arm, primaryVerdict(table.filter(r => r.arm === arm))])),
    pilotLeakage: pilotDescription(pilot), operatingPointNotSelectable: { value: true, selectedOperatingPoint: null,
      reasons: ['calibration-has-no-exclusive-nontarget-leakage-support', 'long-target-has-no-calibration-heldout-partition'],
      requiredAssets: ['identity-matched canonical calibration outputs with exclusive non-target support',
        'preregistered recording-group split and independent heldout evaluation before any future working-point selection'] },
    paretoPrimaryDuty: paretoFrontier(table),
    defaultReconciliation: { expected: old, actual: Object.fromEntries(defaults.map(r => [r.arm, r.interiorMissSeconds])), maximumErrorSeconds: Math.max(...defaults.map(r => Math.abs(r.interiorMissSeconds - old[r.arm]))), toleranceSeconds: .02 } };
}
export async function derive(longPrivate, registrationCommit) {
  const frozenRegistration = await registration(registrationCommit), ctx = await rawContext(longPrivate), points = [];
  for (const point of grid()) {
    // Defaults retain their authenticated embedded detector receipt even if the
    // standalone decision cache is absent. Never fabricate scan inputs.
    const decisions = point.kind === 'default' ? ctx.receipt : ctx.detectors;
    const missingArtifacts = decisionAvailability(decisions?.stage, decisions?.segmentation, ctx.records, point.arm);
    const records = [];
    if (!missingArtifacts.length) for (const r of ctx.records) {
      const gates = activityGates(decisions.stage.records.find(s => s.id === r.id), decisions.stage.references, point.policy, r.frames / 16000, 'primary');
      const codes = makeRoutes({ frames: r.frames, arm: point.arm, gates, overlap: r.overlap }).codes;
      const replay = replayCached(r.input, codes, ctx.cache, r, point.arm, point.kind === 'default');
      const gain = ctx.caliber.bindings.medianGains[point.arm === 'B1' ? 'B0' : point.arm];
      records.push({ record: r.id, ...scoreReplay(r.input, r.support, replay, gain),
        ...replay.coverage, exclusions: replay.exclusions, modelCalls: replay.modelCalls,
        validModelSamples: replay.validModelSamples, routedSamples: replay.routedSamples });
    }
    const coverage = coverageState(sum(records, 'ownOutputWindows'), sum(records, 'substitutedB0Windows'), sum(records, 'excludedWindows'));
    const publicRecords = coverage.sufficient ? records : records.map(r => ({ record: r.record,
      ownOutputWindows: r.ownOutputWindows, substitutedB0Windows: r.substitutedB0Windows,
      excludedWindows: r.excludedWindows, exclusions: r.exclusions }));
    points.push({ point, missingArtifacts, records: publicRecords });
  }
  const facts = { defaultExpected: Object.fromEntries(ctx.caliber.arms.map(a => [a.arm, a.boundaryOnlyForgiveness.missedTargetSeconds])), points };
  const pilot = await json(resolve(ROOT, PILOT));
  const report = { schema: 'miss-first-operating-point@3', status: 'complete', newInferenceCalls: 0, productionGo: false,
    protocol: PROTOCOL, registration: frozenRegistration, sourceBindings: await sourceBindings(),
    privateBindings: { selectionSha256: ctx.long.bindings.selectionSha256, receiptSha256: ctx.long.bindings.receiptSha256, detectorsSha256: ctx.detectorSha256 },
    blockVerification: { verified: true, blocks: 306, records: 32, ledger: ctx.ledger }, facts, analysis: analysis(facts, pilot),
    execution: { newDetectorCalls: 0, newEmbeddingCalls: 0, newSeparationCalls: 0, uploads: 0, trainingSteps: 0, paidCalls: 0 },
    limitations: ['TSE output is assumed to be a function of the identical mixture/context and enrollment/model, independent of arm; substituted B0 counts disclosed per point.',
      'Default points use their own outputs only; scanned B2 mixtures of own and substituted canonical output are retrospective counterfactuals.',
      'All long-target files are exposed and owner-assumed target-only; no independent split, identity or intelligibility claim.',
      'Heldout pilot leakage is a historical canonical-output-derived descriptive reading only; no new pilot raw replay and no leakage calibration.',
      'Coverage below 90% suppresses miss metrics. With up to 10% missing, entire affected target runs are excluded, metrics describe retained support only; no complete-support zero claim.',
      'No B2prime arm, no output-domain incremental-value conclusion, no working-point selection, no model inference.'] };
  assertPrivateFree(report); return report;
}
export async function inspect(report) {
  assertPrivateFree(report); equal(report.protocol, PROTOCOL, 'protocol'); equal(report.registration, await registration(report.registration?.commit), 'registration');
  equal(report.sourceBindings, await sourceBindings(), 'source-bindings');
  const caliber = await json(resolve(ROOT, CALIBER));
  equal(report.facts.defaultExpected, Object.fromEntries(caliber.arms.map(a => [a.arm, a.boundaryOnlyForgiveness.missedTargetSeconds])), 'default-oracle');
  equal(report.analysis, analysis(report.facts, await json(resolve(ROOT, PILOT))), 'analysis-rederivation');
  if (report.schema !== 'miss-first-operating-point@3' || report.status !== 'complete' || report.newInferenceCalls !== 0 || report.productionGo !== false ||
      report.blockVerification.blocks !== 306 || report.blockVerification.ledger.length !== 306 || !report.blockVerification.verified) fail('schema-or-blocks');
  equal(report.execution, { newDetectorCalls: 0, newEmbeddingCalls: 0, newSeparationCalls: 0, uploads: 0, trainingSteps: 0, paidCalls: 0 }, 'execution');
  const doc = await readFile(resolve(ROOT, DOC), 'utf8'), seal = /^Report SHA256: ([a-f0-9]{64})$/m.exec(doc);
  if (!seal || seal[1] !== hash(JSON.stringify(report, null, 2) + '\n')) fail('report-seal');
  return { ok: true, primary: report.analysis.primary.value, operatingPointNotSelectable: true, newInferenceCalls: 0 };
}
export async function check({ reportPath = resolve(ROOT, PUBLIC), longPrivate } = {}) {
  const report = await json(reportPath); const result = await inspect(report);
  if (longPrivate) equal(report, await derive(longPrivate, report.registration.commit), 'raw-rederivation');
  return { ...result, rawReplay: !!longPrivate, mode: longPrivate ? 'authenticated-cached-source-replay' : 'sealed-aggregate-rederivation' };
}
export async function mutations() {
  const canonical = await json(resolve(ROOT, PUBLIC)), dir = resolve(ROOT, '.quay/miss-first-mutations');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const changes = {
    'interior-reduced': r => { r.analysis.table[0].interiorMissSeconds = 0; },
    'unevaluable-leak-zero': r => { r.analysis.table[0].leakSeconds = 0; },
    'selected-operating-point': r => { r.analysis.operatingPointNotSelectable.selectedOperatingPoint = 'B0-default'; },
    'calibrated-leakage': r => { r.analysis.pilotLeakage.calibratedLeakage = true; },
    'coverage-below-floor-with-value': r => { const p = r.facts.points[1]; p.records[0].excludedWindows += 1000;
      r.analysis.table[1].excludedWindows += 1000; r.analysis.table[1].interiorMissSeconds = 0; },
  }, cases = [];
  for (const [name, mutate] of Object.entries(changes)) {
    const bad = structuredClone(canonical); mutate(bad); const path = resolve(dir, `${name}.json`);
    await writeFile(path, JSON.stringify(bad) + '\n', { mode: 0o600 });
    const child = spawnSync(process.execPath, [resolve(ROOT, CHECK), '--report', path], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
    if (child.error || child.status !== 1 || !child.stderr.includes('CAUSE=miss-first-analysis-rederivation')) fail('mutation-not-rejected');
    cases.push({ name, exit: child.status, rejectedBy: child.stderr.trim() });
  }
  return { ok: true, cases };
}
export const safeError = e => e.message?.startsWith('CAUSE=miss-first-') ? e.message : `CAUSE=miss-first-input-runtime:${e.code || e.name}`;
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { replay: { type: 'boolean' }, 'long-private': { type: 'string' } } });
    if (!v.replay || !v['long-private']) fail('replay-and-explicit-cache-required');
    const out = resolve(ROOT, PUBLIC);
    if (await realpath(dirname(out)) !== dirname(out)) fail('public-location');
    const st = await lstat(out).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
    if (st && (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1)) fail('public-alias');
    const previousReport = st ? await json(out) : null;
    const frozenCommit = previousReport?.schema === 'miss-first-operating-point@3' ? previousReport.registration.commit : undefined;
    const report = await derive(resolve(v['long-private']), frozenCommit), bytes = JSON.stringify(report, null, 2) + '\n';
    if (st) {
      const previous = await readFile(out, 'utf8');
      if (JSON.parse(previous).schema === 'miss-first-default-audit@1') {
        const archive = resolve(ROOT, '.quay/miss-first-initial-default-audit.json');
        await writeFile(archive, previous, { mode: 0o600, flag: 'wx' });
      } else equal(previous, bytes, 'existing-report-drift');
    }
    const temp = `${out}.${randomUUID()}.tmp`;
    try { await writeFile(temp, bytes, { flag: 'wx' }); await rename(temp, out); }
    finally { await unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
    console.log(JSON.stringify({ ok: true, primary: report.analysis.primary, byArm: report.analysis.byArm,
      points: report.analysis.table.length, operatingPointNotSelectable: true, reportSha256: hash(bytes), newInferenceCalls: 0 })); return 0;
  } catch (e) { console.error(safeError(e)); return 1; }
}
if (process.argv[1] && await realpath(resolve(process.argv[1])).catch(() => null) === fileURLToPath(import.meta.url)) process.exitCode = await main();
