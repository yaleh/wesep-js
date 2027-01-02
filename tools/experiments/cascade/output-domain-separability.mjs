#!/usr/bin/env node
// Additive local-only precheck. Never imports production gates or alters historical reports.
import { readFile, writeFile, mkdir, readdir, lstat, realpath } from 'node:fs/promises';
import { resolve, dirname, relative, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { parseArgs, isDeepStrictEqual } from 'node:util';
export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/output-domain-separability.json';
export const PROTOCOL = Object.freeze({ version: 1, minimumOutputAuc: .80, minimumImprovement: .05,
  permutationLower: .4, permutationUpper: .6, rMin: .01, blockSamples: 32000, sampleRate: 16000,
  maximumNegativeBlocksPerLanguage: 120, bootstrapReplicates: 2000, bootstrapSeed: 20270102,
  permutationSeed: 'output-domain-separability-permutation-v1',
  purity: 'full 2s; target activity>0 and no other/unknown; silence allowed; mixed identities excluded',
  selection: 'en sentence leaves only; zh original_clean per clip then decoded-PCM SHA dedup; lexical relative path then block ordinal',
  permutation: 'one seeded non-target input embedding, selected before scoring; not chosen to achieve chance',
  scoring: 'CAM++ on RMS=0.1 normalized canonical B0 output and input; same paired support in both domains',
  ci: 'paired stratified block bootstrap percentile; descriptive, not speaker-independent population inference' });
export const hash = x => createHash('sha256').update(x).digest('hex');
const fail = name => { throw new Error(`CAUSE=output-domain-${name}`); };
const json = async p => JSON.parse(await readFile(p, 'utf8'));
export function compareReport(a, b) { if (!isDeepStrictEqual(a, b)) fail('report-rederivation'); }
export function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || !a.length || a.length !== b.length || ![...a, ...b].every(Number.isFinite)) fail('embedding');
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] ** 2; nb += b[i] ** 2; }
  if (!na || !nb) fail('embedding');
  return Math.max(-1, Math.min(1, dot / Math.sqrt(na * nb)));
}
export function auc(positive, negative) {
  if (![...positive, ...negative].every(Number.isFinite)) fail('scores');
  if (!positive.length || !negative.length) return null;
  const a = [...positive.map(score => ({ score, p: 1 })), ...negative.map(score => ({ score, p: 0 }))].sort((a, b) => a.score - b.score);
  let below = 0, wins = 0;
  for (let i = 0; i < a.length;) {
    let j = i, p = 0, n = 0;
    while (j < a.length && a[j].score === a[i].score) { if (a[j].p) p++; else n++; j++; }
    wins += p * (below + n / 2); below += n; i = j;
  }
  return wins / (positive.length * negative.length);
}
export function classify(label, start, validSamples) {
  if (validSamples !== 32000) return 'partial';
  const a = start / 16000, b = (start + validSamples) / 16000;
  const has = key => (label[key] || []).some(([x, y]) => x < b && y > a);
  if (has('unknown')) return 'unknown';
  const t = has('target'), n = has('nonTarget');
  return t && n ? 'mixed' : t ? 'target' : n ? 'other' : 'silence';
}
const clipKey = name => name.replace(/\.(?:av_blank|av_shuffled|av_static|av_true|av_wrong_person|original_clean|original)\.wav$/, '');
export function deduplicate(rows, language) {
  let selected = [...rows].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  if (language === 'zh') {
    const groups = new Map();
    for (const r of selected) { const k = clipKey(r.name); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    selected = [...groups.values()].map(g => {
      const canonical = g.find(r => r.name.endsWith('.original_clean.wav'));
      if (!canonical) fail('missing-canonical-render');
      return canonical;
    });
  }
  const seen = new Set();
  return selected.filter(r => { if (seen.has(r.contentSha256)) return false; seen.add(r.contentSha256); return true; });
}
export function decodePcm(raw) {
  if (raw.toString('ascii', 0, 4) !== 'RIFF' || raw.toString('ascii', 8, 12) !== 'WAVE' || raw.readUInt32LE(4) + 8 !== raw.length) fail('wav');
  let fmt, data;
  for (let p = 12; p + 8 <= raw.length;) {
    const n = raw.readUInt32LE(p + 4), end = p + 8 + n, tag = raw.toString('ascii', p, p + 4);
    if (end > raw.length) fail('wav');
    if (tag === 'fmt ') { if (fmt) fail('wav'); fmt = raw.subarray(p + 8, end); }
    if (tag === 'data') { if (data) fail('wav'); data = raw.subarray(p + 8, end); }
    p = end + n % 2;
  }
  if (!fmt || !data || fmt.readUInt16LE(0) !== 1 || fmt.readUInt16LE(2) !== 1 || fmt.readUInt32LE(4) !== 16000 || fmt.readUInt16LE(14) !== 16 || data.length % 2) fail('wav-format');
  return { samples: Float32Array.from({ length: data.length / 2 }, (_, i) => data.readInt16LE(i * 2) / 32768), contentSha256: hash(data) };
}
const rms = a => Math.sqrt(a.reduce((n, v) => n + v * v, 0) / a.length);
const quantile = (a, p) => a.length ? [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * p)] : null;
function random(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function metrics(rows, reference) {
  const positives = rows.filter(r => r.label === 'target'), negatives = rows.filter(r => r.label === 'other');
  const score = (rs, key) => rs.map(r => cosine(r[key], reference));
  const pi = score(positives, 'input'), po = score(positives, 'output'), ni = score(negatives, 'input'), no = score(negatives, 'output');
  const cosIn = auc(pi, ni), cosOut = auc(po, no), difference = cosIn === null || cosOut === null ? null : cosOut - cosIn;
  const cis = { cosIn: [], cosOut: [], difference: [] }, rng = random(PROTOCOL.bootstrapSeed);
  if (cosIn !== null) for (let b = 0; b < PROTOCOL.bootstrapReplicates; b++) {
    const p = pi.map(() => Math.floor(rng() * pi.length)), n = ni.map(() => Math.floor(rng() * ni.length));
    const ai = auc(p.map(i => pi[i]), n.map(i => ni[i])), ao = auc(p.map(i => po[i]), n.map(i => no[i]));
    cis.cosIn.push(ai); cis.cosOut.push(ao); cis.difference.push(ao - ai);
  }
  return { positive: pi.length, negative: ni.length, cosIn, cosOut, difference,
    ci95: Object.fromEntries(Object.entries(cis).map(([k, v]) => [k, v.length ? [quantile(v, .025), quantile(v, .975)] : null])) };
}
export function passesImprovement(out, input) {
  // AUROCs are rank-count ratios. Absorb only subtraction roundoff, not a meaningful shortfall.
  return out - input >= .05 - 4 * Number.EPSILON;
}
export function languageFor(recipe, selection, start, valid) {
  const languages = new Set(recipe.parts.filter(p => p.offsetSamples < start + valid &&
    p.offsetSamples + p.range[1] - p.range[0] > start).map(p => selection.find(s => s.id === p.sourceId)?.language));
  if (!languages.size) return 'und'; // No recipe part on a silent/padded boundary.
  if ([...languages].some(v => !['zh', 'en'].includes(v))) fail('block-language');
  return languages.size === 1 ? [...languages][0] : 'mixed';
}
export function resolveInterpreter(models, inference, launch) {
  const value = models.python ?? inference?.inference?.python;
  if (typeof value !== 'string' || !value.startsWith('/') || !value.trim()) fail('interpreter');
  if (launch) {
    const p = launch(value, ['-I', '-c', 'import sys; print(sys.version_info.major)'], { cwd: ROOT, encoding: 'utf8', timeout: 10000 });
    if (p.error || p.status !== 0 || p.stdout.trim() !== '3') fail('interpreter-startup');
  }
  return value;
}
export function verifyCommitments(raws, expected) {
  for (const [key, raw] of Object.entries(raws)) if (!expected[key] || hash(raw) !== expected[key]) fail(`source-commitment-${key}`);
}
export function validateInventoryCommitments(summary) {
  const expected = { zh: '78f23f2e1e55f4bb47b1eb73362bd776c5cbdbeac34259e0988ba0e098acc8c3',
    en: '27cc6ac9f0ebe419cac02c1e9631e0a0bc44fd460b5e00623888a6eecfc351e3' };
  for (const lang of ['zh', 'en']) if (summary[lang]?.selectionSha256 !== expected[lang]) fail('selection-commitment');
}
export async function authenticateSources(config) {
  const activityRaw = await readFile(resolve(ROOT, 'evidence/continuous/activity-gate-evaluation.json')), activity = JSON.parse(activityRaw);
  const pilot = await json(resolve(ROOT, 'evidence/cascade/real-cascade-evaluation.json'));
  if (hash(activityRaw) !== pilot.stable.activityReportSha256) fail('activity-report-commitment');
  const { digest } = await import('../continuous/activity-policy.mjs');
  const manifest = await json(config.manifest);
  if (digest(manifest.content) !== activity.bindings.content || manifest.contentSha256 !== activity.bindings.content ||
      digest(manifest.content.labels) !== activity.bindings.labels || digest(manifest.content.manifest) !== activity.bindings.manifest ||
      digest(manifest.content.recipes) !== activity.bindings.recipe || digest(manifest.content.selection) !== activity.bindings.selection) fail('manifest-commitment');
  const raws = { calibration: await readFile(resolve(config.baseline, 'calibration-outputs.json')),
    heldout: await readFile(resolve(config.baseline, 'heldout-outputs.json')),
    enrollment: await readFile(resolve(config.activityPrivate, 'heldout-inference.json')) };
  verifyCommitments(raws, { calibration: pilot.cacheHashes['calibration-outputs.json'], heldout: pilot.cacheHashes['heldout-outputs.json'],
    enrollment: activity.artifactHashes['heldout-inference.json'] });
  const inference = JSON.parse(raws.enrollment);
  if (inference.references.primaryId !== 'source-3' || inference.references.sensitivityId !== 'source-4') fail('reference-id');
  const aiRaw = await readFile(resolve(config.activityPrivate, 'invocation.json'));
  verifyCommitments({ invocation: aiRaw }, { invocation: activity.artifactHashes['invocation.json'] });
  if (hash(await readFile(config.models)) !== JSON.parse(aiRaw).modelRegistrySha256) fail('registry-commitment');
  return { manifest, inference };
}
export function analyze(receipt) {
  compareReport(receipt.protocol, PROTOCOL);
  const exclusions = { mixed: 0, unknown: 0, partial: 0, silence: 0, nearSilent: 0, missingEmbedding: 0, noModel: 0 };
  const accepted = [];
  for (const r of receipt.rows) {
    if (r.label !== 'target' && r.label !== 'other') { if (!(r.label in exclusions)) fail('label'); exclusions[r.label]++; continue; }
    if (!Number.isFinite(r.r) || r.r < 0) fail('ratio');
    if (r.r < PROTOCOL.rMin) { exclusions.nearSilent++; continue; }
    if (!r.input || !r.output) { exclusions.missingEmbedding++; continue; }
    accepted.push(r);
  }
  const languages = ['zh', 'en', ...['mixed', 'und'].filter(lang => accepted.some(r => r.label === 'other' && r.language === lang))];
  const tables = reference => ({ overall: metrics(accepted, reference), byNegativeLanguage: Object.fromEntries(languages.map(lang =>
    [lang, metrics(accepted.filter(r => r.label === 'target' || r.language === lang), reference)])) });
  const main = tables(receipt.reference), permutation = tables(receipt.permutationReference);
  const m = main.overall, p = permutation.overall, reasons = [];
  if (m.cosOut === null || m.cosIn === null) reasons.push('missing-two-class-support');
  else { if (m.cosOut < .80) reasons.push('output-auc-below-0.80'); if (!passesImprovement(m.cosOut, m.cosIn)) reasons.push('improvement-below-0.05'); }
  if (![p.cosIn, p.cosOut].every(v => v !== null && v >= .4 && v <= .6)) reasons.push('permutation-not-chance');
  if (receipt.execution.tseCalls > 240 || ['zh', 'en'].some(l => receipt.inventory[l].selectedBlocks > 120)) fail('budget');
  const ratios = receipt.rows.filter(r => Number.isFinite(r.r)).map(r => r.r);
  return { schema: 'output-domain-separability@1', protocol: PROTOCOL, inventory: receipt.inventory,
    execution: receipt.execution, bindings: receipt.bindings || {}, totalBlocks: receipt.rows.length,
    exclusions, main, permutation, ratio: { n: ratios.length, min: quantile(ratios, 0), p05: quantile(ratios, .05), median: quantile(ratios, .5), p95: quantile(ratios, .95), max: quantile(ratios, 1) },
    decision: { value: reasons.length ? 'no_go' : 'go', reasons,
      gateImplementation: reasons.length ? '未进入门实现' : 'required-before-task-completion',
      conclusion: reasons.length ? '输出域验证这条路不走' : 'separability-only-not-gate-efficacy',
      next: reasons.length ? '训练型目标存在判定（personal VAD / TS-VAD），需另行批准外部中文语料' : 'preregister-and-evaluate-conditional-gate' },
    limitations: ['Fixed exposed owner pool; ownership and language are inherited, not independently labeled.',
      'Silence inside single-identity blocks is allowed; mixed-identity, unknown and partial boundary blocks are excluded.',
      'All positives are Chinese; en table compares the same Chinese positives against English negatives, not an English-target experiment.',
      'Block bootstrap ignores within-speaker/file dependence; CI is descriptive only. No heldout population or production claim.',
      'One prespecified other-speaker enrollment is a diagnostic, not an exchangeable-label randomization test; failure forces no_go.',
      'Near-silent/missing pairs are disclosed and excluded from both domains, never assigned favorable scores.'] };
}
async function filesBelow(dir) {
  const files = [];
  for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : 1)) {
    const p = resolve(dir, e.name); if (e.isSymbolicLink()) fail('source-symlink');
    if (e.isDirectory()) files.push(...await filesBelow(p)); else if (e.isFile() && e.name.endsWith('.wav')) files.push(p);
  } return files;
}
export async function inventory(config) {
  const groups = {}, summary = {};
  for (const lang of ['zh', 'en']) {
    const dir = config[`${lang}Root`], all = await filesBelow(dir), rows = [];
    // Whole parent videos duplicate their sentence leaves and are not independent clips.
    for (const p of all.filter(p => lang !== 'en' || /_sent\d+\.wav$/.test(p))) {
      const raw = await readFile(p), decoded = decodePcm(raw);
      rows.push({ name: relative(dir, p), path: p, sha256: hash(raw), contentSha256: decoded.contentSha256,
        frames: decoded.samples.length, seconds: decoded.samples.length / 16000, language: lang,
        speaker: lang === 'zh' ? basename(p).split('_').slice(0, 4).join('_') : null });
    }
    const unique = deduplicate(rows, lang), selected = [];
    for (const r of unique) for (let start = 0; start + 32000 <= r.frames && selected.length < 120; start += 32000) selected.push({ ...r, start });
    groups[lang] = { unique, selected };
    summary[lang] = { scannedAudioFiles: all.length, candidateAudioFiles: rows.length,
      decodedContentUniqueBeforeVariantCollapse: new Set(rows.map(r => r.contentSha256)).size,
      uniqueAudioFiles: unique.length, uniqueSeconds: unique.reduce((n, r) => n + r.seconds, 0),
      speakers: lang === 'zh' ? new Set(unique.map(r => r.speaker)).size : null,
      availableBlocks: unique.reduce((n, r) => n + Math.floor(r.frames / 32000), 0), selectedBlocks: selected.length,
      variantOrContentDuplicatesRemoved: rows.length - unique.length, selectionSha256: hash(JSON.stringify(selected.map(({ name, contentSha256, start }) => ({ name, contentSha256, start })))) };
    if (!selected.length) fail('empty-language');
  }
  return { summary, groups };
}
const EMBED_PROGRAM = String.raw`
import sys,json,os,hashlib
os.environ['OMP_NUM_THREADS']='1'; os.environ['MKL_NUM_THREADS']='1'; os.environ['OPENBLAS_NUM_THREADS']='1'
import numpy as np
import sherpa_onnx as so
p=json.load(sys.stdin)
assert hashlib.sha256(open(p['model'],'rb').read()).hexdigest()==p['sha256']
e=so.SpeakerEmbeddingExtractor(so.SpeakerEmbeddingExtractorConfig(model=p['model'],num_threads=1,provider='cpu'))
out=[]
for name in p['files']:
 x=np.fromfile(name,dtype='<f4'); scale=np.sqrt(np.mean(x.astype(np.float64)**2))
 if not len(x) or not np.isfinite(x).all() or scale==0: out.append(None); continue
 x=(x*(.1/scale)).astype(np.float32)
 s=e.create_stream(); s.accept_waveform(16000,x); s.input_finished()
 if not e.is_ready(s): out.append(None); continue
 a=np.asarray(e.compute(s),dtype=np.float64)
 if a.size!=192 or not np.isfinite(a).all() or np.linalg.norm(a)==0: out.append(None); continue
 out.append((a/np.linalg.norm(a)).tolist())
print(json.dumps({'embeddings':out,'runtime':so.__version__,'provider':'cpu','threads':1},allow_nan=False))
`;
async function positiveBlocks(c, add, authenticated) {
  const { readWav } = await import('./real-detectors.mjs');
  const { routesFor, targetSupport } = await import('./long-target-probe.mjs');
  const manifest = authenticated.manifest, publicPilot = await json(resolve(ROOT, 'evidence/cascade/real-cascade-evaluation.json'));
  for (const split of ['calibration', 'heldout']) {
    const rawCache = await readFile(resolve(c.baseline, `${split}-outputs.json`));
    verifyCommitments({ [split]: rawCache }, { [split]: publicPilot.cacheHashes[`${split}-outputs.json`] });
    const cache = JSON.parse(rawCache), records = manifest.content.manifest.filter(r => r.split === split);
    for (const r of cache.receipts.filter(r => r.arm === 'B0' && r.referenceRole === 'primary')) {
      const rec = records[r.recordOrdinal], label = manifest.content.labels.find(l => l.recordId === rec.id);
      const xr = await readFile(resolve(manifest.locations.assetRoot, rec.asset)), yr = await readFile(resolve(c.baseline, r.file));
      const bound = publicPilot.stable.outputs.find(o => o.arm === 'B0' && o.referenceRole === 'primary' && o.split === split && o.recordOrdinal === r.recordOrdinal);
      if (hash(xr) !== rec.sha256 || !bound || hash(yr) !== bound.canonicalWavSha256) fail('pilot-sha');
      const x = decodePcm(xr).samples, y = readWav(yr);
      const recipe = manifest.content.recipes.find(p => p.id === rec.id);
      for (const b of r.blocks) await add({ cohort: 'pilot', language: languageFor(recipe, manifest.content.selection, b.start, b.validSamples), label: classify(label, b.start, b.validSamples),
        input: x.subarray(b.start, b.start + b.validSamples), output: y.subarray(b.start, b.start + b.validSamples), sourceSha256: rec.sha256, start: b.start });
    }
  }
  const selection = await json(resolve(c.longTarget, 'selection.json')), receipt = await json(resolve(c.longTarget, 'receipt.json'));
  const publicLong = await json(resolve(ROOT, 'evidence/cascade/long-target-probe.json'));
  if (hash(await readFile(resolve(c.longTarget, 'receipt.json'))) !== publicLong.bindings.receiptSha256 ||
      hash(await readFile(resolve(c.longTarget, 'selection.json'))) !== publicLong.bindings.selectionSha256) fail('long-receipt-sha');
  for (const s of selection.records) {
    const r = receipt.records.find(r => r.id === s.id && r.arm === 'B0'), raw = await readFile(s.path), yr = await readFile(resolve(c.longTarget, r.file));
    if (hash(raw) !== s.sha256 || hash(yr) !== publicLong.records.find(v => v.id === s.id && v.arm === 'B0').outputSha256) fail('long-sha');
    const x = decodePcm(raw).samples, y = readWav(yr), routes = routesFor(s, receipt.stage, receipt.segmentation, receipt.policy, x.length, 'B0');
    const starts = []; for (let i = 0; i < x.length; i += 32000) if (routes.codes.subarray(i, i + 32000).includes(2)) starts.push(i);
    if (starts.length !== r.blocks.length) fail('long-blocks');
    for (const start of starts) await add({ cohort: 'long-target', language: 'zh',
      label: start + 32000 > x.length ? 'partial' : targetSupport(x.subarray(start, start + 32000)).targetSamples > 0 ? 'target' : 'silence',
      input: x.subarray(start, start + 32000), output: y.subarray(start, start + 32000), sourceSha256: s.sha256, start });
  }
}
export async function run(config, dest) {
  // All writes, including raw checkpoints, are confined to this task checkout.
  const local = resolve(ROOT, '.quay'); dest = resolve(dest);
  if (dirname(dest) !== local || !/^output-domain-[a-z0-9-]+$/.test(basename(dest)) || await realpath(local) !== local) fail('private-destination');
  const authenticated = await authenticateSources(config), inv = await inventory(config);
  validateInventoryCommitments(inv.summary);
  const { checkModels, INFERENCE_PROGRAM } = await import('../continuous/run-activity-gates.mjs');
  const models = await checkModels(config.models), refs = authenticated.inference.references;
  models.python = resolveInterpreter(models, authenticated.inference, spawnSync);
  await mkdir(dest, { mode: 0o700 });
  await writeFile(resolve(dest, 'protocol.json'), JSON.stringify(PROTOCOL) + '\n', { mode: 0o600, flag: 'wx' });
  const rows = [], embeddingFiles = [];
  await writeFile(resolve(dest, 'inventory.json'), JSON.stringify(inv), { mode: 0o600, flag: 'wx' });
  const add = async r => {
    const i = rows.length, inputFile = `block-${i}-x.f32`, outputFile = `block-${i}-y.f32`;
    const rr = rms(r.input), ratio = rr ? rms(r.output) / rr : 0;
    await writeFile(resolve(dest, inputFile), Buffer.from(r.input.buffer, r.input.byteOffset, r.input.byteLength), { mode: 0o600, flag: 'wx' });
    await writeFile(resolve(dest, outputFile), Buffer.from(r.output.buffer, r.output.byteOffset, r.output.byteLength), { mode: 0o600, flag: 'wx' });
    rows.push({ cohort: r.cohort, label: r.label, language: r.language, sourceSha256: r.sourceSha256, start: r.start, r: ratio,
      inputFile, outputFile, inputSha256: hash(Buffer.from(r.input.buffer, r.input.byteOffset, r.input.byteLength)), outputSha256: hash(Buffer.from(r.output.buffer, r.output.byteOffset, r.output.byteLength)) });
    embeddingFiles.push(resolve(dest, inputFile), resolve(dest, outputFile));
  };
  await positiveBlocks(config, add, authenticated);
  const { gateWindows } = await import('../continuous/activity-policy.mjs');
  const { makeRoutes, routeAudio } = await import('./real-detectors.mjs');
  const { WeSepExtractor } = await import('../../../src/extractor.ts');
  const manifest = await json(config.manifest), selection = manifest.content.selection.find(r => r.id === 'source-3');
  const referenceRaw = await readFile(manifest.locations.sourcePaths['source-3']);
  if (hash(referenceRaw) !== selection.sha256) fail('reference-sha');
  const reference = decodePcm(referenceRaw).samples.subarray(...selection.range);
  let extractor, tseCalls = 0;
  for (const lang of ['zh', 'en']) {
    const selected = inv.groups[lang].selected, paths = [...new Set(selected.map(r => r.path))];
    const records = paths.map((path, i) => { const r = selected.find(s => s.path === path); return { id: `negative-${i}`, path, sha256: r.sha256, durationSamples: r.frames, split: 'negative' }; });
    const vadChild = spawnSync(models.python, ['-I', '-c', INFERENCE_PROGRAM], { cwd: ROOT,
      input: JSON.stringify({ models, records: records.map(r => ({ ...r, frames: r.durationSamples })), enrollment: {},
        split: 'negative', widths: [1.5], references: refs, withSv: false, program: INFERENCE_PROGRAM }),
      encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, OMP_NUM_THREADS: '1', MKL_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' } });
    if (vadChild.error || vadChild.status !== 0) fail('vad-runtime');
    const detector = JSON.parse(vadChild.stdout);
    if (detector.records.length !== records.length || detector.inference.threads !== 1 || detector.inference.provider !== 'cpu') fail('vad-coverage');
    await writeFile(resolve(dest, `${lang}-vad.json`), JSON.stringify(detector), { mode: 0o600, flag: 'wx' });
    for (const rec of records) {
      const raw = await readFile(rec.path); if (hash(raw) !== rec.sha256) fail('negative-input-sha');
      const x = decodePcm(raw).samples, selectedStarts = new Set(selected.filter(r => r.path === rec.path).map(r => r.start));
      const windows = detector.records.find(r => r.id === rec.id).windows.map(w => ({ ...w, score: 1 }));
      const vad = gateWindows(windows, { threshold: 0, hysteresis: 0, hangoverSeconds: 0 }, x.length / 16000);
      const routes = makeRoutes({ frames: x.length, arm: 'B0', gates: { vad } });
      for (let i = 0; i < routes.codes.length; i++) if (!selectedStarts.has(Math.floor(i / 32000) * 32000)) routes.codes[i] = 0;
      const value = await routeAudio(x, routes, async mixture => {
        if (++tseCalls > 240) fail('budget');
        if (!extractor) {
          extractor = await WeSepExtractor.load({ modelDir: config.modelDir, threads: 1 });
          const pilot = await json(resolve(ROOT, 'evidence/cascade/real-cascade-evaluation.json'));
          if (extractor.info().threads !== 1 || extractor.info().modelSha256 !== pilot.stable.model.onnxSha256) fail('tse-identity');
        }
        return (await extractor.extract({ mixture, reference })).audio;
      });
      const starts = new Set(value.blocks.map(b => b.start));
      for (const start of selectedStarts) await add({ cohort: 'negative', language: lang, label: starts.has(start) ? 'other' : 'noModel',
        sourceSha256: rec.sha256, start, input: x.subarray(start, start + 32000), output: value.audio.subarray(start, start + 32000) });
      process.stderr.write(`output-domain negative-language=${lang} completed-files=${records.indexOf(rec) + 1}/${records.length} tse-calls=${tseCalls}\n`);
      // Checkpoint before the next expensive call. Resume is deliberately derivation-only.
      await writeFile(resolve(dest, 'partial.json'), JSON.stringify({ rows, tseCalls }), { mode: 0o600 });
    }
  }
  const child = spawnSync(models.python, ['-I', '-c', EMBED_PROGRAM], { cwd: ROOT,
    input: JSON.stringify({ model: models.sv.path, sha256: models.sv.sha256, files: embeddingFiles }), encoding: 'utf8',
    timeout: 1800000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, OMP_NUM_THREADS: '1', MKL_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' } });
  if (child.error || child.status !== 0) fail('embedding-runtime');
  const embeddings = JSON.parse(child.stdout);
  if (embeddings.embeddings.length !== rows.length * 2) fail('embedding-coverage');
  rows.forEach((r, i) => { r.input = embeddings.embeddings[i * 2]; r.output = embeddings.embeddings[i * 2 + 1]; });
  const candidates = rows.filter(r => r.cohort === 'negative' && r.input).sort((a, b) => a.sourceSha256.localeCompare(b.sourceSha256) || a.start - b.start);
  const index = parseInt(hash(PROTOCOL.permutationSeed).slice(0, 8), 16) % candidates.length;
  if (!candidates[index]) fail('permutation-support');
  const bindings = Object.fromEntries(await Promise.all(['evidence/cascade/real-cascade-evaluation.json', 'evidence/cascade/long-target-probe.json',
    'tools/experiments/cascade/output-domain-separability.mjs'].map(async p => [p, hash(await readFile(resolve(ROOT, p)))])));
  const receipt = { protocol: PROTOCOL, reference: refs.primary, permutationReference: candidates[index].input,
    permutationSelection: { sourceSha256: candidates[index].sourceSha256, start: candidates[index].start, index },
    inventory: inv.summary, execution: { tseCalls, threads: 1, provider: 'cpu', uploads: 0, trainingSteps: 0,
      positiveTseCalls: 0, embeddingRuntime: embeddings.runtime, embeddingCallsRequested: embeddingFiles.length }, bindings, rows };
  await writeFile(resolve(dest, 'receipt.json'), JSON.stringify(receipt), { mode: 0o600, flag: 'wx' });
  const report = analyze(receipt);
  await writeFile(resolve(dest, 'report.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  return report;
}
export async function deriveExisting(config, dest) {
  dest = resolve(dest);
  if (dirname(dest) !== resolve(ROOT, '.quay') || await realpath(dest) !== dest) fail('private-destination');
  const originalRaw = await readFile(resolve(dest, 'receipt.json'));
  // This is the one already-measured inference receipt, not permission to replace its outputs.
  if (hash(originalRaw) !== 'd6b7d6f2bffaa29f47caa509de222aeb7cabc90c314f15039c3acf02caf08737') fail('original-receipt');
  const receipt = JSON.parse(originalRaw), authenticated = await authenticateSources(config), inv = await inventory(config);
  validateInventoryCommitments(inv.summary); compareReport(inv.summary, receipt.inventory);
  compareReport(receipt.reference, authenticated.inference.references.primary);
  let i = 0;
  await positiveBlocks(config, async r => {
    const old = receipt.rows[i++];
    if (!old || old.cohort !== r.cohort || old.label !== r.label || old.sourceSha256 !== r.sourceSha256 || old.start !== r.start ||
      old.inputSha256 !== hash(Buffer.from(r.input.buffer, r.input.byteOffset, r.input.byteLength)) ||
      old.outputSha256 !== hash(Buffer.from(r.output.buffer, r.output.byteOffset, r.output.byteLength))) fail('derivation-positive-drift');
    old.language = r.language;
  }, authenticated);
  if (i !== receipt.rows.filter(r => r.cohort !== 'negative').length) fail('derivation-coverage');
  const negatives = ['zh', 'en'].flatMap(lang => inv.groups[lang].selected.map(r => ({ ...r, language: lang })));
  for (const selected of negatives) {
    const old = receipt.rows[i++], raw = await readFile(selected.path), samples = decodePcm(raw).samples.subarray(selected.start, selected.start + 32000);
    if (!old || old.cohort !== 'negative' || old.language !== selected.language || old.start !== selected.start ||
      hash(raw) !== selected.sha256 || old.sourceSha256 !== selected.sha256 ||
      old.inputSha256 !== hash(Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength))) fail('derivation-negative-drift');
  }
  if (i !== receipt.rows.length) fail('derivation-coverage');
  for (const r of receipt.rows) for (const key of ['input', 'output']) {
    const name = r[`${key}File`]; if (!/^block-\d+-[xy]\.f32$/.test(name)) fail('raw-name');
    if (hash(await readFile(resolve(dest, name))) !== r[`${key}Sha256`]) fail('raw-sha');
  }
  receipt.execution.inferenceProducerSha256 = receipt.bindings['tools/experiments/cascade/output-domain-separability.mjs'];
  receipt.execution.originalReceiptSha256 = hash(originalRaw);
  receipt.execution.derivationNewInferenceCalls = 0;
  receipt.bindings['tools/experiments/cascade/output-domain-separability.mjs'] = hash(await readFile(fileURLToPath(import.meta.url)));
  const raw = JSON.stringify(receipt), report = analyze(receipt);
  await writeFile(resolve(dest, 'derived-receipt.json'), raw, { mode: 0o600 });
  // Explicit derivation-only refresh of this task's report; original inference/report checkpoints stay untouched.
  await writeFile(resolve(ROOT, PUBLIC), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
  return { ok: true, mode: 'authenticated-derivation-only', newInferenceCalls: 0, receiptSha256: hash(raw), main: report.main.overall, decision: report.decision };
}
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { config: { type: 'string' }, select: { type: 'boolean' },
      run: { type: 'boolean' }, rebuild: { type: 'string' }, 'derive-existing': { type: 'string' }, 'private-out': { type: 'string' } } });
    if (v['derive-existing'] && v.config && !v.run && !v.select && !v.rebuild) {
      process.stdout.write(JSON.stringify(await deriveExisting(await json(resolve(v.config)), v['derive-existing'])) + '\n'); return 0;
    }
    if (v.rebuild && !v.run && !v.select && !v.config) {
      const derived = resolve(v.rebuild, 'derived-receipt.json');
      const present = await lstat(derived).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
      const report = analyze(await json(present ? derived : resolve(v.rebuild, 'receipt.json')));
      compareReport(report, await json(resolve(ROOT, PUBLIC))); process.stdout.write(JSON.stringify({ ok: true, mode: 'raw-rederivation', decision: report.decision }) + '\n'); return 0;
    }
    if (!v.config || !!v.run === !!v.select) fail('arguments');
    const c = await json(resolve(v.config));
    if (v.select) {
      const i = await inventory(c);
      process.stdout.write(JSON.stringify({ protocol: PROTOCOL, inventory: i.summary,
        uniqueAudio: Object.fromEntries(['zh', 'en'].map(lang => [lang, i.groups[lang].unique.map(({ path, ...r }) => r)])) }) + '\n'); return 0;
    }
    if (!v['private-out']) fail('private-destination');
    const report = await run(c, v['private-out']);
    // Never enter gate implementation as an accidental consequence of a measurement command.
    await writeFile(resolve(ROOT, PUBLIC), JSON.stringify(report, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    process.stdout.write(JSON.stringify({ ok: true, main: report.main.overall, permutation: report.permutation.overall, decision: report.decision }) + '\n'); return 0;
  } catch (e) { process.stderr.write((e.message?.startsWith('CAUSE=output-domain-') ? e.message : 'CAUSE=output-domain-input-or-runtime') + '\n'); return 1; }
}
if (process.argv[1] && await realpath(resolve(process.argv[1])).catch(() => null) === fileURLToPath(import.meta.url)) process.exitCode = await main();
