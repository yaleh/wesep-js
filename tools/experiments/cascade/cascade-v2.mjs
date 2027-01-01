// Placement-only truth and four-state execution. Predictions never construct truth.
import { readFile, writeFile, readdir, lstat, realpath, rename, unlink } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { privateDirectory, checkModels } from '../continuous/run-activity-gates.mjs';
import { mergeIntervals } from '../continuous/metrics.mjs';
const intersectIntervals = (left, right) => mergeIntervals(left.flatMap(([a,b]) => right.map(([c,d]) => [Math.max(a,c),Math.min(b,d)]).filter(([a,b]) => a < b)));
const subtractIntervals = (left, right) => {
  let remaining = left;
  for (const [c,d] of right) remaining = remaining.flatMap(([a,b]) => c >= b || d <= a ? [[a,b]] : [[a,Math.min(b,c)],[Math.max(a,d),b]].filter(([a,b]) => a < b));
  return remaining;
};
import { scoreCluster } from './score-clusters.mjs';
import { checkDecisionScoring } from './check-decision-scoring.mjs';
import { verifyRecord } from './decision-stage.mjs';
import { digest, readWav, wavBytes, makeRoutes, routeAudio, activityGates, decodeOverlap } from './real-detectors.mjs';
import { decodePcm16, checkPilotApproval } from '../continuous/pilot-contract.mjs';
import { admit as admitBaseline } from '../continuous/run-oracle-routing.mjs';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/cascade-v2-evaluation.json';
export const ARMS = ['B0', 'B1', 'B2', 'V2'];
export const fail = cause => { throw new Error(`CAUSE=cascade-v2-${cause}`); };
export const same = (a, b, cause) => { if (!isDeepStrictEqual(a, b)) fail(cause); };
export const json = async p => JSON.parse(await readFile(p, 'utf8'));
export const put = (p, v) => writeFile(p, JSON.stringify(v) + '\n', { mode: 0o600, flag: 'wx' });
export const defaultScoring = () => process.env.WESEP_SCORING_PRIVATE || resolve(homedir(), '.local/share/wesep-cascade-private/decision-scoring-v1');
export const POLICY = Object.freeze({ version: 'cascade-v2@1', labelSource: 'exact-placement-ownership@1',
  recall: '20ms-output-RMS>=0.01 intersect exact target support; unlabeled-within-clip excluded',
  severe: 'exclusive-nontarget accepted runs >=0.1s; join gaps <=0.2s; energy proxy not human-confirmed',
  selection: 'reuse frozen calibration-only clusterNormalized config; no evaluation fitting',
  separation: '2s timeline blocks; only overlap samples enter model; all other context zero',
  reverify: 'CAM++ on overlap-masked separated block; frozen scoreCluster target winner or mute',
  decision: 'V2 nonworse raw recall, false seconds, severe count, and separation duty; strict recall or false-seconds improvement',
  unknown: 'bounded 24000-sample buffer; discard only; never replay', toleranceSeconds: 0.5 });
