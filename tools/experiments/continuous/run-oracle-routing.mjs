#!/usr/bin/env node
// Offline pilot only. No network, training, production routing, or new approval authority.
import { readFile, writeFile, mkdir, realpath, lstat, rename, unlink } from 'node:fs/promises';
import { resolve, dirname, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { auditPilot, checkPilotApproval, decodePcm16, PROFILE, APPROVAL_SHA256, CONTRACT_SHA256, LABEL_CONVENTIONS } from './pilot-contract.mjs';
import { canonicalJson } from './check-policy-lock.mjs';
import { sha256, fail } from './validate-manifest.mjs';
import { evaluatePilotMetrics, quantileNearestRank, PILOT_METRIC_CONVENTIONS } from './pilot-metrics.mjs';
import { sourceMetrics, mergeIntervals } from './metrics.mjs';
import { register } from 'tsx/esm/api';
// The task's bare-node CLI also works on Node 22 without native TS stripping.
register();
const { loadModelPackage } = await import('../../../src/model.ts');
const { WeSepExtractor } = await import('../../../src/extractor.ts');

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const PUBLIC = 'evidence/continuous/oracle-routing-evaluation.json';
const OWNER = 'task/gap-oracle-overlap-routing-eval';
const ALLOWED = ['tools/experiments/continuous/run-oracle-routing.mjs', 'test/oracle-routing.test.ts', PUBLIC, 'tasks/gap-oracle-overlap-routing-eval.md'];
const digest = v => sha256(canonicalJson(v));
const f32bytes = v => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
const inside = (path, root) => { const r = relative(root, path); return !r || (r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r)); };
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const jsonBytes = v => JSON.stringify(v, null, 2) + '\n';
const err = name => fail('oracle-' + name);
export const ARMS = Object.freeze(['vad-wesep', 'target-gate-wesep', 'overlap-only-wesep']);
// A priori conventions: no search space, fitted parameters, or heldout-based selection.
export const LOCK = Object.freeze({ version: 'oracle-routing-pilot@1', sampleRate: 16000, frameSamples: 320,
  blockSamples: 32000, vadRms: .01, emittedRms: .01, threads: 1, referenceCapSamples: 160000,
  mergeGapSeconds: .2, quantile: 'nearest-rank-ceil(.95*n)', repetitions: 2,
  masking: 'sample-domain; fixed 2s context blocks, right zero padding trimmed to valid frames; no concatenation',
  routing: 'baseline=energy-VAD; target-gate=oracle-target; overlap-only=oracle-target-and-nonTarget, solo=exact-input',
  duty: 'tseDutyCycle=valid timeline context frames actually sent to model/listening frames; routedSampleFraction=output mask/listening frames; tseContextSeconds additionally includes right padding',
  unknown: 'oracle arms emit zero outside target support; report unknown separately',
  reference: 'primary3 and prespecified sensitivity4; first min(length,10s), never same-source oracle enrollment',
  failure: 'abort whole experiment; no mixture fallback',
  tuning: 'none; all conventions locked before any candidate inference; two repetitions are reproducibility checks only' });
const MODEL = Object.freeze({ onnx: '257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712',
  license: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
  notices: 'cd074d6f001b46f2b956550e68822856e0310b49fcba7ca7552f0e5e30fe9f1f',
  signoff: 'dfb9fa599741ca30e8c8c6f08cc319b578e71c7bd042fe4dfa012522313af9bd' });

export function assertReferenceRoles(reference) {
  if (!isDeepStrictEqual(reference, { primary: 'source-3', sensitivity: 'source-4', selection: 'prespecified-not-heldout-selected' }) &&
      !isDeepStrictEqual(reference, { primary: 'source-3', sensitivity: 'source-4' })) err('reference-role');
  return { sameRecordingOracleUsed: false, actualEnrollmentOnly: true };
}
export async function admit({ profile, specPath, manifestPath, modelDir } = {}) {
  if (profile !== PROFILE) err('profile-required');
  let spec, audit, frozen;
  try {
    spec = await checkPilotApproval(specPath);
    audit = await auditPilot({ specPath, manifestPath });
    frozen = await readJson(manifestPath);
  } catch (e) { err(typeof e.causeCode === 'string' ? e.causeCode : 'pilot-input'); }
  assertReferenceRoles(frozen.content.reference);
  // Package integrity is checked before starting ONNX sessions or opening candidate outputs.
  let pkg;
  try { pkg = await loadModelPackage(resolve(modelDir)); } catch { err('model-integrity'); }
  if (pkg.metadata.onnxSha256 !== MODEL.onnx || pkg.metadata.sourceRevision !== '4c899c49c300a83f9cfd0d06a4acde7894abae0c') err('model-identity');
  const bindings = {};
  for (const [name, expected] of [['LICENSE', MODEL.license], ['THIRD_PARTY_NOTICES', MODEL.notices]]) {
    let raw; try { raw = await readFile(resolve(modelDir, name)); } catch { err('model-license'); }
    if (sha256(raw) !== expected) err('model-license'); bindings[name] = sha256(raw);
  }
  const signoff = await readFile(resolve(ROOT, 'evidence/license-signoff.json'));
  if (sha256(signoff) !== MODEL.signoff || JSON.parse(signoff).residualRisksAccepted !== true) err('model-license-signoff');
  const sources = new Map();
  for (const s of frozen.content.selection) {
    const raw = await readFile(frozen.locations.sourcePaths[s.id]);
    if (sha256(raw) !== s.sha256) err('pilot-source-sha');
    sources.set(s.id, Float32Array.from(decodePcm16(raw)));
  }
  const references = ['primary', 'sensitivity'].map(role => {
    const id = frozen.content.reference[role], s = frozen.content.selection.find(s => s.id === id);
    if (!s || s.split !== 'enrollment' || s.identity !== 'A') err('reference-role');
    const samples = sources.get(id).slice(s.range[0], Math.min(s.range[1], s.range[0] + LOCK.referenceCapSamples));
    if (samples.length < 48000) err('reference-length');
    return { role, samples, sourceSha256: s.sha256, usedSha256: sha256(f32bytes(samples)), usedSamples: samples.length };
  });
  return { spec, audit, frozen, manifestDir: dirname(resolve(manifestPath)), sources, references,
    model: { onnxSha256: MODEL.onnx, metadataSha256: sha256(await readFile(resolve(modelDir, 'metadata.json'))),
      sumsSha256: sha256(await readFile(resolve(modelDir, 'sha256sums'))), licenseSha256: bindings.LICENSE,
      noticesSha256: bindings.THIRD_PARTY_NOTICES, riskAcceptanceSha256: MODEL.signoff,
      licenseStatus: 'owner-risk-acceptance; exact-checkpoint-redistribution-license-unconfirmed',
      sourceRevision: pkg.metadata.sourceRevision, family: pkg.metadata.family, outputNormalization: pkg.metadata.outputNormalization } };
}

