#!/usr/bin/env node
// Aggregate-only reconciliation. Never reads PCM or re-scores acoustic delivery.
import { readFile, writeFile, mkdir, realpath, lstat, rename, unlink } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { userInfo } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { parseArgs, isDeepStrictEqual } from 'node:util';
export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/metric-caliber-alignment.json';
const SELF = 'tools/experiments/cascade/metric-caliber-alignment.mjs';
const CHECK = 'tools/experiments/cascade/check-metric-caliber-alignment.mjs';
const PRIOR = 'evidence/cascade/turn-taking-wrong-person.json';
const BASE = '0e8a83f9459fc7ce5e1506ab22baf6c9b68ae093';
const PROTECTED = ['evidence/cascade/miss-forgiveness-caliber.json', PRIOR, 'evidence/cascade/miss-first-operating-point.json'];
const RULE_SOURCES = ['tools/experiments/continuous/pilot-metrics.mjs', 'tools/experiments/continuous/run-oracle-routing.mjs',
  'tools/experiments/cascade/run-real-cascade.mjs', 'tools/experiments/cascade/turn-taking-wrong-person.mjs'];
const ARMS = ['B0', 'B1', 'B2'], RATE = 16000;
const SUPPORT = ['listeningSeconds', 'targetSeconds', 'targetKeptSeconds', 'nonTargetExclusiveActiveSeconds', 'falseKeepSeconds'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const sum = (xs, key) => xs.reduce((n, x) => n + x[key], 0);
const fail = reason => { throw new Error(`CAUSE=metric-alignment-${reason}`); };
const same = (a, b, reason) => { if (!isDeepStrictEqual(a, b)) fail(reason); };
// Cache belongs to the OS account, not a runner's disposable HOME. Explicit
// --private-cache still overrides it; no private location enters public evidence.
const defaultCache = () => join(userInfo().homedir, '.local', 'share', 'wesep-cascade-private', 'wesep-baseline-20261231-v4', 'heldout-outputs.json');
const samples = (seconds, field) => {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0 || Math.abs(seconds * RATE - Math.round(seconds * RATE)) > 1e-6) fail(`invalid-sample-duration:${field}`);
  return Math.round(seconds * RATE);
};
const count = (n, field) => { if (!Number.isSafeInteger(n) || n < 0) fail(`invalid-count:${field}`); return n; };
export function assertPublic(value) {
  if (Array.isArray(value)) return value.forEach(assertPublic);
  if (value && typeof value === 'object') return Object.entries(value).forEach(([k, v]) => {
    if (/^(audio|samples|embeddings?|frameScores|privatePath)$/i.test(k)) fail('privacy');
    assertPublic(v);
  });
  if (typeof value === 'string' && /\/(?:home|data)\/|file:\/\//.test(value)) fail('privacy');
  if (typeof value === 'number' && !Number.isFinite(value)) fail('nonfinite');
}
export async function protectedHashes() {
  const result = {};
  for (const p of [...PROTECTED, ...RULE_SOURCES]) {
    const frozen = execFileSync('git', ['show', `${BASE}:${p}`], { cwd: ROOT, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    const actual = hash(await readFile(resolve(ROOT, p)));
    if (actual !== hash(frozen)) fail('protected-bytes');
    result[p] = actual;
  }
  return result;
}
export const RULES = Object.freeze({
  priority: { delivery: 'outputRms / medianGain >= 0.01 on 320-sample frames split at target/unknown ownership boundaries; zeros retained in gain calibration',
    gain: 'one median output/input RMS ratio per arm on input-active exclusive-target subwindows, frozen per pool',
    forgiveness: 'raw missed samples minus min(raw missed samples,16000) per union target run; raw delivery is BEFORE forgiveness',
    leakage: 'median-gain normalized exclusive non-target subwindows; merge gaps <=3200 samples; sum event envelopes INCLUDING gaps',
    source: 'tools/experiments/cascade/turn-taking-wrong-person.mjs:127-187' },
  pilot: { delivery: 'raw whole-frame output RMS >= 0.01; kept intervals intersect target; no gain normalization or run forgiveness',
    gain: 'none: canonical raw output, not gain-adjusted listening WAV',
    leakage: 'raw falseKeepSeconds = kept intersect (nonTarget minus target), active durations only; gaps excluded',
    source: ['tools/experiments/continuous/run-oracle-routing.mjs:163-173', 'tools/experiments/continuous/pilot-metrics.mjs:172-184'] },
  distinction: 'Equal cardinalities do not identify equal sample sets. Aggregates cannot recover membership, intersection, symmetric difference or per-sample causal attribution.',
});
function familyValues(source, fields, prefix, convert) {
  const missingArtifacts = fields.filter(k => source?.[k] === undefined || source[k] === null).map(k => `${prefix}.${k}`);
  return { status: missingArtifacts.length ? 'not_computable' : 'computed', missingArtifacts,
    ...Object.fromEntries(fields.map(k => [k, missingArtifacts.includes(`${prefix}.${k}`) ? null : convert(source[k], k)])) };
}
export async function reconcile(pilotFacts, prior) {
  prior ||= await json(resolve(ROOT, PRIOR));
  if (!Array.isArray(pilotFacts) || pilotFacts.length !== 39 || prior.priority?.records?.length !== 39) fail('coverage');
  const key = r => `${r.recordOrdinal}:${r.arm}`, expected = new Set(Array.from({ length: 13 }, (_, i) => ARMS.map(a => `${i}:${a}`)).flat());
  for (const rows of [pilotFacts, prior.priority.records]) {
    const keys = rows.map(key); if (new Set(keys).size !== 39 || keys.some(k => !expected.has(k))) fail('coverage');
  }
  const rows = prior.priority.records.map(p => {
    const fact = pilotFacts.find(r => key(r) === key(p)), prefix = `heldout-outputs.json:primary:${key(p)}.metrics.support`;
    const pv = familyValues(fact.support, SUPPORT, prefix, samples);
    for (const [a, b] of [['listeningSamples', 'listeningSeconds'], ['targetSamples', 'targetSeconds'], ['exclusiveNonTargetSamples', 'nonTargetExclusiveActiveSeconds']]) {
      if (pv[b] === null || count(p[a], a) !== pv[b]) fail(`denominator:${key(p)}:${a}`);
    }
    const q = familyValues(p, ['targetSamples', 'missedSamples', 'countedMissSamples', 'forgivenSamples', 'leakSamples'], `priority:${key(p)}`, count);
    const deliveredSamples = q.targetSamples === null || q.missedSamples === null ? null : q.targetSamples - q.missedSamples;
    if (q.status === 'computed' && (deliveredSamples < 0 || q.missedSamples - q.forgivenSamples !== q.countedMissSamples ||
        sum(p.targetRuns, 'targetSamples') !== q.targetSamples || sum(p.targetRuns, 'missedSamples') !== q.missedSamples ||
        p.targetRuns.some(r => r.forgivenSamples !== Math.min(r.missedSamples, RATE)) || sum(p.targetRuns, 'countedMissSamples') !== q.countedMissSamples)) fail('priority-arithmetic');
    const targetKeptSamples = pv.targetKeptSeconds, falseKeepSamples = pv.falseKeepSeconds;
    if (targetKeptSamples !== null && targetKeptSamples > p.targetSamples || falseKeepSamples !== null && falseKeepSamples > p.exclusiveNonTargetSamples) fail('pilot-support');
    const delta = deliveredSamples === null || targetKeptSamples === null ? null : deliveredSamples - targetKeptSamples;
    const normalizedActive = Array.isArray(p.leakEvents) ? sum(p.leakEvents, 'activeSamples') : null;
    const leakDelta = q.leakSamples === null || falseKeepSamples === null ? null : q.leakSamples - falseKeepSamples;
    return { record: p.record, recordOrdinal: p.recordOrdinal, arm: p.arm, scene: p.scene,
      priority: { ...q, deliveredSamples, medianGain: prior.priority.arms.find(a => a.arm === p.arm).medianGain,
        missedTargetSeconds: q.countedMissSamples === null ? null : q.countedMissSamples / RATE,
        leakSeconds: q.leakSamples === null ? null : q.leakSamples / RATE,
        leakNormalization: 'median output/input gain; merged event envelope including gaps' },
      pilot: { status: pv.status, missingArtifacts: pv.missingArtifacts, targetKeptSamples, falseKeepSamples,
        targetKeptSeconds: targetKeptSamples === null ? null : targetKeptSamples / RATE,
        falseKeepSeconds: falseKeepSamples === null ? null : falseKeepSamples / RATE,
        leakNormalization: 'raw output RMS; active falseKeepSeconds; gaps excluded' },
      deliveryDeltaSamples: delta, deliveryDeltaSeconds: delta === null ? null : delta / RATE,
      attribution: { category: delta === 0 ? '一致' : 'unattributed',
        explanation: delta === 0 ? 'Raw delivered cardinalities agree; exact membership is unavailable.' : 'Counts differ (or a family value is missing); cached aggregates cannot distinguish gain normalization from whole-frame versus ownership-split delivery. No causal allocation guessed.',
        supportSet: 'denominator cardinalities match; membership identity is not established from counts',
        candidateRulesNotCausalProof: ['gain-normalization', 'delivery-predicate-and-ownership-window'] },
      forgivenessAttribution: { category: 'segment-forgiveness', forgivenSamples: q.forgivenSamples,
        explanation: 'Exactly reconciles priority raw miss versus counted miss; cannot explain the BEFORE-forgiveness delivery delta.' },
      sampleSetComparison: { status: 'not_computable', priorityDeliveredCardinality: deliveredSamples, pilotDeliveredCardinality: targetKeptSamples,
        intersectionSamples: null, symmetricDifferenceSamples: null, missingArtifacts: ['priority.deliveredSampleIntervals', 'pilot.keptIntervals'],
        constraint: 'No acoustic recomputation authorized; no PCM read or guessed sample location.' },
      leakDeltaSamples: leakDelta,
      leakAttribution: { status: leakDelta === null || normalizedActive === null ? 'not_computable' : 'computed-arithmetic-only',
        gainAndOwnershipDeltaSamples: falseKeepSamples === null || normalizedActive === null ? null : normalizedActive - falseKeepSamples,
        envelopeGapSamples: q.leakSamples === null || normalizedActive === null ? null : q.leakSamples - normalizedActive,
        explanation: 'Separates normalized-active minus raw-active (gain AND window rules, not gain alone) from envelope gaps; not a per-sample causal decomposition.' } };
  });
  const arms = ARMS.map(arm => {
    const rr = rows.filter(r => r.arm === arm), pp = prior.priority.records.filter(r => r.arm === arm);
    const denominators = { records: pp.length, listeningSamples: sum(pp, 'listeningSamples'), targetSamples: sum(pp, 'targetSamples'), exclusiveNonTargetSamples: sum(pp, 'exclusiveNonTargetSamples') };
    same(denominators, { records: 13, listeningSamples: 1939200, targetSamples: 587840, exclusiveNonTargetSamples: 258240 }, 'denominator-totals');
    const aggregate = (family, keys) => Object.fromEntries(keys.map(k => [k, rr.some(r => r[family][k] === null) ? null : sum(rr.map(r => r[family]), k)]));
    const priority = aggregate('priority', ['deliveredSamples', 'missedSamples', 'countedMissSamples', 'forgivenSamples', 'leakSamples']);
    priority.missedTargetSeconds = priority.countedMissSamples === null ? null : priority.countedMissSamples / RATE;
    priority.leakSeconds = priority.leakSamples === null ? null : priority.leakSamples / RATE;
    return { arm, denominators, priority, pilot: aggregate('pilot', ['targetKeptSamples', 'falseKeepSamples']),
      deliveryDeltaSamples: rr.some(r => r.deliveryDeltaSamples === null) ? null : sum(rr, 'deliveryDeltaSamples'),
      sampleSetComparison: 'not_computable', attribution: rr.some(r => r.deliveryDeltaSamples !== 0) ? 'unattributed' : '一致-counts-only' };
  });
  return { rows, arms, findings: Object.fromEntries(arms.map(a => {
    const rr = rows.filter(r => r.arm === a.arm);
    return [a.arm, rr.some(r => r.deliveryDeltaSamples === null) ? 'not_computable'
      : rr.every(r => r.deliveryDeltaSamples === 0) ? '一致-counts-only' : 'disagreement-confirmed'];
  })) };
}
async function sources() {
  return Object.fromEntries(await Promise.all([SELF, CHECK, ...RULE_SOURCES].map(async p => [p, hash(await readFile(resolve(ROOT, p)))])));
}
// Claim ledger is explicitly scoped: baseline values never stand in for V2 or gated outputs.
async function statements(arms) {
  const authoritative = arms.map(a => ({ arm: a.arm, rawMissSeconds: a.priority.missedSamples / RATE,
    missedTargetSeconds: a.priority.missedTargetSeconds, leakSeconds: a.priority.leakSeconds }));
  const specs = [
    ['miss-first-pilotLeakage', 'docs/experiments/miss-first-operating-point.md', 156, 164, 'B0 9.0 / B1 6.3 / B2 7.0 historical pilot leakage', false, 'retained', 'Same priority leakage is reaffirmed; historical only, never calibration or selection.'],
    ['baseline-recall', 'docs/experiments/real-cascade-comparison.md', 40, 44, 'B2 recall .915623 exceeds B0 .722373 and B1 .717474', true, 'withdraw-authoritative-comparison', 'Raw misses B0 1.24/B1 2.08/B2 3.10; counted misses B0 0/B1 0/B2 .10. Prior recall advantage is not a priority advantage. No new arm adjudication.'],
    ['baseline-leak-order', 'docs/experiments/real-cascade-comparison.md', 55, 55, 'B2 false-keep seconds rate is worse than B0/B1', true, 'revise', 'Priority leak B1 6.3 < B2 7.0 < B0 9.0. Only the B2 versus B0 leakage relation reverses; do not trade worse primary against secondary.'],
    ['baseline-budget-rates', 'docs/experiments/real-cascade-comparison.md', 34, 46, 'Raw false-keep and recall budgets determine the historical no_go', null, 'diagnostic-only', 'Historical budget outputs remain byte-identical, but are not a new priority decision. Priority uses per-event <=2 s and <=10 s/600 s; no production or prior-status re-adjudication.'],
    ['offline-baseline-table', 'docs/experiments/cascade-offline-diagnosis.md', 46, 50, 'No-gate B0/B1/B2 recall and false-keep comparisons', true, 'diagnostic-only', 'Same baseline replacement values as above; historical table is no longer authoritative for arm comparison.'],
    ['offline-gated-feasibility', 'docs/experiments/cascade-offline-diagnosis.md', 51, 55, 'B2 tau=.36-.37 has zero recall loss and severe<=2', null, 'not_computable', 'Missing priority gain-normalized delivery and leak statistics for each gated output; baseline values cannot substitute.'],
    ['offline-go-both', 'docs/experiments/cascade-offline-diagnosis.md', 69, 75, 'go-both investigation based on severe/recall feasibility', null, 'not_computable', 'No transfer of pilot-metric gate feasibility to priority; owner decides follow-up, not this audit.'],
    ['physical-rms-comparability', 'docs/experiments/cascade-recall-physical.md', 24, 31, 'Historical RMS scores are comparable to each other within the RMS column', null, 'narrow-to-diagnostic', 'Within-family descriptive comparability remains, but RMS cannot adjudicate arms under the sole priority authority. Exact-nonzero metrics are different diagnostics, not replacement priority truth.'],
    ['v2-placement-comparison', 'docs/experiments/cascade-v2.md', 104, 123, 'V2-minus-B2 recall -.0299802761 and false accept -.16 s; no superiority', null, 'not_computable', 'Different placement supports: target50.7 s/non-target30 s. Missing matched priority aggregates for V2 and placement-scored baselines; do not replace with 36.74 s/16.14 s pilot totals.'],
    ['physical-future-authority', 'docs/experiments/cascade-recall-physical.md', 82, 91, 'Future arm comparisons must consume placement.targetDeliveredRecall and placement.targetDroppedSeconds', null, 'narrow-to-diagnostic', 'Withdraw the exclusive future-authority instruction: exact-nonzero placement delivery remains a diagnostic, priority is the authority. These are not the pilot priority labels or allowance.'],
    ['physical-original-records', 'docs/experiments/cascade-recall-physical.md', 139, 144, 'Four original-GT B0/B2 RMS versus physical per-record comparisons', null, 'diagnostic-only', 'Each historical table row remains a diagnostic; raw pilot delivery is in this report by record. Nonzero output is not normalized RMS or counted priority miss.'],
    ['physical-placement-records', 'docs/experiments/cascade-recall-physical.md', 164, 175, 'Four placement/silence-adjusted B0/B2 per-record comparisons', null, 'not_computable', 'Missing priority aggregates on the placement/silence-adjusted support; old-label baseline numbers do not apply.'],
    ['activity-gate-comparison', 'docs/experiments/target-activity-gate-calibration.md', 44, 55, 'VAD/SV/diarization raw recall and false-keep budget comparison', null, 'not_computable', 'Same old-label support but activity decisions are NOT canonical TSE outputs; missing matched priority output aggregates. Historical activity readings remain diagnostic.'],
    ['activity-vad-parity', 'docs/experiments/target-activity-gate-calibration.md', 59, 113, 'T1/T2 VAD metric parity including targetKeptSeconds/falseKeepSeconds', false, 'diagnostic-only', 'Same-VAD numerical parity is retained as a diagnostic, not an arm superiority or priority assertion.'],
    ['decision-cluster-comparison', 'docs/experiments/decision-scoring.md', 5, 16, 'Cluster reduced non-target acceptance but lost target recall and increased unknown', null, 'not_computable', 'WindowThreshold/clusterNormalized are different outputs despite common pilot denominators. Missing matching priority delivery and leak aggregates.'],
    ['decision-tolerance-comparison', 'docs/experiments/decision-scoring-tolerance.md', 69, 90, 'Exploratory go with tolerance recall; candidate raw recall -9.696516059pp overall/-6.665742794pp P0', null, 'not_computable', 'Missing priority aggregates for these activity candidates; +/-0.5s expansion is not priority run forgiveness. No new go or reversal claim.'],
    ['target-decision-aggregate', 'docs/experiments/target-decision-offline.md', 52, 64, 'PerWindow overlap recall -23.989pp/solo FR +2.117pp; selfEnroll -1.375pp/+8.632pp', null, 'not_computable', 'Six calibration/five heldout activity records, not 13 primary canonical outputs. Priority counterpart unavailable; retain activity diagnostics only.'],
    ['target-decision-records', 'docs/experiments/target-decision-offline.md', 70, 104, 'Per-record perWindow/selfEnroll comparisons', null, 'not_computable', 'Different subset and activity outputs; each table row remains diagnostic, no baseline priority substitution.'],
    ['pit-recall-comparison', 'docs/experiments/pit-probe.md', 108, 140, 'PIT versus WeSep recall .669421 -> .993802, severe1 ->6; adjusted recall .518595', null, 'not_computable', 'Four P3 mixtures/new PIT outputs lack matched priority aggregates. SI-SDR criterion is distinct and unchanged; do not re-adjudicate PIT using baseline pilot totals.'],
    ['long-bucket-comparison', 'docs/experiments/long-target-probe.md', 17, 24, 'Long-bucket B0 RMS delivery .164524/dropped45.5 versus B2 .856041/dropped7.84', null, 'diagnostic-only', 'Amplitude-dependent historical RMS-kept diagnostic, not this pilot support or priority allowance accounting.'],
    ['long-record-comparisons', 'docs/experiments/long-target-probe.md', 30, 63, '32 per-file B0/B2 RMS delivered/dropped comparisons', null, 'diagnostic-only', 'Each retained row is a historical RMS-kept diagnostic; no claim that long-pool priority equals pilot priority totals.'],
    ['long-repeated-comparison', 'docs/experiments/real-cascade-comparison.md', 94, 96, 'Long-target B0/B2 delivery/dropped comparison repeated in baseline report', null, 'diagnostic-only', 'Retain numeric long-pool diagnostics only; not authority for pilot arm comparison.'],
    ['long-scale-normalization', 'docs/experiments/long-target-scale-invariant.md', 44, 63, 'Old69.151671pp B0 delivery deficit essentially disappears with normalized delivery', null, 'diagnostic-only', 'Normalized-delivery diagnostic is not priority missed-target allowance accounting. It does not prove the cause of every pilot disagreement.'],
    ['overlay-rms-comparisons', 'docs/experiments/long-target-overlay.md', 57, 150, 'B0/B2/B2prime aggregate and per-record whole-file RMS delivery alongside physical/SI-SDR columns', null, 'not_computable', 'Different overlay audio and supports; RMS is diagnostic and matching priority output aggregates are missing. Physical/SI-SDR diagnostics remain distinct.'],
  ];
  return Promise.all(specs.map(async ([id, path, startLine, endLine, originalClaim, reversal, disposition, authorityReading]) => {
    const bytes = await readFile(resolve(ROOT, path)), lines = bytes.toString('utf8').split('\n');
    const baselineApplicable = ['miss-first-pilotLeakage', 'baseline-recall', 'baseline-leak-order', 'baseline-budget-rates', 'offline-baseline-table'].includes(id);
    return { id, path, startLine, endLine, sourceSha256: hash(bytes), originalClaim,
      originalExcerpt: lines.slice(startLine - 1, endLine).join('\n'), authorityReading,
      baselineApplicable, authoritativeBaseline: baselineApplicable ? authoritative : null,
      reversal, disposition, missingArtifacts: disposition === 'not_computable' ? ['matching-output priority delivery/forgiveness/leak aggregates on the same label support'] : [] };
  }));
}
export async function derive({ privateCache = defaultCache() } = {}) {
  const protectedFiles = await protectedHashes(), prior = await json(resolve(ROOT, PRIOR));
  let raw;
  try { raw = await readFile(privateCache); } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return { schema: 'metric-caliber-alignment@1', status: 'not_computable', newInferenceCalls: 0, missingArtifacts: ['heldout-outputs.json'] };
  }
  if (hash(raw) !== prior.bindings.heldoutRowsSha256) fail('private-cache-sha');
  const cache = JSON.parse(raw), selected = cache.rows.filter(r => r.referenceRole === 'primary');
  const pilotFacts = selected.map(r => {
    if (r.split !== 'heldout' || r.metrics?.version !== 'continuous-pilot-metrics@1') fail('pilot-identity');
    const p = prior.priority.records.find(p => p.recordOrdinal === r.recordOrdinal && p.arm === r.arm);
    const receipt = cache.receipts.find(x => x.referenceRole === 'primary' && x.recordOrdinal === r.recordOrdinal && x.arm === r.arm);
    if (!p || r.scene !== p.scene || receipt?.inputSha256 !== p.inputSha256 || receipt?.canonicalWavSha256 !== p.outputSha256) fail('paired-output-identity');
    return { recordOrdinal: r.recordOrdinal, arm: r.arm, support: Object.fromEntries(SUPPORT.filter(k => r.metrics.support[k] !== undefined).map(k => [k, r.metrics.support[k]])) };
  });
  const result = await reconcile(pilotFacts, prior);
  const report = { schema: 'metric-caliber-alignment@1', status: 'complete', newInferenceCalls: 0, productionGo: false,
    authority: { soleAuthority: 'priority', pilotRole: 'diagnostic-only-no-arm-adjudication',
      basis: 'Owner preregistered choice before reconciliation; mapped utterance miss/leak constraints, never picked by favorable result.',
      scope: 'This pilot priority uses its frozen whole-run forgiveness; long-pool boundary-only refinement is not silently retrofitted.', newArmAdjudication: false },
    rules: RULES, bindings: { baselineCommit: BASE, protectedFiles, privateCacheSha256: hash(raw), sourceBindings: await sources() },
    pilotFacts, ...result, affectedStatements: await statements(result.arms),
    limitations: ['39 paired rows / 13 exposed nonindependent primary pilot recordings; no blind validation or listening claim.',
      'Raw delivery cardinality is NOT a sample set. Both cached families omit delivered/kept membership. Exact sample-wise attribution remains not_computable/unattributed.',
      'Gain normalization and ownership-split versus whole-frame rules both differ; source inspection alone cannot assign each missing sample to one cause.',
      'No new inference, PCM read, acoustic rescoring, uploads, changed thresholds, predecessor report edits or task-status adjudication.'] };
  assertPublic(report); return report;
}
export async function check({ reportPath = resolve(ROOT, PUBLIC), privateCache } = {}) {
  const report = await json(reportPath); assertPublic(report);
  const expected = await derive({ privateCache });
  if (expected.status !== 'complete') fail('not-computable:heldout-outputs.json');
  same(report, expected, 'rederivation');
  return { ok: true, records: 13, rows: 39, authority: 'priority', newInferenceCalls: 0, sampleSetAttribution: 'not_computable' };
}
export async function mutations({ privateCache = defaultCache() } = {}) {
  await check({ privateCache });
  const canonical = await json(resolve(ROOT, PUBLIC)), dir = resolve(ROOT, '.quay/metric-caliber-alignment-mutations');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const changes = {
    'b0-false-agreement': r => { r.findings.B0 = '一致-counts-only'; },
    'merged-leakage': r => { r.arms[0].pilot.falseKeepSamples = r.arms[0].priority.leakSamples; },
    'missing-record': r => { r.rows.splice(0, 1); },
    'invented-attribution': r => { r.rows.find(x => x.attribution.category === 'unattributed').attribution.category = 'gain-normalization'; },
  }, cases = [];
  for (const [name, mutate] of Object.entries(changes)) {
    const bad = structuredClone(canonical); mutate(bad); const path = resolve(dir, `${name}.json`);
    await writeFile(path, JSON.stringify(bad) + '\n', { mode: 0o600 });
    const child = spawnSync(process.execPath, [resolve(ROOT, CHECK), '--report', path, '--private-cache', privateCache], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
    if (child.error || child.status !== 1 || !child.stderr.includes('CAUSE=metric-alignment-rederivation')) fail('mutation-not-rejected');
    cases.push({ name, exit: child.status, rejectedBy: child.stderr.trim() });
  }
  return { ok: true, cases };
}
export const safeError = error => error.message?.startsWith('CAUSE=metric-alignment-') ? error.message : `CAUSE=metric-alignment-input-runtime:${error.code || error.name}`;
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { 'private-cache': { type: 'string' } } });
    const report = await derive({ privateCache: v['private-cache'] });
    if (report.status !== 'complete') fail('not-computable:heldout-outputs.json');
    const out = resolve(ROOT, PUBLIC);
    if (await realpath(dirname(out)) !== dirname(out)) fail('public-location');
    const st = await lstat(out).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
    if (st && (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1)) fail('public-alias');
    const temp = `${out}.${randomUUID()}.tmp`;
    try { await writeFile(temp, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); await rename(temp, out); }
    finally { await unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
    console.log(JSON.stringify({ ok: true, rows: report.rows.length, newInferenceCalls: 0, findings: report.findings, sampleSetAttribution: 'not_computable' })); return 0;
  } catch (error) { console.error(safeError(error)); return 1; }
}
if (process.argv[1] && await realpath(resolve(process.argv[1])).catch(() => null) === fileURLToPath(import.meta.url)) process.exitCode = await main();