const integer = n => Number.isSafeInteger(n) && n >= 0;
const sum = spans => spans.reduce((n, [a, b]) => n + b - a, 0);
const ranges = (spans, frames) => {
  if (!Array.isArray(spans)) fail('label-source');
  let prev = 0;
  for (const r of spans) { if (!Array.isArray(r) || r.length !== 2 || !r.every(integer) || r[0] < prev || r[1] <= r[0] || r[1] > frames) fail('label-source'); prev = r[1]; }
};
export function placementTruth(recipe, selection) {
  if (!recipe || !integer(recipe.durationSamples) || !recipe.durationSamples || !Array.isArray(recipe.parts) ||
      (recipe.labelSource && recipe.labelSource !== POLICY.labelSource)) fail('label-source');
  const target = [], nonTarget = [];
  // Natural B-to-C recipes have separately reviewed ownershipRegions. Clip them
  // to the actual clip, not an SV/VAD mask. Explicit unknown regions take precedence.
  for (const p of recipe.ownershipRegions ?? recipe.parts) {
    const s = selection.find(s => s.id === p.sourceId);
    if (!s || !s.identity || !Array.isArray(p.range) || p.range.length !== 2 || !p.range.every(integer) || p.range[1] <= p.range[0] || !integer(p.offsetSamples)) fail('label-source');
    const a = p.offsetSamples, b = Math.min(recipe.durationSamples, a + p.range[1] - p.range[0]);
    if (a >= recipe.durationSamples || b <= a) fail('label-source');
    (s.identity === 'A' ? target : nonTarget).push([a, b]);
  }
  const unknown = (recipe.unknownIntervals ?? []).map(([a, b]) => [Math.round(a * 16000), Math.round(b * 16000)]);
  ranges(unknown, recipe.durationSamples);
  const t = subtractIntervals(mergeIntervals(target), unknown), n = subtractIntervals(mergeIntervals(nonTarget), unknown);
  return { source: POLICY.labelSource, frames: recipe.durationSamples, target: t, nonTarget: n,
    overlap: intersectIntervals(t, n), unlabeled: subtractIntervals([[0, recipe.durationSamples]], mergeIntervals([...t, ...n])) };
}
export function validateRoutes(contract, routes) {
  const expected = contract.segments.map(s => ({ ...s, output: s.state === 'target' ? 'input' : s.state === 'overlap' ? 'separated-reverified' : 'zero', replay: false }));
  for (const r of routes ?? []) if (r.state === 'unknown' && (r.output !== 'zero' || r.replay !== false)) fail('unknown-replay');
  same(routes, expected, 'routes');
}
export async function executeV2(input, contract, separate, embed, references, cohort, policy, replay = null) {
  if (!(input instanceof Float32Array) || input.length !== contract.frames || !input.every(Number.isFinite)) fail('timeline');
  verifyRecord(contract);
  const routes = contract.segments.map(s => ({ ...s, output: s.state === 'target' ? 'input' : s.state === 'overlap' ? 'separated-reverified' : 'zero', replay: false }));
  validateRoutes(contract, replay?.routes ?? routes);
  const codes = new Uint8Array(input.length), output = new Float32Array(input.length);
  for (const s of contract.segments) {
    if (!['target', 'other', 'overlap', 'unknown'].includes(s.state) || !integer(s.start) || !integer(s.end) || s.end <= s.start || s.end > input.length) fail('routes');
    codes.fill(s.state === 'target' ? 1 : s.state === 'overlap' ? 2 : s.state === 'unknown' ? 3 : 0, s.start, s.end);
    if (s.state === 'target') output.set(input.subarray(s.start, s.end), s.start);
  }
  // A fixed capacity buffer has no replay/readout operation.
  const pending = new Float32Array(24000); let cursor = 0, size = 0, maxBufferedSamples = 0;
  for (let i = 0; i < input.length; i++) {
    if (codes[i] === 3) { pending[cursor] = input[i]; cursor = (cursor + 1) % pending.length; size = Math.min(pending.length, size + 1); maxBufferedSamples = Math.max(maxBufferedSamples, size); }
    else if (size) { pending.fill(0); cursor = 0; size = 0; }
  }
  pending.fill(0);
  const blocks = [];
  for (let start = 0; start < input.length; start += 32000) {
    const end = Math.min(start + 32000, input.length);
    if (!codes.subarray(start, end).includes(2)) continue;
    const masked = new Float32Array(32000); let support = 0;
    for (let i = start; i < end; i++) if (codes[i] === 2) { masked[i - start] = input[i]; support++; }
    let separated; const before = performance.now();
    try { separated = replay ? replay.blocks[blocks.length].separated : await separate(masked); } catch { fail('separation'); }
    if (!(separated instanceof Float32Array) || separated.length !== 32000 || !separated.every(Number.isFinite)) fail('separation');
    const maskedOutput = new Float32Array(32000);
    for (let i = start; i < end; i++) if (codes[i] === 2) maskedOutput[i - start] = separated[i - start];
    let embedding, elapsedSeconds, separationSeconds;
    if (replay) ({ embedding, elapsedSeconds, separationSeconds } = replay.blocks[blocks.length]);
    else {
      separationSeconds = (performance.now() - before) / 1000;
      const e = await embed(maskedOutput); ({ embedding, elapsedSeconds } = e);
    }
    const score = embedding === null ? { state: 'unknown' } : scoreCluster({ mean: embedding, seconds: support / 16000 }, references, cohort, policy);
    const accepted = score.state === 'target';
    if (accepted) for (let i = start; i < end; i++) if (codes[i] === 2) output[i] = separated[i - start];
    blocks.push({ start, validSamples: end - start, support, inputSha256: sha256(wavBytes(masked)),
      separatedSha256: sha256(wavBytes(separated)), embeddingInputSha256: sha256(wavBytes(maskedOutput)), embedding, score, accepted,
      separationSeconds, elapsedSeconds, separated });
  }
  if (replay && replay.blocks.length !== blocks.length) fail('separation-coverage');
  return { audio: output, routes, blocks, routedSamples: codes.filter(v => v === 2).length,
    unknownSamples: codes.filter(v => v === 3).length, maxBufferedSamples };
}
function activeSamples(audio) {
  const spans = [];
  for (let a = 0; a < audio.length; a += 320) {
    const b = Math.min(a + 320, audio.length); let energy = 0;
    for (let i = a; i < b; i++) energy += audio[i] ** 2;
    if (Math.sqrt(energy / (b - a)) >= .01) spans.push([a, b]);
  }
  return mergeIntervals(spans);
}
export function scoreAudio(audio, truth) {
  if (truth.source !== POLICY.labelSource || audio.length !== truth.frames) fail('label-source');
  for (const name of ['target', 'nonTarget', 'overlap', 'unlabeled']) ranges(truth[name], truth.frames);
  const active = activeSamples(audio), exclusive = subtractIntervals(truth.nonTarget, truth.target);
  const falseKeep = intersectIntervals(active, exclusive), events = [];
  for (const [a, b] of falseKeep) {
    if (events.length && a - events.at(-1)[1] <= 3200) events.at(-1)[1] = b;
    else events.push([a, b]);
  }
  const severe = events.filter(([a, b]) => b - a >= 1600);
  const tolerant = mergeIntervals(active.map(([a, b]) => [Math.max(0, a - 8000), Math.min(audio.length, b + 8000)]));
  return { listeningSamples: audio.length, targetSamples: sum(truth.target), targetKeptSamples: sum(intersectIntervals(active, truth.target)),
    tolerantTargetKeptSamples: sum(intersectIntervals(tolerant, truth.target)), nonTargetExclusiveSamples: sum(exclusive),
    falseAcceptSamples: sum(falseKeep), falseAcceptEvents: severe.length, severeWrongPersonCases: severe.length,
    unlabeledSamples: sum(truth.unlabeled), severe };
}
export function summarize(rows) {
  const total = k => rows.reduce((n, r) => n + r.metrics[k], 0), listening = total('listeningSamples'), target = total('targetSamples');
  return { records: rows.length, listeningSeconds: listening / 16000, targetSeconds: target / 16000,
    targetRecall: target ? total('targetKeptSamples') / target : null, tolerantTargetRecall: target ? total('tolerantTargetKeptSamples') / target : null,
    nonTargetExclusiveSeconds: total('nonTargetExclusiveSamples') / 16000, falseAcceptSeconds: total('falseAcceptSamples') / 16000,
    falseAcceptEvents: total('falseAcceptEvents'), severeWrongPersonCases: total('severeWrongPersonCases'), unlabeledWithinClipSeconds: total('unlabeledSamples') / 16000,
    separationDuty: listening ? rows.reduce((n, r) => n + r.routedSamples, 0) / listening : null,
    separationContextDuty: listening ? rows.reduce((n, r) => n + r.contextSamples, 0) / listening : null,
    unknownSeconds: rows.reduce((n, r) => n + r.unknownSamples, 0) / 16000,
    separationSeconds: !rows.length || rows.some(r => r.separationSeconds === null) ? null : rows.reduce((n, r) => n + r.separationSeconds, 0),
    reverifySeconds: rows.reduce((n, r) => n + (r.reverifySeconds ?? 0), 0) };
}
export function compareArms(table) {
  const a = table.V2, b = table.B2, keys = ['targetRecall', 'falseAcceptSeconds', 'severeWrongPersonCases', 'separationDuty'];
  const delta = Object.fromEntries(keys.map(k => [k, a[k] === null || b[k] === null ? null : a[k] - b[k]]));
  const go = Object.values(delta).every(v => typeof v === 'number' && Number.isFinite(v)) && delta.targetRecall >= 0 && delta.falseAcceptSeconds <= 0 && delta.severeWrongPersonCases <= 0 && delta.separationDuty <= 0 && (delta.targetRecall > 0 || delta.falseAcceptSeconds < 0);
  return { decision: go ? 'go' : 'no_go', delta, deploymentGo: false };
}