function mask(intervals, length) {
  let ranges;
  try { ranges = mergeIntervals(intervals); } catch { err('label-boundary'); }
  const result = new Uint8Array(length);
  for (const [a, b] of ranges) {
    const start = Math.round(a * 16000), end = Math.round(b * 16000);
    if (end > length || start % 320 !== 0 || (end !== length && end % 320 !== 0) || Math.abs(start / 16000 - a) > 1e-8 || Math.abs(end / 16000 - b) > 1e-8) err('label-boundary');
    result.fill(1, start, end);
  }
  return result;
}
function energyMask(input, threshold) {
  const out = new Uint8Array(input.length);
  for (let start = 0; start < input.length; start += 320) {
    const end = Math.min(start + 320, input.length); let sum = 0;
    for (let i = start; i < end; i++) sum += input[i] ** 2;
    if (Math.sqrt(sum / (end - start)) >= threshold) out.fill(1, start, end);
  }
  return out;
}
const count = v => v.reduce((a, b) => a + b, 0);
function intervalsFromMask(value) {
  const intervals = []; let start = null;
  for (let i = 0; i <= value.length; i++) {
    if (value[i] && start === null) start = i;
    if (!value[i] && start !== null) { intervals.push([start / 16000, i / 16000]); start = null; }
  }
  return intervals;
}
export function routingMasks(input, label) {
  if (!(input instanceof Float32Array) || !input.length || !input.every(Number.isFinite) ||
      !label || label.reliableFrameTruth !== false || label.assumptionBased !== true ||
      label.identityProvenance !== 'fixed-selection-ownership' || label.activityProvenance?.version !== LABEL_CONVENTIONS.version ||
      label.activityProvenance?.precisionSeconds !== .02) err('label-boundary');
  const target = mask(label.target, input.length), other = mask(label.nonTarget, input.length), unknown = mask(label.unknown, input.length);
  if (target.some((v, i) => unknown[i] && (v || other[i]))) err('label-boundary');
  return { target, other, unknown, vad: energyMask(input, LOCK.vadRms),
    overlap: Uint8Array.from(target, (v, i) => v && other[i] ? 1 : 0),
    solo: Uint8Array.from(target, (v, i) => v && !other[i] ? 1 : 0) };
}
export async function routeRecord({ input, label, arm, infer }) {
  if (!ARMS.includes(arm)) err('arm');
  const masks = routingMasks(input, label), selected = arm === ARMS[0] ? masks.vad : arm === ARMS[1] ? masks.target : masks.overlap;
  const output = new Float32Array(input.length); let modelCalls = 0, contextSamples = 0, validModelSamples = 0;
  for (let start = 0; start < input.length; start += LOCK.blockSamples) {
    const end = Math.min(start + LOCK.blockSamples, input.length);
    if (!selected.subarray(start, end).some(Boolean)) continue;
    const block = new Float32Array(LOCK.blockSamples); block.set(input.subarray(start, end));
    let value;
    try { value = await infer(block); } catch { err('model-inference'); }
    if (!(value instanceof Float32Array) || value.length !== block.length || !value.every(Number.isFinite)) err('model-output');
    modelCalls++; contextSamples += block.length; validModelSamples += end - start;
    for (let i = start; i < end; i++) if (selected[i]) output[i] = value[i - start];
  }
  if (arm === ARMS[2]) for (let i = 0; i < input.length; i++) if (masks.solo[i]) output[i] = input[i];
  const soloExact = output.every((v, i) => !masks.solo[i] || Object.is(v, input[i]));
  const nonTargetZero = output.every((v, i) => masks.target[i] || v === 0);
  if ((arm === ARMS[2] && !soloExact) || (arm !== ARMS[0] && !nonTargetZero) || output.length !== input.length) err('timeline-invariant');
  return { output, modelCalls, modelSamples: count(selected), contextSamples, validModelSamples,
    invariants: { sameFrames: true, soloExact, nonTargetZero, noFallback: true }, masks };
}

