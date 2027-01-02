#!/usr/bin/env node
// Additive, read-only canonical-output replay. No TSE, training, network or gate implementation.
import { readFile, writeFile, mkdir, realpath } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { auc, decodePcm } from './output-domain-separability.mjs';
import { readWav } from './real-detectors.mjs';
import { digest } from '../continuous/activity-policy.mjs';
export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/output-domain-precheck-matched-negatives.json';
export const DOC = 'docs/experiments/output-domain-precheck-matched-negatives.md';
export const SELF = 'tools/experiments/cascade/output-domain-precheck-matched-negatives.mjs';
// Reporting-only correction: the original selection/producer commitment remains immutable.
export const FROZEN_PRODUCER = '8b9dc67d625ce5e7d4e0f16c38b420c941dd026d63a2ca8a1a49caa38b9990ea';
const ORIGINAL_REPORT = '1764ea057c83bc8203035aa27fd6fa4b8e42164652deff72671d3096718d03e3';
export const PROTOCOL = Object.freeze({ version: 2, blockSamples: 32000, frameSamples: 320, sampleRate: 16000,
  minimumPerSide: 30, minimumGroups: 10, minimumHeadroom: .05, minimumOutputAuc: .80,
  expectedInputAuc: [.8, .9], expectedRangeUsedForSelection: false, maximumNegativeTseCalls: 240,
  bootstrapReplicates: 2000, bootstrapSeed: 20270102, nearSilentRatio: .01,
  pairing: 'same original recording SHA and language zh; no cross-recording or cross-corpus substitutions',
  negatives: 'full known only-other; natural before constructed; stable record ordinal/start; greedy non-overlapping original ranges; no score-based selection',
  groups: 'connected components sharing recording SHA OR speaker identity; split whole components by SHA256(split-v2|component)',
  ci: 'recording-speaker-connected-component-paired-bootstrap',
  primary: '20ms ownership-weighted gain-normalized canonical-output energy delivery; identity/intelligibility NOT established',
  decisionOrder: 'C1 insufficient sides => data_insufficient (AUC/headroom undefined); otherwise headroom; otherwise group floor; otherwise output AUC and grouped delta CI',
  turn: 'a change between exclusive target and exclusive other identity states within the block, ignoring silence/overlap; other-to-other switches require identity annotations, never inferred from VAD',
  missingScores: 'never imputed; retain near-silent costs and disclose unscorable support; no AUROC on fewer than 30 scored pairs per side' });
export const hash = x => createHash('sha256').update(x).digest('hex');
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const fail = s => { throw new Error(`CAUSE=matched-precheck-${s}`); };
const equal = (a, b, s) => { if (!isDeepStrictEqual(a, b)) fail(s); };
const unique = a => [...new Set(a)].sort();
const sum = (a, key) => a.reduce((n, r) => n + r[key], 0);
const histogram = a => Object.fromEntries(unique(a.map(String)).map(v => [v, a.filter(x => String(x) === v).length]));
const quantile = (a, p) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * p)] ?? null;
const distribution = a => ({ n: a.length, min: quantile(a, 0), p05: quantile(a, .05), median: quantile(a, .5), p95: quantile(a, .95), max: quantile(a, 1) });
export const polarity = r => r.targetSupportRatio > 0 ? 'positive' : 'negative';
const layer = r => r.targetSupportRatio > 0 ? r.otherSupportRatio > 0 ? 'target+other' : 'only-target' : r.otherSupportRatio > 0 ? 'only-other' : 'silence';
export const freezeSelection = selection => ({ selection, sha256: hash(JSON.stringify(selection)) });
export function protocolState(frozen, current) {
  const valid = hash(JSON.stringify(current)) === frozen.sha256 && hash(JSON.stringify(frozen.selection)) === frozen.sha256;
  return { valid, status: valid ? 'frozen-before-scoring' : 'protocol-violation', adjudicationAllowed: valid };
}
const STRATA = ['only-target', 'only-other', 'target+other', 'turn-boundary', 'turn-boundary-target-supported', 'turn-boundary-no-target', 'near-silent'];
const inLayer = (r, name) => name === 'turn-boundary' ? r.turn : name === 'turn-boundary-target-supported' ? r.turn && polarity(r) === 'positive'
  : name === 'turn-boundary-no-target' ? r.turn && polarity(r) === 'negative' : name === 'near-silent' ? r.nearSilent : layer(r) === name;