const EMBED_PROGRAM = String.raw`
import sys,json,os,time,hashlib
os.environ['OMP_NUM_THREADS']='1'; os.environ['OPENBLAS_NUM_THREADS']='1'; os.environ['MKL_NUM_THREADS']='1'
import numpy as np
import sherpa_onnx as so
p=json.load(sys.stdin)
assert hashlib.sha256(open(p['model'],'rb').read()).hexdigest()==p['sha256']
x=np.asarray(p['samples'],dtype=np.float32)
c=so.SpeakerEmbeddingExtractorConfig(model=p['model'],num_threads=1,provider='cpu'); s=so.SpeakerEmbeddingExtractor(c)
t=time.perf_counter(); st=s.create_stream(); st.accept_waveform(16000,x); st.input_finished()
v=None
if s.is_ready(st) and np.any(x):
 v=np.asarray(s.compute(st),dtype=np.float64).reshape(-1)
 assert len(v)==192 and np.isfinite(v).all() and np.linalg.norm(v)>0
 v=(v/np.linalg.norm(v)).tolist()
print(json.dumps({'embedding':v,'elapsedSeconds':time.perf_counter()-t,'runtime':so.__version__}))
`;
export function embedOutput(python, model, samples) {
  const r = spawnSync(python, ['-I', '-c', EMBED_PROGRAM], { input: JSON.stringify({ model: model.path, sha256: model.sha256, samples: Array.from(samples) }), encoding: 'utf8', timeout: 120000, maxBuffer: 1024 * 1024,
    env: { ...process.env, OMP_NUM_THREADS: '1', MKL_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' } });
  if (r.status !== 0 || r.error) fail('reverify-startup-or-inference');
  let value; try { value = JSON.parse(r.stdout); } catch { fail('reverify-shape'); }
  if (!Number.isFinite(value.elapsedSeconds) || value.elapsedSeconds < 0 || !Object.hasOwn(value, 'embedding')) fail('reverify-shape');
  return value;
}
export const codeBindings = async () => Object.fromEntries(await Promise.all([
  'tools/experiments/cascade/run-real-cascade.mjs', 'tools/experiments/cascade/cascade-v2.mjs', 'tools/experiments/cascade/check-cascade-v2.mjs',
  'tools/experiments/cascade/check-decision-scoring.mjs',
  'tools/experiments/cascade/score-clusters.mjs', 'tools/experiments/cascade/decision-stage.mjs',
  'tools/experiments/cascade/real-detectors.mjs', 'tools/experiments/continuous/run-oracle-routing.mjs',
  'tools/experiments/continuous/pilot-contract.mjs', 'tools/experiments/continuous/run-activity-gates.mjs',
  'tools/experiments/continuous/activity-policy.mjs', 'tools/experiments/continuous/metrics.mjs',
  'src/extractor.ts', 'src/model.ts', 'src/runtime/node.ts', 'src/audio.ts', 'src/errors.ts', 'src/quality.ts',
].map(async p => [p, sha256(await readFile(resolve(ROOT, p)))])));
export async function safeFile(p) {
  const st = await lstat(p); if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || st.mode & 0o077) fail('private-permissions');
  return readFile(p);
}
export async function preparePlacementView({ sourceManifest, privateOut }) {
  const source = JSON.parse(await safeFile(sourceManifest));
  if (source.schema !== 'wesep-continuous/frozen-pilot@1' || digest(source.content) !== source.contentSha256) fail('placement-source');
  const dest = await privateDirectory(privateOut, true);
  if ((await readdir(dest)).length) fail('output-exists');
  const { manifest, recipes, selection } = source.content;
  const view = { schema:'cascade-v2-placement-view@1', sourceContentSha256:source.contentSha256, labelSource:POLICY.labelSource,
    content:{manifest,recipes,selection,labels:manifest.map(r => placementTruth(recipes.find(p => p.id === r.id),selection))} };
  await put(resolve(dest,'manifest.json'),view);
  return { manifestSha256:sha256(await safeFile(resolve(dest,'manifest.json'))), records:manifest.length };
}
export async function loadSources(options) {
  const scoring = await privateDirectory(options.scoringPrivate || defaultScoring(), false);
  const [source, config, calibration, evaluation, scored, receipt] = await Promise.all(['source', 'config', 'calibration', 'evaluation', 'scored', 'receipt'].map(async n => JSON.parse(await safeFile(resolve(scoring, n + '.json')))));
  await checkDecisionScoring({reportPath:resolve(ROOT,'evidence/cascade/decision-scoring.json'),privateOut:scoring});
  const canonicalBytes = await readFile(resolve(ROOT, 'evidence/cascade/real-cascade-evaluation.json')), canonical = JSON.parse(canonicalBytes);
  const { assertPublicReport: assertBaselineReport } = await import('./run-real-cascade.mjs'); assertBaselineReport(canonical);
  const baseline = await privateDirectory(receipt.overlapPrivate, false), baselineInvocationRaw = await safeFile(resolve(baseline, 'invocation.json'));
  if (sha256(baselineInvocationRaw) !== canonical.cacheHashes['invocation.json']) fail('baseline-invocation');
  const baselineInvocation = JSON.parse(baselineInvocationRaw), old = source.manifest;
  const admitted = await admitBaseline({profile:'exploratory-pilot',manifestPath:baselineInvocation.options.manifestPath,
    specPath:baselineInvocation.options.specPath,modelDir:baselineInvocation.options.modelDir});
  same(admitted.frozen,old,'baseline-corpus'); same(admitted.model,canonical.stable.model,'baseline-model');
  const reference = admitted.references.find(r => r.role === 'primary');
  const enrollment = {role:reference.role,sourceSha256:reference.sourceSha256,usedSha256:reference.usedSha256,usedSamples:reference.usedSamples};
  // The placement manifest is an independent, frozen view over exactly these PCM
  // records. Do not let different media inherit B0/B1 inference by matching IDs.
  const placementRaw = await safeFile(options.manifestPath), placement = JSON.parse(placementRaw);
  await checkPilotApproval(options.specPath);
  if (placement.schema !== 'cascade-v2-placement-view@1' || placement.sourceContentSha256 !== old.contentSha256 || placement.labelSource !== POLICY.labelSource) fail('label-source');
  const placementContent = placement.content;
  const records = placementContent?.manifest;
  same(records?.map(r => [r.id, r.sha256, r.durationSamples, r.split]), old.content.manifest.map(r => [r.id, r.sha256, r.durationSamples, r.split]), 'placement-media-binding');
  const recipes = placementContent.recipes ?? old.content.recipes, selection = placementContent.selection ?? old.content.selection;
  same(recipes, old.content.recipes, 'placement-recipe-binding'); same(selection, old.content.selection, 'placement-selection-binding');
  const truth = records.map(r => placementTruth(recipes.find(p => p.id === r.id), selection));
  same(placementContent.labels, truth, 'label-source');
  const registry = await checkModels(baselineInvocation.options ? (await json(resolve(source.source, 'invocation.json'))).options.modelsPath : '');
  const cache = {};
  for (const split of ['calibration', 'heldout']) {
    const name = `${split}-outputs.json`, raw = await safeFile(resolve(baseline, name));
    if (sha256(raw) !== canonical.cacheHashes[name]) fail('baseline-cache'); cache[split] = JSON.parse(raw);
  }
  const inference = await json(resolve(source.source, 'heldout-inference.json'));
  const overlapBytes = await safeFile(resolve(baseline, 'heldout-overlap.json'));
  if (sha256(overlapBytes) !== canonical.cacheHashes['heldout-overlap.json']) fail('baseline-cache');
  const activityLock = await json(resolve(source.source, 'policy-lock.json'));
  const executionRaw = await safeFile(resolve(baseline,'execution-receipt.json'));
  if (sha256(executionRaw) !== canonical.cacheHashes['execution-receipt.json']) fail('baseline-execution');
  const baselineExecution = JSON.parse(executionRaw);
  return { source, config, evaluation, scored, canonical, canonicalSha256: sha256(canonicalBytes), baseline, baselineInvocation, baselineExecution, old, placement, truth,
    referenceAudio:reference.samples,enrollment,model:admitted.model,
    manifestSha256: sha256(placementRaw), specSha256: sha256(await readFile(options.specPath)), registry, cache, inference, overlap: JSON.parse(overlapBytes), activityLock,
    bindings: { model:admitted.model,enrollment,baselineInvocationSha256:sha256(baselineInvocationRaw),
      configSha256: sha256(await safeFile(resolve(scoring, 'config.json'))), evaluationSha256: sha256(await safeFile(resolve(scoring, 'evaluation.json'))),
      scoredSha256: sha256(await safeFile(resolve(scoring, 'scored.json'))) } };
}
export function makeReport(rows, bindings, execution) {
  const table = Object.fromEntries(ARMS.map(arm => [arm, summarize(rows.filter(r => r.arm === arm))]));
  const groups = ARMS.flatMap(arm => ['silence', 'P0', 'P1', 'P2', 'P3', 'P4', 'return'].map(scene => ({ arm, scene, ...summarize(rows.filter(r => r.arm === arm && r.scene === scene)) })));
  const severeWrongPersonCases = rows.flatMap(r => r.metrics.severe.map(([a, b], eventOrdinal) => ({ arm: r.arm, recordOrdinal: r.recordOrdinal, scene: r.scene, eventOrdinal, startSeconds: a / 16000, endSeconds: b / 16000, basis: 'exclusive-nontarget-energy-proxy' })));
  const stable = { schema: 'cascade-v2-stable@1', scope: 'heldout-primary-exposed-pilot-not-deployment', policy: POLICY, arms: ARMS,
    table, groups, severeWrongPersonCases, comparison: compareArms(table), bindings, inference: execution,
    limitations: ['placement-ownership-not-phonetic-activity', 'unlabeled-within-clip-excluded-from-recall-not-declared-silence',
      'source-identity-assumptions-inherited', 'fixed-exposed-small-nonindependent-corpus', 'no-eval-tuning', 'baseline-timing-whole-run-only-not-per-arm',
      'offline-availability-not-streaming-latency', 'severe-events-proxy-not-listening-confirmation'] };
  return { schema: 'cascade-v2@1', stable, stableSha256: digest(stable) };
}
async function publicLocation(out) {
  if (resolve(out) !== resolve(ROOT, PUBLIC) || await realpath(dirname(resolve(out))) !== dirname(resolve(out))) fail('public-location');
  const st = await lstat(out).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
  if (st && (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1)) fail('public-alias');
}
export async function publish(out, report) {
  await publicLocation(out);
  const temp = `${out}.${randomUUID()}.tmp`;
  try { await writeFile(temp, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 }); await rename(temp, out); }
  finally { await unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
}
export async function inputAudio(ctx, record) {
  const raw = await readFile(resolve(ctx.old.locations.assetRoot, record.asset));
  if (sha256(raw) !== record.sha256) fail('input-media');
  const x = Float32Array.from(decodePcm16(raw)); if (x.length !== record.durationSamples) fail('input-timeline'); return x;
}
export async function baselineOutput(ctx, record, ordinal, arm, input) {
  const cached = ctx.cache.heldout, r = cached.receipts.find(r => r.recordOrdinal === ordinal && r.referenceRole === 'primary' && r.arm === arm);
  if (!r || r.inputSha256 !== record.sha256 || r.frames !== input.length) fail('baseline-media-binding');
  const gates = activityGates(ctx.inference.records.find(p => p.id === record.id), ctx.inference.references, ctx.activityLock.payload.policy, input.length / 16000, 'primary');
  const overlap = decodeOverlap(ctx.overlap.records.find(p => p.id === record.id));
  const routes = makeRoutes({ frames: input.length, arm, gates, overlap });
  const raw = await safeFile(resolve(ctx.baseline, r.file));
  if (sha256(raw) !== ctx.canonical.cacheHashes[r.file] || sha256(raw) !== r.canonicalWavSha256) fail('baseline-output');
  let cursor = 0;
  const value = await routeAudio(input, routes, async () => {
    const block = r.blocks[cursor++]; if (!block || !/^[a-zA-Z0-9.-]+\.wav$/.test(block.file)) fail('baseline-context');
    const b = await safeFile(resolve(ctx.baseline, block.file));
    if (sha256(b) !== block.sha256 || sha256(b) !== ctx.canonical.cacheHashes[block.file]) fail('baseline-context');
    return readWav(b);
  });
  same(value.audio, readWav(raw), 'baseline-route-output'); if (cursor !== r.blocks.length) fail('baseline-context');
  return { audio: value.audio, routedSamples: value.routedSamples, contextSamples: value.contextSamples,
    unknownSamples: routes.unknownRejectedSamples, separationSeconds: null, reverifySeconds: 0, outputSha256: sha256(raw) };
}
export async function runV2(options) {
  await publicLocation(options.out);
  if (options.rebuild) {
    const { checkCascadeV2 } = await import('./check-cascade-v2.mjs');
    const report = await json(resolve(options.privateOut, 'cached-report.json'));
    const receipt = await json(resolve(options.privateOut, 'invocation.json'));
    for (const k of ['manifestPath', 'specPath']) if (resolve(options[k]) !== resolve(receipt.options[k])) fail('rebuild-input-drift');
    await checkCascadeV2({ reportPath: resolve(options.privateOut, 'cached-report.json'), privateOut: options.privateOut });
    await publish(options.out, report); return report;
  }
  if (resolve(options.out) !== resolve(ROOT, PUBLIC)) fail('public-location');
  const dest = await privateDirectory(options.privateOut, true); if ((await readdir(dest)).length) fail('output-exists');
  const ctx = await loadSources(options), implementation = await codeBindings();
  const bindings = { ...ctx.bindings, manifestSha256: ctx.manifestSha256, specSha256: ctx.specSha256, canonicalSha256: ctx.canonicalSha256, implementation };
  // Persist before any new model call. Calibration, cohort, overlap and baseline
  // output are immutable upstream caches, not recomputed inference.
  await put(resolve(dest, 'invocation.json'), { schema: 'cascade-v2-invocation@1', options: { ...options, scoringPrivate: options.scoringPrivate || defaultScoring() }, bindings, policy: POLICY });
  const { register } = await import('tsx/esm/api'); register();
  const { WeSepExtractor } = await import('../../../src/extractor.ts');
  let extractor, separationRuntime = null; const rows = [], receipts = []; let separationCalls = 0, reverifyCalls = 0;
  const referenceAudio = ctx.referenceAudio;
  const records = ctx.old.content.manifest.filter(r => r.split === 'heldout');
  for (const [ordinal, record] of records.entries()) {
    const input = await inputAudio(ctx, record), truth = placementTruth(ctx.old.content.recipes.find(r => r.id === record.id), ctx.old.content.selection);
    for (const arm of ARMS) {
      let value;
      if (arm !== 'V2') value = await baselineOutput(ctx, record, ordinal, arm, input);
      else {
        const contract = ctx.scored.records.find(r => r.id === record.id).contract;
        const result = await executeV2(input, contract, async mixture => {
          if (!extractor) {
            try { extractor = await WeSepExtractor.load({ modelDir: ctx.baselineInvocation.options.modelDir, threads: 1 }); } catch { fail('separation-startup'); }
            const info = extractor.info();
            same({onnxSha256:info.modelSha256,sourceRevision:info.sourceRevision,family:info.family,outputNormalization:info.outputNormalization},
              {onnxSha256:ctx.model.onnxSha256,sourceRevision:ctx.model.sourceRevision,family:ctx.model.family,outputNormalization:ctx.model.outputNormalization},'extractor-model');
            separationRuntime = {name:info.runtime.name,version:info.runtime.version,threads:info.threads};
            same(separationRuntime,ctx.canonical.stable.runtime,'extractor-runtime');
          }
          separationCalls++; return (await extractor.extract({ mixture, reference: referenceAudio })).audio;
        }, async x => {
          reverifyCalls++; const result = embedOutput(ctx.inference.inference.python, ctx.registry.sv, x);
          same(result.runtime,ctx.inference.inference.runtimeVersion,'reverify-runtime'); return result;
        }, ctx.evaluation.references, ctx.evaluation.cohort, ctx.config.policy);
        const blocks = [];
        for (const [i, b] of result.blocks.entries()) {
          const { separated, ...meta } = b, file = `${ordinal}-context-${i}.wav`;
          await writeFile(resolve(dest, file), wavBytes(separated), { mode: 0o600, flag: 'wx' }); blocks.push({ ...meta, file });
        }
        const file = `${ordinal}-V2.wav`, outputBytes = wavBytes(result.audio);
        await writeFile(resolve(dest, file), outputBytes, { mode: 0o600, flag: 'wx' });
        receipts.push({ recordOrdinal: ordinal, inputSha256: record.sha256, truth, contract, routes: result.routes, blocks, file, outputSha256: sha256(outputBytes), maxBufferedSamples: result.maxBufferedSamples });
        value = { audio: result.audio, routedSamples: result.routedSamples, unknownSamples: result.unknownSamples, contextSamples: blocks.length * 32000,
          separationSeconds: blocks.reduce((n, b) => n + b.separationSeconds, 0), reverifySeconds: blocks.reduce((n, b) => n + b.elapsedSeconds, 0), outputSha256: sha256(outputBytes) };
      }
      const { audio, ...meta } = value;
      rows.push({ recordOrdinal: ordinal, arm, scene: record.scene, ...meta, metrics: scoreAudio(audio, truth) });
    }
    process.stderr.write(`cascade-v2 record=${ordinal + 1}/${records.length} arms=4\n`);
  }
  same(await codeBindings(), implementation, 'implementation-drift');
  if (sha256(await readFile(resolve(ROOT, 'evidence/cascade/real-cascade-evaluation.json'))) !== ctx.canonicalSha256) fail('canonical-drift');
  const baselineExecution = ctx.baselineExecution;
  const execution = { newBaselineCalls: 0, newOverlapCalls: 0, newDecisionCalls: 0, separationCalls, reverifyCalls, separationRuntime,
    reverifyRuntime:reverifyCalls ? {name:'sherpa-onnx',version:ctx.inference.inference.runtimeVersion,provider:'cpu',threads:1} : null,
    baselineWholeRunSeconds: Number(BigInt(baselineExecution.finishedNs) - BigInt(ctx.baselineInvocation.startedNs)) / 1e9 };
  await put(resolve(dest, 'outputs.json'), { rows, receipts, execution });
  bindings.outputsSha256 = sha256(await safeFile(resolve(dest, 'outputs.json')));
  const report = makeReport(rows, bindings, execution);
  const { assertPublicReport } = await import('./check-cascade-v2.mjs'); assertPublicReport(report);
  await put(resolve(dest, 'cached-report.json'), report); await publish(options.out, report); return report;
}