function cuts(target, kept) {
  return target.map(([a, b]) => {
    const overlap = kept.map(([c, d]) => [Math.max(a, c), Math.min(b, d)]).filter(([c, d]) => c < d);
    return { onset: overlap.length ? overlap[0][0] - a : b - a,
      offset: overlap.length ? b - overlap.at(-1)[1] : b - a, missed: !overlap.length };
  });
}
export function scoreRecord({ input, label, result, scene, family, stems }) {
  const masks = routingMasks(input, label), emitted = energyMask(result.output, LOCK.emittedRms), kept = intervalsFromMask(emitted);
  const target = intervalsFromMask(masks.target), other = intervalsFromMask(masks.other), samples = cuts(target, kept);
  const exclusiveFalseKeep = Uint8Array.from(emitted, (v, i) => v && masks.other[i] && !masks.target[i] ? 1 : 0);
  const wrongPerson = mergeIntervals(intervalsFromMask(exclusiveFalseKeep), LOCK.mergeGapSeconds).map(([a, b]) => ({
    severity: 'severe', basis: 'emitted-energy-on-confirmed-exclusive-non-target-ownership; not intelligibility-or-human-listening-verification',
    startSeconds: a, endSeconds: b, spanSeconds: b - a }));
  const metrics = evaluatePilotMetrics({ targetIntervals: target, nonTargetIntervals: other, keptIntervals: kept,
    listeningSeconds: input.length / 16000, onsetCutsSeconds: samples.map(s => s.onset), offsetCutsSeconds: samples.map(s => s.offset),
    p0TargetIntervals: scene === 'P0' ? target : [], p3TargetIntervals: scene === 'P3' ? target : [],
    unknownSeconds: count(masks.unknown) / 16000 });
  let error = 0, signal = 0;
  for (let i = 0; i < input.length; i++) if (masks.solo[i]) { error += (result.output[i] - input[i]) ** 2; signal += input[i] ** 2; }
  const source = family === 'natural' || !stems ? { siSdriDb: null, retention: null, leakage: null,
    reason: family === 'natural' ? 'natural-no-independent-clean-stems' : 'no-independent-clean-stems' }
    : { ...sourceMetrics({ output: result.output, mixture: input, target: stems.target, interferer: stems.interferer,
      targetPresent: target.length > 0, independentSources: true }), reason: target.length ? 'synthetic-recipe-stems-only' : 'target-absent-SI-SDRi-null' };
  return { metrics, source, soloDistortionNmse: signal > 0 ? error / signal : null, soloSignalEnergy: signal, soloErrorEnergy: error,
    onsetCuts: samples.map(s => s.onset), offsetCuts: samples.map(s => s.offset), missedTargetSegments: samples.filter(s => s.missed).length,
    wrongPerson, modelSamples: result.modelSamples, modelCalls: result.modelCalls, contextSamples: result.contextSamples, validModelSamples: result.validModelSamples,
    returnLatencySeconds: null, returnMissed: false };
}
export function summarizeRows(rows) {
  const sum = key => rows.reduce((n, r) => n + (r.metrics.support[key] ?? 0), 0);
  const ratio = (n, d, scale = 1) => d ? n / d * scale : null;
  const events = rows.reduce((n, r) => n + r.metrics.counts.falseKeepEvents, 0), listening = sum('listeningSeconds');
  const error = rows.reduce((n, r) => n + (r.soloErrorEnergy ?? 0), 0), signal = rows.reduce((n, r) => n + (r.soloSignalEnergy ?? 0), 0);
  const sourceValues = rows.map(r => r.source?.siSdriDb).filter(v => typeof v === 'number');
  return { falseKeepSecondsPerNonTargetActiveMinute: ratio(sum('falseKeepSeconds'), sum('nonTargetExclusiveActiveSeconds'), 60),
    falseKeepEventsPerListeningHour: ratio(events, listening, 3600), targetDurationRecall: ratio(sum('targetKeptSeconds'), sum('targetSeconds')),
    targetDurationRecallP0: ratio(sum('p0TargetKeptSeconds'), sum('p0TargetSeconds')), targetDurationRecallP3: ratio(sum('p3TargetKeptSeconds'), sum('p3TargetSeconds')),
    p95OnsetCutSeconds: quantileNearestRank(rows.flatMap(r => r.onsetCuts)), p95OffsetCutSeconds: quantileNearestRank(rows.flatMap(r => r.offsetCuts)),
    onsetCutSamples: rows.flatMap(r => r.onsetCuts).length, offsetCutSamples: rows.flatMap(r => r.offsetCuts).length,
    missedTargetSegments: rows.reduce((n, r) => n + (r.missedTargetSegments ?? 0), 0),
    unknownSeconds: sum('unknownSeconds'), unknownRate: ratio(sum('unknownSeconds'), listening),
    falseKeepEvents: events, falseKeepSeconds: sum('falseKeepSeconds'), nonTargetExclusiveActiveSeconds: sum('nonTargetExclusiveActiveSeconds'),
    targetSeconds: sum('targetSeconds'), listeningSeconds: listening, recordCount: rows.length,
    tseDutyCycle: ratio(rows.reduce((n, r) => n + (r.validModelSamples ?? 0), 0), listening * 16000),
    routedSampleFraction: ratio(rows.reduce((n, r) => n + r.modelSamples, 0), listening * 16000),
    tseContextSeconds: rows.reduce((n, r) => n + (r.contextSamples ?? 0), 0) / 16000,
    modelCalls: rows.reduce((n, r) => n + (r.modelCalls ?? 0), 0), soloDistortionNmse: ratio(error, signal),
    applicableSiSdriMeanDb: sourceValues.length ? sourceValues.reduce((a, b) => a + b, 0) / sourceValues.length : null,
    applicableSourceMetricRecords: sourceValues.length, severeWrongPersonEvents: rows.reduce((n, r) => n + r.wrongPerson.length, 0),
    p95OfflineOnsetLatencySeconds: quantileNearestRank(rows.flatMap(r => r.onsetCuts)),
    p95ReturnLatencySeconds: quantileNearestRank(rows.map(r => r.returnLatencySeconds).filter(v => typeof v === 'number')),
    returnMissedRecords: rows.filter(r => r.returnMissed).length,
    ci: null, ciReason: 'known stored-event groups are not certified independent sessions; small fixed exposed pilot, no population CI claimed' };
}
const BUDGETS = [
  ['falseKeepSecondsPerNonTargetActiveMinute', '<=', .5, 'seconds/exclusive-non-target-active-minute'],
  ['falseKeepEventsPerListeningHour', '<=', 6, 'events/playback-listening-hour'],
  ['targetDurationRecall', '>=', .90, 'target-active-fraction'], ['targetDurationRecallP0', '>=', .95, 'P0-target-active-fraction'],
  ['targetDurationRecallP3', '>=', .85, 'P3-target-active-fraction'], ['p95OnsetCutSeconds', '<=', .25, 'seconds'], ['p95OffsetCutSeconds', '<=', .30, 'seconds'],
];
export function budgetDecision(metrics) {
  const items = BUDGETS.map(([metric, operator, limit, unit]) => ({ metric, operator, limit, unit, value: metrics[metric],
    verdict: metrics[metric] === null ? 'not_evaluable' : (operator === '<=' ? metrics[metric] <= limit : metrics[metric] >= limit) ? 'pass' : 'fail' }));
  return { items, severeWrongPersonEvents: metrics.severeWrongPersonEvents ?? 0,
    decision: items.some(v => v.verdict === 'fail') || metrics.severeWrongPersonEvents > 0 ? 'no_go' : items.some(v => v.verdict === 'not_evaluable') ? 'not_evaluable' : 'pilot_go' };
}
function syntheticStems(recipe, content, sources, headroom) {
  if (recipe.family !== 'synthetic' || recipe.cleanStemAvailable === false) return null;
  const target = new Float32Array(recipe.durationSamples), interferer = new Float32Array(recipe.durationSamples);
  for (const p of recipe.parts) {
    const s = content.selection.find(s => s.id === p.sourceId), output = s.identity === 'A' ? target : interferer, input = sources.get(s.id);
    for (let i = p.range[0]; i < p.range[1]; i++) output[p.offsetSamples + i - p.range[0]] += input[i] * p.gain * headroom;
  }
  return { target, interferer };
}
export async function privateDestination(path) {
  if (typeof path !== 'string') err('private-output');
  const absolute = resolve(path), actual = resolve(await realpath(dirname(absolute)), relative(dirname(absolute), absolute));
  // Protect every linked checkout, including the primary store checkout, not just this worker.
  const registered = execFileSync('git', ['-C', ROOT, 'worktree', 'list', '--porcelain', '-z'], { encoding: 'utf8' })
    .split('\0').filter(s => s.startsWith('worktree ')).map(s => s.slice(9));
  for (const checkout of registered) if (inside(actual, await realpath(checkout))) err('private-output-in-repo');
  if (await lstat(absolute).catch(e => { if (e.code !== 'ENOENT') throw e; return null; })) err('private-output-exists');
  return absolute;
}
const sourceFiles = ['tools/experiments/continuous/run-oracle-routing.mjs', 'tools/experiments/continuous/pilot-contract.mjs',
  'tools/experiments/continuous/pilot-metrics.mjs', 'tools/experiments/continuous/metrics.mjs', 'src/extractor.ts', 'src/model.ts', 'src/runtime/node.ts'];