export function composition(rows) {
  return Object.fromEntries(STRATA.map(name => {
    const rs = rows.filter(r => inLayer(r, name));
    return [name, { n: rs.length, positive: rs.filter(r => polarity(r) === 'positive').length,
      negative: rs.filter(r => polarity(r) === 'negative').length, groups: unique(rs.map(r => r.group)).length,
      targetSupportRatio: distribution(rs.map(r => r.targetSupportRatio)), otherSupportRatio: distribution(rs.map(r => r.otherSupportRatio)),
      intrinsicClass: ['only-target', 'target+other', 'turn-boundary-target-supported'].includes(name) ? 'positive-only'
        : ['only-other', 'turn-boundary-no-target'].includes(name) ? 'negative-only' : 'support-defined',
      role: 'composition-only-not-an-AUROC-population' }];
  }));
}
const CONTRASTS = Object.freeze({ C1: ['target+other', 'only-other'], C2: ['turn-boundary-target-supported', 'turn-boundary-no-target'], C3: ['only-target', 'only-other'] });
function matchedSides(rows, name) {
  if (!Object.hasOwn(CONTRASTS, name)) fail('contrast-not-preregistered');
  const [pl, nl] = CONTRASTS[name], eligible = rows.filter(r => r.corpus === 'owner' && r.language === 'zh' && r.recording && r.full && !r.unknown && r.admitted !== false);
  const p = eligible.filter(r => inLayer(r, pl) && polarity(r) === 'positive'), n = eligible.filter(r => inLayer(r, nl) && polarity(r) === 'negative');
  const keys = new Set(p.map(r => `${r.recording}:${r.language}`)), nkeys = new Set(n.map(r => `${r.recording}:${r.language}`));
  return { pl, nl, positive: p.filter(r => nkeys.has(`${r.recording}:${r.language}`)), negative: n.filter(r => keys.has(`${r.recording}:${r.language}`)),
    beforeMatching: { positive: p.length, negative: n.length } };
}
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
export function groupedCI(positive, negative) {
  const groups = unique([...positive, ...negative].map(r => r.group)), random = rng(PROTOCOL.bootstrapSeed), values = { cosIn: [], cosOut: [], difference: [] };
  const members = new Map(groups.map(g => [g, { p: positive.filter(r => r.group === g), n: negative.filter(r => r.group === g) }]));
  let invalidReplicates = 0;
  for (let k = 0; k < PROTOCOL.bootstrapReplicates; k++) {
    const p = [], n = [];
    for (let i = 0; i < groups.length; i++) { const m = members.get(groups[Math.floor(random() * groups.length)]); p.push(...m.p); n.push(...m.n); }
    if (!p.length || !n.length) { invalidReplicates++; continue; }
    const ai = auc(p.map(r => r.cosIn), n.map(r => r.cosIn)), ao = auc(p.map(r => r.cosOut), n.map(r => r.cosOut));
    values.cosIn.push(ai); values.cosOut.push(ao); values.difference.push(ao - ai);
  }
  return { method: PROTOCOL.ci, replicates: PROTOCOL.bootstrapReplicates, validReplicates: values.cosIn.length, invalidReplicates,
    ci95: Object.fromEntries(Object.entries(values).map(([k, a]) => [k, a.length ? [quantile(a, .025), quantile(a, .975)] : null])) };
}
export function contrast(rows, name) {
  const { pl, nl, positive: p, negative: n, beforeMatching } = matchedSides(rows, name);
  const groups = unique([...p, ...n].map(r => r.group)).length;
  const shortfalls = [['positive', pl, p.length], ['negative', nl, n.length]].filter(([, , n]) => n < 30).map(([side, layer, n]) => {
    const before = beforeMatching[side], lostToMatching = before - n;
    return { side, layer, n, missing: 30 - n, beforeMatching: before, lostToMatching,
      missingBeforeMatching: Math.max(0, 30 - before),
      kind: lostToMatching > 0 ? 'structural-matched-recording-support'
        : layer === 'turn-boundary-no-target' && before === 0 ? 'structural-identity-annotation-support'
        : side === 'negative' ? 'structural-corpus-support' : 'sampling-shortfall' };
  });
  const scored = r => Number.isFinite(r.cosIn) && Number.isFinite(r.cosOut);
  const result = { positive: { layer: pl, n: p.length, scored: p.filter(scored).length, groups: unique(p.map(r => r.group)).length },
    negative: { layer: nl, n: n.length, scored: n.filter(scored).length, groups: unique(n.map(r => r.group)).length }, beforeMatching, groups,
    splits: Object.fromEntries(['calibration', 'heldout'].map(s => [s, { positive: p.filter(r => r.split === s).length, negative: n.filter(r => r.split === s).length,
      groups: unique([...p, ...n].filter(r => r.split === s).map(r => r.group)).length }])),
    status: shortfalls.length ? 'insufficient-n' : 'unscored', shortfalls, cosIn: null, cosOut: null, difference: null, headroom: null,
    headroomCalculation: '1 - AUROC(cos_in); undefined when either side has n<30 or no paired scores; not imputed',
    expectedInputRange: [.8, .9], actualInputInExpectedRange: null, expectedRangeUsedForSelection: false,
    ciMethod: PROTOCOL.ci, ciUse: groups < 10 ? 'descriptive-not-for-decision' : 'decision-eligible', ci95: { cosIn: null, cosOut: null, difference: null } };
  if (shortfalls.length || ![...p, ...n].every(scored)) return result;
  const ci = groupedCI(p, n), cosIn = auc(p.map(r => r.cosIn), n.map(r => r.cosIn)), cosOut = auc(p.map(r => r.cosOut), n.map(r => r.cosOut));
  return { ...result, status: 'measured', cosIn, cosOut, difference: cosOut - cosIn, headroom: 1 - cosIn,
    actualInputInExpectedRange: cosIn >= .8 && cosIn <= .9, ci95: ci.ci95,
    bootstrap: { replicates: ci.replicates, validReplicates: ci.validReplicates, invalidReplicates: ci.invalidReplicates } };
}
export function decide(c1, negativeTotal) {
  const out = (value, meaning) => ({ value, meaning, criterion: 'C1', C2: 'parallel-secondary', C3: 'reference-only',
    AUROCAloneSufficient: false, gateImplementation: false });
  if (c1.positive.n < 30 || c1.negative.n < 30 || negativeTotal < 30 || c1.cosIn === null) return out('data_insufficient', '同录音匹配的 C1 两侧或同语料负类不足；不计算小样本 AUROC/headroom。');
  if (1 - c1.cosIn < .05 - 4 * Number.EPSILON) return out('criterion_inapplicable', '固定增量判据在饱和输入分数上不可测。');
  if (c1.groups < 10 || c1.ciUse !== 'decision-eligible' || !c1.ci95.difference) return out('data_insufficient', '独立录音/说话人分组不足，描述性 CI 不用于裁决。');
  return out(c1.cosOut >= .8 && c1.ci95.difference[0] > 0 ? 'go' : 'no_go', '在该数据与该评分下检验稳定增量；CI 含 0 不构成等效性或无信息证明。');
}
function assignGroups(rows) {
  const parent = rows.map((_, i) => i), seen = new Map();
  const find = i => parent[i] === i ? i : parent[i] = find(parent[i]);
  rows.forEach((r, i) => { for (const k of [...r.recordings.map(s => `r:${s}`), ...r.speakers.map(s => `s:${s}`)]) {
    if (seen.has(k)) parent[find(i)] = find(seen.get(k)); else seen.set(k, i);
  } });
  const components = new Map(); rows.forEach((r, i) => { const k = find(i); if (!components.has(k)) components.set(k, []); components.get(k).push(r); });
  for (const rs of components.values()) {
    const identity = JSON.stringify({ recordings: unique(rs.flatMap(r => r.recordings)), speakers: unique(rs.flatMap(r => r.speakers)) });
    const group = hash(identity), split = parseInt(hash(`split-v2|${identity}`).slice(0, 2), 16) % 2 ? 'heldout' : 'calibration';
    rs.forEach(r => { r.group = group; r.split = split; });
  }
}
const intersects = (intervals, a, b) => intervals.some(([x, y]) => Math.round(x * 16000) < b && Math.round(y * 16000) > a);
function frameMetadata(label, start, length) {
  let targetSamples = 0, otherSamples = 0, unknownSamples = 0, previous = 0, turn = false;
  for (let a = start; a < start + length; a += 320) {
    const b = Math.min(a + 320, start + length), t = intersects(label.target, a, b), n = intersects(label.nonTarget, a, b), u = intersects(label.unknown, a, b);
    if (t) targetSamples += b - a; if (n) otherSamples += b - a; if (u) unknownSamples += b - a;
    const state = t && !n ? 1 : n && !t ? 2 : 0;
    if (state) { if (previous && previous !== state) turn = true; previous = state; }
  }
  return { targetSamples, otherSamples, unknownSamples, turn, targetSupportRatio: targetSamples / length, otherSupportRatio: otherSamples / length };
}
const rawFloatHash = a => hash(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
const sourceBindingPaths = ['evidence/continuous/activity-gate-evaluation.json', 'evidence/cascade/real-cascade-evaluation.json',
  'evidence/cascade/long-target-probe.json', 'evidence/cascade/output-domain-separability.json'];
async function bindings() { return Object.fromEntries(await Promise.all([...sourceBindingPaths, SELF].map(async p => [p, hash(await readFile(resolve(ROOT, p)))]))); }
async function checkedFile(path, sha) { const raw = await readFile(path); if (hash(raw) !== sha) fail('source-commitment'); return raw; }
export async function inventory(config) {
  const manifest = await json(config.manifest), activity = await json(resolve(ROOT, sourceBindingPaths[0])), pilot = await json(resolve(ROOT, sourceBindingPaths[1]));
  const c = manifest.content;
  if (digest(c) !== activity.bindings.content || manifest.contentSha256 !== activity.bindings.content || digest(c.labels) !== activity.bindings.labels ||
      digest(c.recipes) !== activity.bindings.recipe || digest(c.selection) !== activity.bindings.selection || digest(c.manifest) !== activity.bindings.manifest) fail('manifest-commitment');
  const rows = [], records = [];
  for (const split of ['calibration', 'heldout']) {
    const cache = JSON.parse(await checkedFile(resolve(config.baseline, `${split}-outputs.json`), pilot.cacheHashes[`${split}-outputs.json`]));
    const recs = c.manifest.filter(r => r.split === split), receipts = cache.receipts.filter(r => r.arm === 'B0' && r.referenceRole === 'primary');
    if (receipts.length !== recs.length || unique(receipts.map(r => r.recordOrdinal)).length !== recs.length) fail('cache-coverage');
    for (const r of receipts) {
      const rec = recs[r.recordOrdinal], lab = c.labels.find(l => l.recordId === rec.id), recipe = c.recipes.find(p => p.id === rec.id);
      const inputRaw = await checkedFile(resolve(manifest.locations.assetRoot, rec.asset), rec.sha256), input = decodePcm(inputRaw).samples;
      const bound = pilot.stable.outputs.find(o => o.arm === 'B0' && o.referenceRole === 'primary' && o.split === split && o.recordOrdinal === r.recordOrdinal);
      if (!bound || bound.canonicalWavSha256 !== r.canonicalWavSha256 || input.length !== rec.durationSamples) fail('canonical-binding');
      const id = `pilot-${split}-${r.recordOrdinal}`, descriptor = { id, inputPath: resolve(manifest.locations.assetRoot, rec.asset), outputPath: resolve(config.baseline, r.file),
        inputSha256: rec.sha256, outputSha256: bound.canonicalWavSha256, frames: input.length, label: lab };
      records.push(descriptor);
      for (let start = 0; start < input.length; start += 32000) {
        const length = Math.min(32000, input.length - start), metadata = frameMetadata(lab, start, length);
        const parts = recipe.parts.filter(p => p.offsetSamples < start + length && p.offsetSamples + p.range[1] - p.range[0] > start);
        const sources = parts.map(p => c.selection.find(s => s.id === p.sourceId));
        const recordings = unique(sources.map(s => s.sha256)), languages = unique(sources.map(s => s.language));
        const originalRanges = parts.map((p, i) => ({ sha256: sources[i].sha256,
          a: p.range[0] + Math.max(start, p.offsetSamples) - p.offsetSamples,
          b: p.range[0] + Math.min(start + length, p.offsetSamples + p.range[1] - p.range[0]) - p.offsetSamples }));
        rows.push({ id: `${id}:${start}`, recordId: id, start, length, ...metadata, corpus: 'owner', recordings,
          recording: recordings.length === 1 ? recordings[0] : null, language: languages.length === 1 ? languages[0] : 'mixed',
          speakers: unique([...sources.map(s => s.identity), ...(metadata.targetSamples ? ['A'] : [])]), inheritedSplit: split,
          natural: rec.family === 'natural', originalRanges, full: length === 32000, unknown: metadata.unknownSamples > 0,
          modeled: r.blocks.some(b => b.start === start), inputPcmSha256: rawFloatHash(input.subarray(start, start + length)) });
      }
    }
  }
  const long = await json(resolve(ROOT, sourceBindingPaths[2]));
  const selection = JSON.parse(await checkedFile(resolve(config.longTarget, 'selection.json'), long.bindings.selectionSha256));
  await checkedFile(resolve(config.longTarget, 'receipt.json'), long.bindings.receiptSha256);
  const receipt = await json(resolve(config.longTarget, 'receipt.json'));
  for (const s of selection.records) {
    const inputRaw = await checkedFile(s.path, s.sha256), input = decodePcm(inputRaw).samples, r = receipt.records.find(r => r.id === s.id && r.arm === 'B0');
    const bound = long.records.find(r => r.id === s.id && r.arm === 'B0');
    if (!r || !bound || input.length !== s.frames) fail('long-coverage');
    const target = [];
    for (let a = 0; a < input.length; a += 320) {
      const b = Math.min(a + 320, input.length); let energy = 0; for (let i = a; i < b; i++) energy += input[i] ** 2;
      if (Math.sqrt(energy / (b - a)) >= .01) target.push([a / 16000, b / 16000]);
    }
    const label = { target, nonTarget: [], unknown: [] }, id = `long-${s.id}`;
    records.push({ id, inputPath: s.path, outputPath: resolve(config.longTarget, r.file), inputSha256: s.sha256,
      outputSha256: bound.outputSha256, frames: input.length, label });
    for (let start = 0; start < input.length; start += 32000) {
      const length = Math.min(32000, input.length - start);
      rows.push({ id: `${id}:${start}`, recordId: id, start, length, ...frameMetadata(label, start, length), corpus: 'owner', recordings: [s.sha256],
        recording: s.sha256, language: 'zh', speakers: ['A'], inheritedSplit: 'long-target-unassigned', natural: true,
        originalRanges: [{ sha256: s.sha256, a: start, b: start + length }], full: length === 32000, unknown: false,
        modeled: null, inputPcmSha256: rawFloatHash(input.subarray(start, start + length)) });
    }
  }
  assignGroups(rows);
  const occupied = new Map(), negatives = [];
  const candidates = rows.filter(r => r.full && !r.unknown && r.language === 'zh' && r.recording && layer(r) === 'only-other')
    .sort((a, b) => Number(b.natural) - Number(a.natural) || a.recordId.localeCompare(b.recordId) || a.start - b.start);
  for (const r of candidates) {
    const overlap = r.originalRanges.some(s => (occupied.get(s.sha256) || []).some(t => t.a < s.b && t.b > s.a));
    r.admitted = !overlap && negatives.length < 240;
    if (r.admitted) { negatives.push(r.id); for (const s of r.originalRanges) { if (!occupied.has(s.sha256)) occupied.set(s.sha256, []); occupied.get(s.sha256).push(s); } }
  }
  // Persist no absolute locators in the frozen selection. Paths live only in the ignored config.
  const selectionRecord = { protocol: PROTOCOL, sourceBindings: await bindings(), negatives,
    rows, sourceFiles: records.map(({ inputPath, outputPath, label, ...r }) => r),
    inventory: { candidateNegativeBlocks: candidates.length, selectedNegativeBlocks: negatives.length, duplicateOrOverlappingNegativeBlocks: candidates.length - negatives.length,
      sourceFiles: records.length, fullBlocks: rows.filter(r => r.full).length, partialBlocks: rows.filter(r => !r.full).length,
      positiveTseCalls: 0, negativeTseCalls: 0, cosineCallsBeforeFreeze: 0 } };
  return { selectionRecord, records };
}
async function physical(rows, records) {
  const framesByRecord = new Map(), gains = [];
  for (const rec of records) {
    const input = decodePcm(await checkedFile(rec.inputPath, rec.inputSha256)).samples;
    const output = readWav(await checkedFile(rec.outputPath, rec.outputSha256));
    if (output.length !== input.length) fail('output-length');
    const fs = [];
    for (let a = 0; a < input.length; a += 320) {
      const b = Math.min(a + 320, input.length); let x = 0, y = 0;
      for (let i = a; i < b; i++) { if (!Number.isFinite(output[i])) fail('output-nonfinite'); x += input[i] ** 2; y += output[i] ** 2; }
      const ix = Math.sqrt(x / (b - a)), oy = Math.sqrt(y / (b - a));
      if (ix >= .01) gains.push(oy / ix);
      fs.push({ a, b, ix, oy, t: intersects(rec.label.target, a, b), n: intersects(rec.label.nonTarget, a, b), u: intersects(rec.label.unknown, a, b) });
    }
    framesByRecord.set(rec.id, fs);
  }
  const sorted = gains.sort((a, b) => a - b), mid = Math.floor(sorted.length / 2);
  const gain = sorted.length ? sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2 : null;
  if (!(gain > 0)) fail('invalid-normalization-gain');
  const totals = { targetSamples: 0, missedTargetSamples: 0, exclusiveOtherSamples: 0, falseKeepSamples: 0, unknownSamples: 0,
    nearSilentTargetSamples: 0, nearSilentOtherSamples: 0, nearSilentTargetMissSamples: 0, nearSilentOtherFalseKeepSamples: 0,
    nearSilentTargetBlocks: 0, nearSilentNonTargetBlocks: 0, exactZeroTargetSamples: 0 };
  for (const r of rows) {
    const fs = framesByRecord.get(r.recordId).filter(f => f.a >= r.start && f.a < r.start + r.length);
    const ix2 = fs.reduce((s, f) => s + f.ix ** 2 * (f.b - f.a), 0), oy2 = fs.reduce((s, f) => s + f.oy ** 2 * (f.b - f.a), 0);
    r.nearSilent = ix2 > 0 ? Math.sqrt(oy2 / ix2) < .01 : oy2 === 0;
    if (r.nearSilent && r.targetSamples) totals.nearSilentTargetBlocks++;
    if (r.nearSilent && !r.targetSamples && r.otherSamples) totals.nearSilentNonTargetBlocks++;
    for (const f of fs) {
      const n = f.b - f.a, delivered = f.oy / gain >= .01;
      if (f.u) { totals.unknownSamples += n; continue; }
      if (f.t) {
        totals.targetSamples += n; if (!delivered) totals.missedTargetSamples += n; if (f.oy === 0) totals.exactZeroTargetSamples += n;
        if (r.nearSilent) { totals.nearSilentTargetSamples += n; if (!delivered) totals.nearSilentTargetMissSamples += n; }
      }
      if (f.n && !f.t) {
        totals.exclusiveOtherSamples += n; if (delivered) totals.falseKeepSamples += n;
        if (r.nearSilent) { totals.nearSilentOtherSamples += n; if (delivered) totals.nearSilentOtherFalseKeepSamples += n; }
      }
    }
  }
  return { gain, totals };
}
// Portable cells are aggregate ownership histograms, not media, embeddings or frame/cosine scores.
function pack(rows) {
  const cells = new Map();
  for (const r of rows) {
    const key = JSON.stringify([r.recording, r.language, r.group, r.split, r.inheritedSplit, r.full, r.unknown, r.turn, r.admitted !== false, r.nearSilent, r.targetSupportRatio, r.otherSupportRatio]);
    if (!cells.has(key)) cells.set(key, { recording: r.recording, language: r.language, group: r.group, split: r.split, inheritedSplit: r.inheritedSplit,
      full: r.full, unknown: r.unknown, turn: r.turn, admitted: r.admitted !== false, nearSilent: r.nearSilent,
      targetSupportRatio: r.targetSupportRatio, otherSupportRatio: r.otherSupportRatio, n: 0 });
    cells.get(key).n++;
  }
  return [...cells.values()];
}
function unpack(cells) {
  if (!Array.isArray(cells) || cells.length > 5000) fail('census-shape');
  const rows = [];
  for (const c of cells) {
    if (!Number.isInteger(c.n) || c.n < 1 || c.n > 2000 || ![c.targetSupportRatio, c.otherSupportRatio].every(v => Number.isFinite(v) && v >= 0 && v <= 1) ||
        !['calibration', 'heldout'].includes(c.split) || typeof c.group !== 'string') fail('census-value');
    for (let i = 0; i < c.n; i++) rows.push({ ...c, corpus: 'owner' });
  }
  return rows;
}
export function analyzeFacts(facts) {
  const rows = unpack(facts.cells), contrasts = Object.fromEntries(Object.keys(CONTRASTS).map(k => [k, contrast(rows, k)]));
  const c1 = contrasts.C1, negativeTotal = rows.filter(r => r.full && !r.unknown && r.admitted && r.language === 'zh' && layer(r) === 'only-other').length;
  const t = facts.physical.totals, seconds = key => t[key] / 16000;
  return { layers: composition(rows), contrasts, decision: decide(c1, negativeTotal), sameCorpusNegativeTotal: negativeTotal,
    grouping: { groups: unique(rows.map(r => r.group)).length, recordingFiles: unique(rows.map(r => r.recording).filter(Boolean)).length,
      calibration: unique(rows.filter(r => r.split === 'calibration').map(r => r.group)).length, heldout: unique(rows.filter(r => r.split === 'heldout').map(r => r.group)).length,
      inheritedSplits: histogram(rows.map(r => r.inheritedSplit)), inheritedSplitsAreIndependentSpeakerHoldouts: false,
      method: PROTOCOL.groups },
    frameAttribution: { frameSamples: 320, sampleRate: 16000, metric: PROTOCOL.primary, medianArmGain: facts.physical.gain,
      targetSupportSeconds: seconds('targetSamples'), potentialMissSeconds: seconds('missedTargetSamples'),
      targetEnergyDelivery: t.targetSamples ? 1 - t.missedTargetSamples / t.targetSamples : null,
      exclusiveOtherSupportSeconds: seconds('exclusiveOtherSamples'), potentialFalseKeepSeconds: seconds('falseKeepSamples'),
      unknownSeconds: seconds('unknownSamples'), exactZeroTargetSeconds: seconds('exactZeroTargetSamples'),
      denominator: 'exposed playback timelines, including partial blocks and repeated synthetic sources; not independent source duration',
      limitation: 'energy-only proxy under inherited 20ms ownership; overlap output cannot identify retained speaker or intelligibility' },
    nearSilent: { excludedFromCosts: false, threshold: 'block RMS(output)/RMS(input)<0.01; zero/zero separately included as silent',
      targetSupport: { blocks: t.nearSilentTargetBlocks, supportSeconds: seconds('nearSilentTargetSamples'),
        potentialMissSeconds: seconds('nearSilentTargetSamples'), normalizedEnergyMissSeconds: seconds('nearSilentTargetMissSamples') },
      nonTargetSupport: { blocks: t.nearSilentNonTargetBlocks, supportSeconds: seconds('nearSilentOtherSamples'),
        potentialCorrectRejectionSeconds: seconds('nearSilentOtherSamples'), potentialFalseKeepSeconds: seconds('nearSilentOtherFalseKeepSamples') },
      implication: 'target near-silence is potential missed listening; absent near-silence is potential correct rejection, not automatically failure' },
    externalStress: { inMain: false, inAnyDecision: false, declaration: '跨语料 falcon 不进主判据，不参与任何裁决。',
      source: 'evidence/cascade/output-domain-separability.json', results: facts.externalStress,
      limitation: 'historical cross-corpus stress only; language/channel/corpus/recording confounded; no new inference or attribution to language alone' } };
}
export function inspectReport(report) {
  equal(report.protocol, PROTOCOL, 'protocol');
  if (report.schema !== 'output-domain-precheck-matched-negatives@2') fail('schema');
  equal(report.analysis, analyzeFacts(report.facts), 'analysis-rederivation');
  if (report.freeze.sha256 !== report.facts.frozenSelectionSha256 || report.freeze.status !== 'frozen-before-scoring' || !report.freeze.adjudicationAllowed) fail('freeze');
  if (report.derivation?.originalFrozenSelectionSha256 !== report.freeze.sha256 || report.derivation.currentReaderSha256 !== report.sourceBindings[SELF] ||
      report.derivation.newInferenceCalls !== 0 || ![FROZEN_PRODUCER, report.sourceBindings[SELF]].includes(report.derivation.originalInventoryProducerSha256)) fail('reader-provenance');
  equal(report.execution, { positiveTseCalls: 0, negativeTseCalls: 0, newEmbeddingCalls: 0, uploads: 0, trainingSteps: 0, paidCalls: 0, provider: 'cpu', threads: 1,
    mode: 'authenticated-existing-B0-replay-support-stop', scoringSkipped: 'every preregistered contrast has an insufficient side; no undefined small-n AUROC reported' }, 'execution');
  if (Object.values(report.analysis.contrasts).some(c => c.status !== 'insufficient-n')) fail('support-stop-not-applicable');
  return { ok: true, decision: report.analysis.decision.value };
}
export async function derive(config, privateOut) {
  const frozen = await json(resolve(privateOut, 'selection.json')), current = await inventory(config);
  const readerSha256 = current.selectionRecord.sourceBindings[SELF], producerSha256 = frozen.selection.sourceBindings[SELF];
  if (producerSha256 !== FROZEN_PRODUCER && producerSha256 !== readerSha256) fail('unrecognized-inventory-producer');
  // Only the implementation identity may differ for this reader correction. Every protocol,
  // row, order, source commitment, original interval, group and negative choice still must match.
  current.selectionRecord.sourceBindings[SELF] = producerSha256;
  const state = protocolState(frozen, current.selectionRecord);
  if (!state.valid) return { schema: 'output-domain-precheck-matched-negatives@2', protocolViolation: state, decision: null };
  const rows = structuredClone(frozen.selection.rows);
  // Counts are checked BEFORE any cosine calculation. This dataset cannot certify the contrast.
  if (Object.keys(CONTRASTS).some(k => !contrast(rows, k).shortfalls.length)) fail('new-scoring-requires-separate-reviewed-run');
  const measurement = await physical(rows, current.records), old = await json(resolve(ROOT, sourceBindingPaths[3]));
  const facts = { cells: pack(rows), physical: measurement, frozenSelectionSha256: frozen.sha256,
    externalStress: { pooled: old.main.overall, byNegativeLanguage: old.main.byNegativeLanguage, enrollmentSubstitution: old.permutation.overall } };
  const report = { schema: 'output-domain-precheck-matched-negatives@2', protocol: PROTOCOL,
    freeze: { ...state, sha256: frozen.sha256, cosineCallsBeforeFreeze: 0, listRule: PROTOCOL.negatives },
    inventory: frozen.selection.inventory, sourceBindings: { ...frozen.selection.sourceBindings, [SELF]: readerSha256 },
    derivation: { originalInventoryProducerSha256: producerSha256, currentReaderSha256: readerSha256,
      originalFrozenSelectionSha256: frozen.sha256, change: 'shortfall-cause-classification-only; selection, protocol and source measurements unchanged', newInferenceCalls: 0 },
    sourceFiles: frozen.selection.sourceFiles, facts, analysis: analyzeFacts(facts),
    execution: { positiveTseCalls: 0, negativeTseCalls: 0, newEmbeddingCalls: 0, uploads: 0, trainingSteps: 0, paidCalls: 0, provider: 'cpu', threads: 1,
      mode: 'authenticated-existing-B0-replay-support-stop', scoringSkipped: 'every preregistered contrast has an insufficient side; no undefined small-n AUROC reported' },
    limitations: ['20ms labels are inherited energy/ownership, not newly human-verified identity truth.',
      'All original channels/source processing remain unverified; same-recording matching is byte-provenance, not new channel certification.',
      'Source A links the recording/speaker components; inherited calibration and heldout are not independent speaker groups.',
      'Turn-negative other-to-other switches lack identity annotations; never inferred from silence or energy.',
      'No small-n AUC, hence C1 headroom is undefined, not zero. Historical headroom is not substituted.',
      'No output-domain gate, miss-first operating point, training route or production claim.'] };
  inspectReport(report); return report;
}
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { inventory: { type: 'boolean' }, rebuild: { type: 'boolean' }, 'refresh-report': { type: 'boolean' }, config: { type: 'string' }, 'private-out': { type: 'string' } } });
    if (!v.config || !v['private-out'] || !!v.inventory === !!v.rebuild) fail('arguments');
    const dest = resolve(v['private-out']), local = resolve(ROOT, '.quay');
    if (dirname(dest) !== local || await realpath(local) !== local) fail('destination-outside-worktree');
    const config = await json(resolve(v.config));
    if (v.inventory) {
      const { selectionRecord } = await inventory(config), frozen = freezeSelection(selectionRecord);
      await mkdir(dest, { mode: 0o700 });
      await writeFile(resolve(dest, 'selection.json'), JSON.stringify(frozen) + '\n', { mode: 0o600, flag: 'wx' });
      process.stdout.write(JSON.stringify({ ok: true, mode: 'inventory-before-scoring', sha256: frozen.sha256, ...selectionRecord.inventory,
        decision: selectionRecord.inventory.selectedNegativeBlocks < 30 ? 'data_insufficient' : 'pending-counts-and-scores' }) + '\n'); return 0;
    }
    const report = await derive(config, dest);
    await writeFile(resolve(dest, 'report.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
    if (report.protocolViolation) { process.stdout.write(JSON.stringify(report) + '\n'); return 1; }
    const publicPath = resolve(ROOT, PUBLIC);
    const existing = await readFile(publicPath).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
    if (v['refresh-report']) {
      if (!existing) fail('refresh-missing-report');
      const previous = JSON.parse(existing);
      if (hash(existing) !== ORIGINAL_REPORT) {
        inspectReport(previous);
        equal(previous.facts, report.facts, 'refresh-facts-drift');
        equal(previous.sourceFiles, report.sourceFiles, 'refresh-source-drift');
        equal(previous.freeze, report.freeze, 'refresh-selection-drift');
      }
      const checkpoint = resolve(dest, `public-report-${hash(existing)}.json`);
      const saved = await readFile(checkpoint).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
      if (saved) equal(saved, existing, 'refresh-checkpoint-drift');
      else await writeFile(checkpoint, existing, { mode: 0o600, flag: 'wx' });
      await writeFile(publicPath, JSON.stringify(report, null, 2) + '\n');
    } else if (existing) equal(JSON.parse(existing), report, 'existing-report-drift');
    else await writeFile(publicPath, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    process.stdout.write(JSON.stringify({ ok: true, mode: 'canonical-replay', decision: report.analysis.decision, contrasts: report.analysis.contrasts }) + '\n'); return 0;
  } catch (e) { process.stderr.write((e.message?.startsWith('CAUSE=matched-precheck-') ? e.message : `CAUSE=matched-precheck-input-runtime:${e.code || e.name}`) + '\n'); return 1; }
}
if (process.argv[1] && await realpath(resolve(process.argv[1])).catch(() => null) === fileURLToPath(import.meta.url)) process.exitCode = await main();
