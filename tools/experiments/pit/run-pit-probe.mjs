#!/usr/bin/env node
// Local four-mixture research probe. Selection never receives labels or clean stems.
import { readFile, writeFile, mkdir, realpath, lstat } from 'node:fs/promises';
import { resolve, dirname, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync, execFileSync } from 'node:child_process';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { decodePcm16 } from '../continuous/pilot-contract.mjs';
import { scoreRecord } from '../continuous/run-oracle-routing.mjs';
import { canonicalJson } from '../continuous/check-policy-lock.mjs';
export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const POLICY = Object.freeze({ schema: 'pit-selection@1', sampleRate: 16000, blockSamples: 32000,
  threshold: .35, selection: 'campp-cosine', tie: 'lowest-track-index', reference: 'source-3-full-frozen-enrollment',
  padding: 'right-zero-pad-to-2s-then-trim; no-output-fitted-shift', emittedRms: .01,
  normalization: 'raw-learned-graph; no-upstream-per-track-RMS-renormalization',
  decision: 'all-four-effective AND (mean-SI-SDRi>=exact-WeSep+3dB OR (severe=0 AND recall>=WeSep))',
  inference: 'one-separation-pass-per-mixture; no-tuning-no-retries-no-model-substitution', threads: 1 });
export const MANIFEST_SHA = 'bfc16ce6865062b77d552ccbb7e9315f74474c16623e7018b4ac4c4b5c963139';
export const PLACEMENT_SHA = '711460eb5e2fd39069cd6c0f744659ad3df002a7c2dc842bcd71c299dc41ceb5';
export const MODEL = Object.freeze({ id: 'alibabasglab/MossFormer2_SS_16K', revision: '407cb030cd66340918ebb6c8cc63b18f8592cdbe',
  weightSha256: '00a3a48bda492db1e829b85dd443f8f43a43039a3e90f1a24962ea9caf14a11a',
  codeRevision: '6b3774dc79c46ae8bed2a4fa5f706f0ac8c75c61', codeLicense: 'Apache-2.0',
  weightsLicense: 'Apache-2.0 publisher declaration explicitly for model weights; no standalone weight LICENSE',
  licenseSha256: 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4' });
export const IDS = [-5, 0, 5, 10].map(n => `overlap-snr-${n}`);
export const fail = s => { throw new Error('pit-' + s); };
export const digest = v => sha256(canonicalJson(v));
export const json = async p => JSON.parse(await readFile(p, 'utf8'));
export const put = (p, v) => writeFile(p, JSON.stringify(v, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
export const fbytes = v => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
export const same = (a, b, reason) => { if (!isDeepStrictEqual(a, b)) fail(reason); };
const within = (p, r) => { const s = relative(r, p); return !s || (s !== '..' && !s.startsWith('../') && !isAbsolute(s)); };
export async function privatePath(p) {
  if (typeof p !== 'string' || !p) fail('private-location');
  const abs = resolve(p); let ancestor = abs, suffix = [];
  while (!(await lstat(ancestor).catch(e => { if (e.code !== 'ENOENT') throw e; return null; }))) {
    suffix.unshift(ancestor.split('/').at(-1)); ancestor = dirname(ancestor);
  }
  const actual = resolve(await realpath(ancestor), ...suffix);
  const roots = execFileSync('git', ['-C', ROOT, 'worktree', 'list', '--porcelain', '-z'], { encoding: 'utf8' })
    .split('\0').filter(s => s.startsWith('worktree ')).map(s => s.slice(9));
  if (!roots.length) fail('private-root-discovery');
  roots.push(execFileSync('git', ['-C', ROOT, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim());
  for (const r of roots) if (within(actual, await realpath(r))) fail('private-in-checkout');
  return abs;
}
export function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || !a.length || a.length !== b.length || !a.every(Number.isFinite) || !b.every(Number.isFinite)) fail('embedding');
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; aa += a[i] ** 2; bb += b[i] ** 2; }
  if (!aa || !bb) fail('embedding'); return dot / Math.sqrt(aa * bb);
}
export function selectTrack(embeddings, reference) {
  if (!Array.isArray(embeddings) || embeddings.length !== 2) fail('embedding');
  const scores = embeddings.map(e => e === null ? -Infinity : cosine(e, reference));
  const winner = scores[0] >= scores[1] ? 0 : 1;
  return scores[winner] > POLICY.threshold ? winner : null;
}
export function requireEffective({ selected, rms, siSdriDb }) {
  if (selected === null || !Number.isFinite(rms) || rms < POLICY.emittedRms || !Number.isFinite(siSdriDb)) fail('ineffective');
}
export function validateScope(rows, selection) {
  if (selection !== POLICY.selection) fail('oracle-selection-forbidden');
  if (!Array.isArray(rows) || rows.length !== 4 || rows.some((r, i) => r.id !== IDS[i] || r.snrDb !== [-5, 0, 5, 10][i] || r.scene !== 'P3' || r.family !== 'synthetic')) fail('scope');
}
export function negativeControl(name) {
  if (name === 'silence-as-effective') return requireEffective({ selected: 0, rms: 0, siSdriDb: null });
  const rows = IDS.map((id, i) => ({ id, snrDb: [-5, 0, 5, 10][i], scene: 'P3', family: 'synthetic' }));
  if (name === 'heldout-natural') rows.push({ id: 'natural-B-to-C', scene: 'P2', family: 'natural' });
  if (!['heldout-natural', 'oracle-stem-selection'].includes(name)) fail('unknown-control');
  return validateScope(rows, name === 'oracle-stem-selection' ? 'best-si-sdr-stem' : POLICY.selection);
}
export function decision(pit, wesep) {
  const valid = pit.effectiveRecords === 4 && Number.isFinite(pit.siSdriMeanDb) && Number.isFinite(pit.recall);
  return valid && (pit.siSdriMeanDb >= wesep.siSdriMeanDb + 3 || (pit.severe === 0 && pit.recall >= wesep.recall)) ? 'go' : 'no-go';
}
export function decodeWav(raw) {
  if (raw.toString('ascii', 0, 4) !== 'RIFF' || raw.toString('ascii', 8, 12) !== 'WAVE') fail('wav');
  let fmt, data;
  for (let i = 12; i + 8 <= raw.length;) {
    const n = raw.readUInt32LE(i + 4); if (i + 8 + n > raw.length) fail('wav');
    const key = raw.toString('ascii', i, i + 4);
    if (key === 'fmt ') fmt = raw.subarray(i + 8, i + 8 + n);
    if (key === 'data') data = raw.subarray(i + 8, i + 8 + n);
    i += 8 + n + n % 2;
  }
  if (!fmt || !data || fmt.length < 16 || fmt.readUInt16LE(2) !== 1 || fmt.readUInt32LE(4) !== 16000) fail('wav');
  const format = fmt.readUInt16LE(0), bits = fmt.readUInt16LE(14);
  if (format === 1 && bits === 16) return Float32Array.from(decodePcm16(raw));
  if (format !== 3 || bits !== 32 || data.length % 4) fail('wav');
  const v = Float32Array.from({ length: data.length / 4 }, (_, i) => data.readFloatLE(i * 4));
  if (!v.every(Number.isFinite)) fail('wav-finite'); return v;
}
export async function pinned(path, expected) {
  const b = await readFile(path); if (sha256(b) !== expected) fail('input-hash'); return b;
}
const sources = ['tools/experiments/pit/run-pit-probe.mjs', 'tools/experiments/pit/adapters/mossformer.py',
  'tools/experiments/continuous/run-oracle-routing.mjs', 'tools/experiments/continuous/metrics.mjs',
  'tools/experiments/continuous/pilot-metrics.mjs', 'tools/evidence/target_absent.mjs',
  'tools/experiments/continuous/pilot-contract.mjs', 'tools/experiments/continuous/run-activity-gates.mjs',
  'tools/experiments/continuous/check-policy-lock.mjs', 'tools/experiments/continuous/validate-manifest.mjs',
  'tools/experiments/continuous/activity-policy.mjs', 'tools/experiments/continuous/audit-corpus.mjs',
  'tools/experiments/pit/check-pit-probe.mjs', 'src/model.ts', 'src/extractor.ts', 'src/audio.ts',
  'src/quality.ts', 'src/errors.ts', 'src/runtime/node.ts', 'src/runtime/types.ts'];
export async function codeBindings() {
  return Object.fromEntries(await Promise.all(sources.map(async p => [p, sha256(await readFile(resolve(ROOT, p)))])));
}
export async function admit(inputs, placement) {
  const m = JSON.parse(await pinned(inputs, MANIFEST_SHA)), recipes = JSON.parse(await pinned(placement, PLACEMENT_SHA));
  same(recipes, m.content.recipes, 'placement');
  const rows = IDS.map(id => {
    const r = m.content.manifest.find(r => r.id === id), recipe = recipes.find(r => r.id === id);
    if (!r || !recipe || r.durationSamples !== 80000 || !r.cleanStemAvailable) fail('scope');
    return { ...r, snrDb: recipe.snrDb, recipe, label: m.content.labels.find(l => l.recordId === id) };
  });
  validateScope(rows, POLICY.selection);
  // Only four synthetic mixtures and approved enrollment enter inference. No natural heldout record is scheduled.
  const referenceRow = m.content.manifest.find(r => r.id === 'source-window-source-3');
  const referencePath = resolve(m.locations.assetRoot, referenceRow.asset);
  const reference = decodeWav(await pinned(referencePath, referenceRow.sha256));
  for (const r of rows) {
    r.inputPath = resolve(m.locations.assetRoot, r.asset); r.audio = decodeWav(await pinned(r.inputPath, r.sha256));
    r.stems = { target: new Float32Array(80000), interferer: new Float32Array(80000) };
    for (const p of r.recipe.parts) {
      if (!['source-5', 'source-6'].includes(p.sourceId)) fail('scope');
      const s = m.content.selection.find(s => s.id === p.sourceId), audio = decodeWav(await pinned(m.locations.sourcePaths[s.id], s.sha256));
      const out = s.identity === 'A' ? r.stems.target : r.stems.interferer;
      for (let i = p.range[0]; i < p.range[1]; i++) out[p.offsetSamples + i - p.range[0]] += audio[i] * p.gain * r.headroom;
    }
  }
  return { rows, reference, referencePath, referenceSha256: referenceRow.sha256 };
}
export function score(row, output) {
  if (!(output instanceof Float32Array) || output.length !== row.durationSamples || !output.every(Number.isFinite)) fail('output-shape');
  const value = scoreRecord({ input: row.audio, label: row.label, result: { output, modelSamples: 80000, modelCalls: 3, contextSamples: 96000, validModelSamples: 80000 }, scene: 'P3', family: 'synthetic', stems: row.stems });
  const rms = Math.sqrt(output.reduce((n, x) => n + x * x, 0) / output.length);
  return { siSdriDb: value.source.siSdriDb, severe: value.wrongPerson.length, recall: value.metrics.targetDurationRecall,
    targetSeconds: value.metrics.support.targetSeconds, targetKeptSeconds: value.metrics.support.targetKeptSeconds,
    rms, effective: rms >= POLICY.emittedRms && Number.isFinite(value.source.siSdriDb) };
}
export function aggregate(rows) {
  const values = rows.map(r => r.siSdriDb), all = values.every(Number.isFinite);
  const seconds = rows.reduce((n, r) => n + r.targetSeconds, 0);
  return { siSdriMeanDb: all && rows.length ? values.reduce((a, b) => a + b, 0) / rows.length : null,
    severe: rows.reduce((n, r) => n + r.severe, 0), recall: seconds ? rows.reduce((n, r) => n + r.targetKeptSeconds, 0) / seconds : null,
    effectiveRecords: rows.filter(r => r.effective).length };
}
export async function baseline(rows, baselineRoot, referenceSha256) {
  const values = [], bindings = {};
  for (const r of rows) {
    const runPath = resolve(baselineRoot, `wesep/primary-${r.id}.run.json`), raw = await readFile(runPath), run = JSON.parse(raw);
    if (run.inputSha256 !== r.sha256 || run.referenceSha256 !== referenceSha256 || run.model !== 'wesep' || run.referenceRole !== 'primary') fail('baseline-binding');
    const b = await pinned(run.output, run.outputSha256); bindings[r.id] = { runSha256: sha256(raw), outputSha256: sha256(b) };
    values.push(score(r, decodeWav(b)));
  }
  const summary = aggregate(values); if (Math.abs(summary.siSdriMeanDb - 4.277) > .001) fail('baseline-comparability');
  return { values, summary, bindings };
}
export function assertPublic(report) {
  // Closed public shape: no arbitrary nested metadata, embeddings, scores, paths or filenames.
  const keys = (v, names) => { if (!v || Object.keys(v).sort().join('|') !== names.sort().join('|')) fail('public-shape'); };
  keys(report, ['schema','status','policy','model','bindings','rows','summary','baseline','decision','productionGo','limitations']);
  if (report.schema !== 'pit-probe@1' || report.status !== 'complete' || report.productionGo !== false || !['go','no-go'].includes(report.decision)) fail('public-shape');
  same(report.policy, POLICY, 'public-policy');
  keys(report.model, ['id','revision','weightSha256','codeRevision','codeLicense','weightsLicense','licenseSha256']);
  same(report.model, MODEL, 'public-model');
  for (const v of Object.values(report.model)) if (typeof v !== 'string') fail('public-shape');
  keys(report.bindings, ['lockSha256','manifestSha256','placementSha256','receiptSha256']);
  for (const v of Object.values(report.bindings)) if (!/^[a-f0-9]{64}$/.test(v)) fail('public-shape');
  validateScope(report.rows.map(r => ({ ...r, family: 'synthetic', scene: 'P3' })), POLICY.selection);
  const scoreKeys = ['siSdriDb','severe','recall','targetSeconds','targetKeptSeconds','rms','effective'];
  const metric = v => { keys(v, scoreKeys); for (const [k, x] of Object.entries(v)) if (k === 'effective' ? typeof x !== 'boolean' : x !== null && (typeof x !== 'number' || !Number.isFinite(x))) fail('public-shape'); };
  for (const row of report.rows) {
    keys(row, ['id','snrDb','inputSha256','trackSiSdriDb','selected','baseline','selections','seconds','rtf']);
    if (!/^[a-f0-9]{64}$/.test(row.inputSha256) || row.trackSiSdriDb.length !== 2 || !row.trackSiSdriDb.every(x => x === null || Number.isFinite(x))) fail('public-shape');
    metric(row.selected); metric(row.baseline);
    if (!Array.isArray(row.selections) || row.selections.length !== 3 || !row.selections.every(x => x === null || x === 0 || x === 1)) fail('public-shape');
    if (!(row.seconds > 0) || !Number.isFinite(row.seconds) || row.rtf !== row.seconds / 5) fail('public-shape');
  }
  for (const s of [report.summary, report.baseline]) { keys(s, ['siSdriMeanDb','severe','recall','effectiveRecords']); for (const v of Object.values(s)) if (v !== null && !Number.isFinite(v)) fail('public-shape'); }
  if (!Array.isArray(report.limitations) || !report.limitations.every(x => typeof x === 'string')) fail('public-shape');
  if (/\/home\/|\/data\/|PRIVATE_SENTINEL/.test(JSON.stringify(report))) fail('public-private-data');
}
export async function run({ inputs, placement, privateOut, modelsPath }) {
  const dest = await privatePath(privateOut); if (await lstat(dest).catch(() => null)) fail('output-exists');
  const data = await admit(inputs, placement), registry = await json(modelsPath);
  const { checkModels } = await import('../continuous/run-activity-gates.mjs');
  const speaker = await checkModels(registry.activityModels);
  // Model acquisition receipt is inspected before any untrusted architecture is imported.
  const acquisition = await json(registry.acquisition), identity = acquisition.model;
  same(identity, MODEL, 'model-identity');
  if (acquisition.status !== 'verified-local-research') fail('model-unavailable');
  for (const file of acquisition.files) await pinned(resolve(acquisition.root, file.name), file.sha256);
  await pinned(speaker.sv.path, speaker.sv.sha256);
  const prior = await baseline(data.rows, registry.baselineRoot, data.referenceSha256);
  await mkdir(dest, { mode: 0o700 });
  const lock = { schema: 'pit-lock@1', policy: POLICY, model: identity, acquisitionSha256: sha256(await readFile(registry.acquisition)),
    acquisition: registry.acquisition, registry, inputs: resolve(inputs), placement: resolve(placement), implementation: await codeBindings(),
    referenceSha256: data.referenceSha256, manifestSha256: MANIFEST_SHA, placementSha256: PLACEMENT_SHA, baseline: prior.bindings,
    lockedNs: String(BigInt(Date.now()) * 1000000n) };
  await put(resolve(dest, 'pre-run-lock.json'), lock);
  const request = { policy: POLICY, privateOut: dest, model: registry, referencePath: data.referencePath,
    referenceSha256: data.referenceSha256, sv: speaker.sv, records: data.rows.map(r => ({ id: r.id, path: r.inputPath, sha256: r.sha256, frames: 80000 })) };
  await put(resolve(dest, 'request.json'), request);
  const child = spawnSync(registry.python, ['-I', resolve(ROOT, 'tools/experiments/pit/adapters/mossformer.py'), '--request', resolve(dest, 'request.json')],
    { cwd: ROOT, encoding: 'utf8', timeout: 600000, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1', MKL_NUM_THREADS: '1' } });
  await writeFile(resolve(dest, 'adapter-stderr.txt'), child.stderr || '', { mode: 0o600, flag: 'wx' });
  if (child.status !== 0 || child.error) fail('model-unavailable');
  const receipt = await json(resolve(dest, 'receipt.json'));
  if (BigInt(receipt.startedNs) <= BigInt(lock.lockedNs)) fail('lock-order');
  same(lock.implementation, await codeBindings(), 'implementation-drift');
  const report = await assemble(dest, lock, data, prior, receipt); assertPublic(report); return report;
}
export async function readF32(p, hash, length) {
  const raw = await pinned(p, hash); if (raw.length !== length * 4) fail('output-shape');
  const v = Float32Array.from({ length }, (_, i) => raw.readFloatLE(i * 4)); if (!v.every(Number.isFinite)) fail('output-shape'); return v;
}
export async function assemble(dest, lock, data, prior, receipt) {
  if (receipt.records.length !== 4 || receipt.separationCalls !== 12 || receipt.modelId !== lock.model.id) fail('inference-count');
  const rows = [];
  for (const [i, r] of data.rows.entries()) {
    const actual = receipt.records[i]; if (actual.id !== r.id || actual.inputSha256 !== r.sha256 || actual.blocks.length !== 3) fail('receipt-scope');
    const tracks = [new Float32Array(80000), new Float32Array(80000)], output = new Float32Array(80000), selections = [];
    for (const [j, b] of actual.blocks.entries()) {
      const start = j * 32000, length = Math.min(32000, 80000 - start);
      if (b.start !== start || b.validSamples !== length || b.selectionBasis !== POLICY.selection) fail('oracle-selection-forbidden');
      const chosen = selectTrack(b.embeddings, receipt.referenceEmbedding); selections.push(chosen);
      if (chosen !== b.selected) fail('selection-tamper');
      for (let k = 0; k < 2; k++) {
        const name = `${i}-${j}-${k}.f32`; if (b.files[k] !== name) fail('output-path');
        const audio = await readF32(resolve(dest, name), b.hashes[k], 32000); tracks[k].set(audio.subarray(0, length), start);
        if (chosen === k) output.set(audio.subarray(0, length), start);
      }
    }
    const stored = await readF32(resolve(dest, `${i}-selected.f32`), actual.outputSha256, 80000);
    if (!fbytes(stored).equals(fbytes(output))) fail('selected-output-tamper');
    rows.push({ id: r.id, snrDb: r.snrDb, inputSha256: r.sha256, trackSiSdriDb: tracks.map(x => score(r, x).siSdriDb),
      selected: score(r, output), baseline: prior.values[i], selections, seconds: actual.seconds, rtf: actual.seconds / 5 });
  }
  const summary = aggregate(rows.map(r => r.selected));
  return { schema: 'pit-probe@1', status: 'complete', policy: POLICY, model: lock.model,
    bindings: { lockSha256: digest(lock), manifestSha256: MANIFEST_SHA, placementSha256: PLACEMENT_SHA, receiptSha256: sha256(await readFile(resolve(dest, 'receipt.json'))) },
    rows, summary, baseline: prior.summary, decision: decision(summary, prior.summary), productionGo: false,
    limitations: ['four-correlated-exposed-synthetic-mixtures-only; not-a-blind-test', 'ordinal-track-concatenations-may-swap-speakers-between-2s-blocks',
      'severe-and-recall-are-original-energy-ownership-proxies-not-human-listening', 'silence-is-not-effective-output; all-four-records-required',
      'no-natural-heldout-inference-no-cascade-no-streaming-claim-no-population-CI', 'existing-CAM++-publisher-declaration-standard-local-research-only'] };
}
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, options: { inputs: { type: 'string' }, placement: { type: 'string' }, 'private-out': { type: 'string' }, out: { type: 'string' }, models: { type: 'string' }, 'negative-control': { type: 'string' } } });
    if (v['negative-control']) { negativeControl(v['negative-control']); fail('control-accepted'); }
    if (!v.inputs || !v.placement || !v['private-out'] || !v.out || !(v.models || process.env.WESEP_PIT_MODELS)) fail('arguments');
    if (resolve(v.out) !== resolve(ROOT, 'evidence/pit/pit-probe.json')) fail('public-destination');
    if (await lstat(resolve(v.out)).catch(() => null)) fail('public-output-exists');
    const report = await run({ inputs: v.inputs, placement: v.placement, privateOut: v['private-out'], modelsPath: v.models || process.env.WESEP_PIT_MODELS });
    await mkdir(dirname(resolve(v.out)), { recursive: true }); await put(resolve(v.out), report);
    process.stdout.write(JSON.stringify({ decision: report.decision, summary: report.summary, baseline: report.baseline }) + '\n'); return 0;
  } catch (e) { process.stderr.write(`CAUSE=${e.message?.startsWith('pit-') ? e.message : 'pit-input'}\n`); return 1; }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