async function implementationBindings() { return Object.fromEntries(await Promise.all(sourceFiles.map(async p => [p, sha256(await readFile(resolve(ROOT, p)))]))); }

export async function runExperiment(options) {
  const admission = await admit(options), { frozen, references, model, audit, sources } = admission;
  const destination = await privateDestination(options.audioDir), implementation = await implementationBindings();
  const lock = { conventions: LOCK, labelConventions: LABEL_CONVENTIONS, metrics: PILOT_METRIC_CONVENTIONS,
    approvalSha256: APPROVAL_SHA256, contractSha256: CONTRACT_SHA256, corpusBindings: audit.bindings,
    references: references.map(({ role, sourceSha256, usedSha256, usedSamples }) => ({ role, sourceSha256, usedSha256, usedSamples })),
    model, implementation, selection: 'all non-enrollment records, calibration first then fixed-heldout; no selection from results' };
  // This durable lock is written before extractor creation and BEFORE any heldout inference.
  await mkdir(destination, { mode: 0o700 });
  await writeFile(resolve(destination, 'pre-run-lock.json'), jsonBytes(lock), { mode: 0o600, flag: 'wx' });
  let extractor;
  try { extractor = await WeSepExtractor.load({ modelDir: resolve(options.modelDir), threads: LOCK.threads }); } catch { err('model-startup'); }
  const info = extractor.info();
  if (info.modelSha256 !== MODEL.onnx || info.threads !== 1) err('model-identity');
  const records = frozen.content.manifest.filter(r => r.split !== 'enrollment').sort((a, b) => (a.split === 'calibration' ? 0 : 1) - (b.split === 'calibration' ? 0 : 1));
  const runs = [], receipts = [], startedAt = new Date().toISOString(), started = performance.now();
  // WeSepExtractor/NodeRuntime expose no disposal API. This local process owns
  // the cached ONNX session; do not invent a cleanup call that masks failures.
  {
    for (let repeat = 0; repeat < LOCK.repetitions; repeat++) {
      const rows = [], outputs = [], severe = [];
      for (const reference of references) for (let record = 0; record < records.length; record++) {
        const r = records[record], recipe = frozen.content.recipes.find(v => v.id === r.id), label = frozen.content.labels.find(v => v.recordId === r.id);
        const raw = await readFile(resolve(frozen.locations.assetRoot, r.asset));
        if (sha256(raw) !== r.sha256) err('pilot-asset-drift');
        const input = Float32Array.from(decodePcm16(raw));
        if (input.length !== r.durationSamples) err('timeline-invariant');
        const stems = syntheticStems(recipe, frozen.content, sources, r.headroom);
        for (const arm of ARMS) {
          const result = await routeRecord({ input, label, arm, infer: async mixture => (await extractor.extract({ mixture, reference: reference.samples })).audio });
          const score = scoreRecord({ input, label, result, scene: r.scene, family: r.family, stems });
          if (r.scene === 'return') {
            const second = recipe.parts[1].offsetSamples / 16000;
            const returns = label.target.filter(([a]) => a >= second), kept = intervalsFromMask(energyMask(result.output, LOCK.emittedRms));
            const retained = kept.flatMap(([a,b]) => returns.map(([c,d]) => [Math.max(a,c), Math.min(b,d)])).filter(([a,b]) => a < b);
            score.returnLatencySeconds = returns.length && retained.length ? retained[0][0] - returns[0][0] : null;
            score.returnMissed = returns.length > 0 && !retained.length;
          }
          const key = { referenceRole: reference.role, arm, recordOrdinal: record, scene: r.scene, family: r.family, split: r.split };
          const out = { ...key, inputSha256: r.sha256, outputSha256: sha256(f32bytes(result.output)), frames: input.length,
            ...result.invariants, modelCalls: result.modelCalls, source: score.source, soloDistortionNmse: score.soloDistortionNmse };
          const name = `${repeat}-${reference.role}-${record}-${arm}.f32`;
          await writeFile(resolve(destination, name), f32bytes(result.output), { mode: 0o600, flag: 'wx' });
          if (sha256(await readFile(resolve(destination, name))) !== out.outputSha256) err('output-drift');
          receipts.push({ repeat, name, ...out, metrics: score.metrics, wrongPerson: score.wrongPerson,
            onsetCuts: score.onsetCuts, offsetCuts: score.offsetCuts });
          for (const [eventOrdinal, event] of score.wrongPerson.entries()) severe.push({ ...key, eventOrdinal, severity: 'severe',
            spanSeconds: event.spanSeconds, basis: event.basis });
          rows.push({ ...key, ...score }); outputs.push(out);
        }
      }
      const groups = [];
      for (const reference of references) for (const arm of ARMS) {
        const armRows = rows.filter(r => r.referenceRole === reference.role && r.arm === arm);
        for (const split of ['calibration', 'heldout']) {
          const splitRows = armRows.filter(r => r.split === split);
          const summary = summarizeRows(splitRows);
          groups.push({ referenceRole: reference.role, arm, split, scene: 'all', family: 'all', summary, budget: budgetDecision(summary) });
          for (const scene of ['silence','environment','P0','P1','P2','P3','P4','return']) for (const family of ['natural','synthetic']) {
            const selected = splitRows.filter(r => r.scene === scene && r.family === family);
            groups.push({ referenceRole: reference.role, arm, split, scene, family, summary: summarizeRows(selected),
              availability: selected.length ? 'measured-on-research-labels' : 'unverified-or-no-support' });
          }
        }
      }
      runs.push({ outputs, groups, severe });
      process.stderr.write(`oracle-run-complete repeat=${repeat + 1} outputs=${outputs.length}\n`);
    }
  }
  if (!isDeepStrictEqual(runs[0], runs[1])) err('reproducibility');
  if (!isDeepStrictEqual(implementation, await implementationBindings())) err('implementation-drift');
  // Re-audit input/source identities after inference, too; never certify a mid-run mutation.
  const finalAdmission = await admit(options);
  if (!isDeepStrictEqual(audit, finalAdmission.audit) || !isDeepStrictEqual(model, finalAdmission.model)) err('input-drift');
  const { outputs, groups, severe } = runs[0];
  const primaryHybrid = groups.find(g => g.referenceRole === 'primary' && g.arm === ARMS[2] && g.split === 'heldout' && g.scene === 'all');
  const heldout = groups.filter(g => g.split === 'heldout' && g.scene === 'all');
  const worstGroups = [];
  for (const reference of references) for (const arm of ARMS) for (const [metric, direction] of [['targetDurationRecall','min'],['targetDurationRecallP0','min'],['targetDurationRecallP3','min'],
    ['soloDistortionNmse','max'],['applicableSiSdriMeanDb','min'],['falseKeepSecondsPerNonTargetActiveMinute','max'],
    ['falseKeepEventsPerListeningHour','max'],['p95OnsetCutSeconds','max'],['p95OffsetCutSeconds','max'],
    ['p95OfflineOnsetLatencySeconds','max'],['p95ReturnLatencySeconds','max'],['tseDutyCycle','max']]) {
    const candidates = groups.filter(g => g.referenceRole === reference.role && g.arm === arm && g.split === 'heldout' && g.scene !== 'all' && g.summary[metric] !== null);
    candidates.sort((a,b) => direction === 'min' ? a.summary[metric] - b.summary[metric] : b.summary[metric] - a.summary[metric]);
    worstGroups.push({ referenceRole: reference.role, arm, metric, direction, scene: candidates[0]?.scene ?? null, family: candidates[0]?.family ?? null, value: candidates[0]?.summary[metric] ?? null });
  }
  const gains = heldout.filter(g => g.arm !== ARMS[0]).map(g => {
    const base = heldout.find(b => b.referenceRole === g.referenceRole && b.arm === ARMS[0]);
    return { referenceRole: g.referenceRole, arm: g.arm,
      soloDistortionNmseReduction: base.summary.soloDistortionNmse - g.summary.soloDistortionNmse,
      falseKeepSecondsPerMinuteReduction: base.summary.falseKeepSecondsPerNonTargetActiveMinute - g.summary.falseKeepSecondsPerNonTargetActiveMinute,
      targetRecallDelta: g.summary.targetDurationRecall - base.summary.targetDurationRecall,
      tseDutyCycleReduction: base.summary.tseDutyCycle - g.summary.tseDutyCycle };
  });
  const body = { schema: 'wesep-continuous/oracle-routing-evaluation@1', profile: PROFILE, experimentStatus: 'complete',
    pilotDecision: primaryHybrid.budget.decision, decisionScope: 'primary overlap-only arm on all fixed heldout; every arm/reference also reported',
    productionGo: false, inferentialStatus: 'insufficient_evidence',
    scope: 'Given frozen research labels only: oracle upper-bound mechanism, not a deployable detector or production guarantee.',
    lock, lockSha256: digest(lock), modelRuntime: { name: info.runtime.name, version: info.runtime.version, threads: info.threads },
    vad: { identity: 'local-frame-rms@1', implementationSha256: implementation['tools/experiments/continuous/run-oracle-routing.mjs'],
      sampleRate: 16000, frameSamples: 320, threshold: .01, applicability: 'language-independent energy proxy; not a neural VAD; noise/quiet-speech errors possible; no calibrated activity detector claim' },
    referencePolicy: assertReferenceRoles(frozen.content.reference),
    support: audit.support, limitations: [...audit.limitations, 'same-recording-oracle-reference-not-used-or-counted-as-actual-enrollment',
      'false-keeps-and-severe-events-are-energy-ownership-proxies-not-human-intelligibility-confirmation',
      'offline-onset-and-return-delay-not-compute-or-streaming-latency', '2s-block-context-padding-not-streaming',
      'no-certified-independent-session-CI', 'natural-source-dependent-metrics-null', 'silence-digital-zeros-not-natural-environment',
      'reference4-first-10s-prespecified-cap', 'output-energy-activity-fixed-before-inference-no-threshold-search'],
    reproducibility: { repetitions: 2, baselineDoubleRun: true, allArmsIdentical: true, stableArtifact: 'float32-le output samples and deterministic metrics; no timing/path/resource fields',
      runDigests: runs.map(digest) }, outputs, groups, worstGroups, gains, severeWrongPersonCases: severe,
    ci: null, ciReason: 'Known grouping components are not certified independent sessions; no inferential interval is justified by this small exposed pilot.' };
  const report = { ...body, stableSha256: digest(body) };
  assertPublicReport(report);
  const receipt = { schema: 'wesep-continuous/oracle-private-receipt@1', startedAt, finishedAt: new Date().toISOString(),
    wallSeconds: (performance.now() - started) / 1000, process: { pid: process.pid, node: process.version },
    locators: { manifest: resolve(options.manifestPath), model: resolve(options.modelDir), audio: destination },
    reportSha256: sha256(jsonBytes(report)), stableSha256: report.stableSha256, preRunLockSha256: sha256(jsonBytes(lock)),
    format: 'each .f32 is raw little-endian IEEE754 float32 mono 16000Hz; length=frames*4; not WAV', outputs: receipts };
  await writeFile(resolve(destination, 'receipt.json'), jsonBytes(receipt), { mode: 0o600, flag: 'wx' });
  return { report, receipt };
}

// Closed public tree: every nested value has a declared shape; no private label/event timelines.
const number = 'number', string = 'string', boolean = 'boolean', nullableNumber = ['nullable', number];
const summaryShape = Object.fromEntries(['falseKeepSecondsPerNonTargetActiveMinute','falseKeepEventsPerListeningHour','targetDurationRecall','targetDurationRecallP0','targetDurationRecallP3',
  'p95OnsetCutSeconds','p95OffsetCutSeconds','unknownRate','tseDutyCycle','routedSampleFraction','soloDistortionNmse','applicableSiSdriMeanDb','p95OfflineOnsetLatencySeconds','p95ReturnLatencySeconds','ci'].map(k => [k, nullableNumber]));
for (const k of ['onsetCutSamples','offsetCutSamples','missedTargetSegments','unknownSeconds','falseKeepEvents','falseKeepSeconds','nonTargetExclusiveActiveSeconds','targetSeconds','listeningSeconds','recordCount',
  'tseContextSeconds','modelCalls','applicableSourceMetricRecords','severeWrongPersonEvents','returnMissedRecords']) summaryShape[k] = number;
summaryShape.ciReason = string;
const keyShape = { referenceRole: string, arm: string, recordOrdinal: number, scene: string, family: string, split: string };
const budgetShape = { items: ['array', { metric: string, operator: string, limit: number, unit: string, value: nullableNumber, verdict: string }], severeWrongPersonEvents: number, decision: string };
function shape(v, spec) {
  if (Array.isArray(spec)) {
    if (spec[0] === 'nullable' && v === null) return;
    if (spec[0] === 'nullable') return shape(v, spec[1]);
    if (!Array.isArray(v)) err('public-payload'); for (const item of v) shape(item, spec[1]); return;
  }
  if (typeof spec === 'string') { if (typeof v !== spec || (spec === number && !Number.isFinite(v))) err('public-payload'); return; }
  if (!v || Array.isArray(v) || typeof v !== 'object' || Object.keys(v).some(k => !Object.hasOwn(spec,k)) || Object.keys(spec).some(k => !Object.hasOwn(v,k))) err('public-payload');
  for (const k of Object.keys(spec)) shape(v[k], spec[k]);
}
export function assertPublicReport(v) {
  const top = ['schema','profile','experimentStatus','pilotDecision','decisionScope','productionGo','inferentialStatus','scope','lock','lockSha256','modelRuntime','vad','referencePolicy','support','limitations',
    'reproducibility','outputs','groups','worstGroups','gains','severeWrongPersonCases','ci','ciReason','stableSha256'];
  if (!v || Object.keys(v).sort().join('|') !== top.sort().join('|') || v.schema !== 'wesep-continuous/oracle-routing-evaluation@1' || v.productionGo !== false || v.experimentStatus !== 'complete') err('public-payload');
  for (const key of ['schema','profile','experimentStatus','pilotDecision','decisionScope','inferentialStatus','scope','lockSha256','ciReason','stableSha256']) shape(v[key], string);
  shape(v.lock?.selection, string);
  // Upstream report validator owns the nested support schema; all other variable trees are closed below.
  if (v.profile !== PROFILE || v.lock.approvalSha256 !== APPROVAL_SHA256 || v.lock.contractSha256 !== CONTRACT_SHA256 ||
      !isDeepStrictEqual(v.lock.conventions, LOCK) || !isDeepStrictEqual(v.lock.labelConventions, LABEL_CONVENTIONS) || !isDeepStrictEqual(v.lock.metrics, PILOT_METRIC_CONVENTIONS)) err('public-payload');
  const lockKeys = ['conventions','labelConventions','metrics','approvalSha256','contractSha256','corpusBindings','references','model','implementation','selection'];
  if (Object.keys(v.lock).sort().join('|') !== lockKeys.sort().join('|')) err('public-payload');
  shape(v.lock.corpusBindings, Object.fromEntries(['content','manifest','labels','recipe','selection','sourceGroup','approval','contract'].map(k => [k,string])));
  shape(v.lock.references, ['array', { role:string, sourceSha256:string, usedSha256:string, usedSamples:number }]);
  shape(v.lock.model, Object.fromEntries(['onnxSha256','metadataSha256','sumsSha256','licenseSha256','noticesSha256','riskAcceptanceSha256','licenseStatus','sourceRevision','family','outputNormalization'].map(k => [k,string])));
  shape(v.lock.implementation, Object.fromEntries(sourceFiles.map(k => [k,string])));
  const sourceShape = { siSdriDb:nullableNumber, retention:nullableNumber, leakage:nullableNumber, reason:string };
  for (const row of v.outputs) {
    const spec = { ...keyShape, inputSha256:string, outputSha256:string, frames:number, sameFrames:boolean, soloExact:boolean, nonTargetZero:boolean, noFallback:boolean, modelCalls:number, source:sourceShape, soloDistortionNmse:nullableNumber };
    if (Object.hasOwn(row.source,'noOp')) spec.source = { ...sourceShape, noOp:boolean, qualityRejected:boolean, policy:string };
    shape(row,spec);
  }
  for (const group of v.groups) {
    const spec = { referenceRole:string, arm:string, split:string, scene:string, family:string, summary:summaryShape };
    if (group.scene === 'all') spec.budget = budgetShape; else spec.availability = string;
    shape(group,spec);
  }
  shape(v.severeWrongPersonCases, ['array', { ...keyShape, eventOrdinal:number, severity:string, spanSeconds:number, basis:string }]);
  shape(v.worstGroups, ['array', { referenceRole:string, arm:string, metric:string, direction:string, scene:['nullable',string], family:['nullable',string], value:nullableNumber }]);
  shape(v.gains, ['array', { referenceRole:string, arm:string, soloDistortionNmseReduction:nullableNumber, falseKeepSecondsPerMinuteReduction:nullableNumber, targetRecallDelta:nullableNumber, tseDutyCycleReduction:nullableNumber }]);
  shape(v.modelRuntime,{name:string,version:['nullable',string],threads:number});
  shape(v.vad,{identity:string,implementationSha256:string,sampleRate:number,frameSamples:number,threshold:number,applicability:string});
  shape(v.referencePolicy,{sameRecordingOracleUsed:boolean,actualEnrollmentOnly:boolean});
  shape(v.reproducibility,{repetitions:number,baselineDoubleRun:boolean,allArmsIdentical:boolean,stableArtifact:string,runDigests:['array',string]});
  // Immutable aggregate support comes directly from the frozen upstream audit, never arbitrary nested metadata.
  const supportSpec = {sourceCount:number,knownSourceComponents:number,sourceSeconds:number,playbackSeconds:number,
    splitCounts:{enrollment:number,calibration:number,heldout:number},sceneCounts:{},bySplit:{},fixedHeldout:boolean,untouchedBlindtest:boolean};
  for(const s of ['silence','environment','P0','P1','P2','P3','P4','return'])supportSpec.sceneCounts[s]={natural:number,synthetic:number};
  for(const s of ['enrollment','calibration','heldout'])supportSpec.bySplit[s]=Object.fromEntries(['sourceSeconds','naturalPlaybackSeconds','syntheticPlaybackSeconds','targetToolActivePlaybackSeconds','nonTargetToolActivePlaybackSeconds','unknownPlaybackSeconds'].map(k=>[k,number]));
  shape(v.support,supportSpec); shape(v.limitations,['array',string]);
  const {stableSha256,...body}=v;
  if (stableSha256 !== digest(body) || v.lockSha256 !== digest(v.lock) || v.ci !== null) err('public-digest');
}
export async function checkScope(root, injected) {
  let entries = injected;
  if (!entries) {
    const git = (...args) => execFileSync('git',['-C',root,...args],{encoding:'utf8',maxBuffer:16*1024*1024});
    if (git('branch','--show-current').trim() !== OWNER) return {ok:true,evaluated:false,reason:'not-owner-task-branch'};
    const base = git('merge-base','develop','HEAD').trim();
    const paths = new Set([...git('diff','--name-only','-z',base).split('\0'),...git('ls-files','--others','--exclude-standard','-z').split('\0')].filter(Boolean));
    entries = await Promise.all([...paths].map(async path => ({path,bytes:await readFile(resolve(root,path),'utf8').catch(()=> '')})));
  }
  const violations=[];
  for(const {path,bytes} of entries) {
    if(!ALLOWED.includes(path))violations.push('scope');
    if(path===PUBLIC)try{assertPublicReport(JSON.parse(bytes));}catch{violations.push('public-payload');}
    if(/\.(wav|mp3|m4a|f32|onnx|npz)$/i.test(path))violations.push('media');
    if(bytes.includes(['PRIVATE','SENTINEL'].join('_'))&&path!==ALLOWED[1])violations.push('private-sentinel');
  }
  return {ok:violations.length===0,evaluated:true,checkedFiles:entries.length,violations};
}
async function publicDestination(path) {
  const out=resolve(path);
  if(out!==resolve(ROOT,PUBLIC)||resolve(await realpath(dirname(out)),relative(dirname(out),out))!==resolve(await realpath(ROOT),PUBLIC))err('public-output-location');
  const info=await lstat(out).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
  if(info&&(!info.isFile()||info.isSymbolicLink()||info.nlink!==1))err('output-alias');
  if(info)try{assertPublicReport(await readJson(out));}catch{err('output-alias');}
  return out;
}
export async function main(args=process.argv.slice(2)) {
  try {
    let v;try{v=parseArgs({args,strict:true,options:{profile:{type:'string'},'pilot-contract':{type:'string'},manifest:{type:'string'},model:{type:'string'},'audio-dir':{type:'string'},out:{type:'string'}}}).values;}catch{err('arguments');}
    if(!v['pilot-contract']||!v.manifest||!v.model||!v['audio-dir']||!v.out)err('arguments');
    const out=await publicDestination(v.out);
    const {report}=await runExperiment({profile:v.profile,specPath:v['pilot-contract'],manifestPath:v.manifest,modelDir:v.model,audioDir:v['audio-dir']});
    const temporary=resolve(dirname(out),`.oracle-report-${randomUUID()}.tmp`);
    try{await writeFile(temporary,jsonBytes(report),{mode:0o600,flag:'wx'});await rename(temporary,out);}finally{await unlink(temporary).catch(()=>{});}
    process.stdout.write(jsonBytes({experimentStatus:report.experimentStatus,pilotDecision:report.pilotDecision,stableSha256:report.stableSha256,outputs:report.outputs.length}));return 0;
  }catch(e){const cause=typeof e.causeCode==='string'&&/^oracle-[a-z-]+$/.test(e.causeCode)?e.causeCode:'oracle-input';
    process.stderr.write(`CAUSE=${cause}\n`);process.stdout.write(jsonBytes({experimentStatus:'refused',scoringComplete:false,cause}));return 1;}
}
if(process.argv[1]&&resolve(process.argv[1])===SELF)process.exitCode=await main();
