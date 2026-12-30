// Additive exploratory profile. No policy signing, model inference or production admission.
import { readFile, writeFile, mkdir, realpath, lstat, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve, dirname, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { canonicalJson } from './check-policy-lock.mjs';
import { sha256, fail } from './validate-manifest.mjs';
import { PILOT_METRIC_CONVENTIONS } from './pilot-metrics.mjs';
import { mergeIntervals } from './metrics.mjs';

export const APPROVAL_SHA256 = '41e0aa1dbc3300b0d3ef0a32899969b6ea645a8ca5bb47a7fd5367db1fdb9be0';
export const CONTRACT_SHA256 = 'afb48e189155034cb525555446d0c621d89c7c90f1e283f31d1a6d9aada6d9d4';
export const PROFILE = 'exploratory-pilot';
export const VERSION = 'continuous-exploratory-pilot-v1';
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const digest = value => sha256(canonicalJson(value));
const equal = (a, b) => canonicalJson(a) === canonicalJson(b);
const inside = (p, root) => { const r = relative(root, p); return !r || (r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r)); };
const reviewPins = {
  'source-groups.private.json': '874fb8a5822cdd0c74a817ac1985329f6dc0b6337d47c3ad81e4d72eb782dc41',
  'labels.private.json': 'cc046b6c4856a64ba0502e475127466e6cf23ae3f12dd8ba277886967b44c039',
};
const inventoryPin = 'a42cac7091878b044ed9b8399f189e6ba85b6a76ab5d0743c828f4f2af0a04d7';
// These parameters are implementation conventions, frozen before any candidate run.
export const LABEL_CONVENTIONS = Object.freeze({ version: 'pilot-energy-ownership@1', frameSamples: 320,
  sampleRate: 16000, rmsThreshold: 0.01, precisionSeconds: 0.02, frameTruth: 'tool-assisted-not-human-frame-truth',
  identityBasis: 'confirmed-ownership-regions-or-dataset-speaker-metadata',
  limitations: 'Energy activity can include noise and miss quiet speech; ownership is inherited, not inferred by SV.' });
const json = async p => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { fail('pilot-input'); } };
const bytes = async p => { try { return await readFile(p); } catch { fail('pilot-asset-unreadable'); } };
const put = (p, v) => writeFile(p, canonicalJson(v) + '\n', { mode: 0o600, flag: 'wx' });

export async function checkPilotApproval(path) {
  const raw = await bytes(path);
  if (sha256(raw) !== APPROVAL_SHA256) fail('pilot-approval-digest');
  const spec = JSON.parse(raw);
  // Approval was serialized by Python json.dumps(sort_keys=True, separators=(',', ':')).
  // Preserve numeric lexemes (e.g. 11.0), which JS JSON.parse/stringify would turn into 11.
  const numericTokens = new WeakMap();
  const lexical = JSON.parse(raw.toString(), (_key, value, context) => {
    if (typeof value !== 'number') return value;
    const token = {}; numericTokens.set(token, context.source); return token;
  });
  const canonicalApproval = value => numericTokens.has(value) ? numericTokens.get(value)
    : Array.isArray(value) ? '[' + value.map(canonicalApproval).join(',') + ']'
    : value !== null && typeof value === 'object' ? '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonicalApproval(value[k])).join(',') + '}'
    : JSON.stringify(value);
  if (sha256(canonicalApproval(lexical.contract)) !== CONTRACT_SHA256 || spec.contractSha256 !== CONTRACT_SHA256 ||
      spec.status !== 'human_confirmed' || spec.approval.decision !== 'approved' ||
      spec.approval.scope !== 'six-sample-assumptions-pilot-budgets-coverage' ||
      spec.contract.version !== VERSION) fail('pilot-approval-scope');
  // No caller key registry, signature or environment can replace this exact approval.
  return spec;
}

export function decodePcm16(buffer) {
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') fail('pilot-audio-format');
  let fmt, data;
  for (let i = 12; i + 8 <= buffer.length;) {
    const n = buffer.readUInt32LE(i + 4), name = buffer.toString('ascii', i, i + 4);
    if (i + 8 + n > buffer.length) fail('pilot-audio-format');
    if (name === 'fmt ') fmt = buffer.subarray(i + 8, i + 8 + n);
    if (name === 'data') data = buffer.subarray(i + 8, i + 8 + n);
    i += 8 + n + n % 2;
  }
  if (!fmt || fmt.length < 16 || !data || fmt.readUInt16LE(0) !== 1 || fmt.readUInt16LE(2) !== 1 ||
      fmt.readUInt32LE(4) !== 16000 || fmt.readUInt16LE(14) !== 16 || data.length % 2) fail('pilot-audio-format');
  const samples = new Float64Array(data.length / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = data.readInt16LE(2 * i) / 32768;
  return samples;
}
function encodePcm16(samples) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32768))), 44 + 2 * i);
  return b;
}
function activity(samples, start = 0, end = samples.length) {
  const result = [], frame = LABEL_CONVENTIONS.frameSamples;
  for (let i = start; i < end; i += frame) {
    let energy = 0; const stop = Math.min(end, i + frame);
    for (let j = i; j < stop; j++) energy += samples[j] ** 2;
    if (Math.sqrt(energy / (stop - i)) >= LABEL_CONVENTIONS.rmsThreshold) result.push([(i - start) / 16000, (stop - start) / 16000]);
  }
  return mergeIntervals(result);
}

export async function selectPilotSources(spec, specPath) {
  const reviewRoot = dirname(resolve(specPath)), reviews = {};
  for (const [name, pin] of Object.entries(reviewPins)) {
    const b = await bytes(resolve(reviewRoot, name));
    if (sha256(b) !== pin) fail('pilot-source-review-drift');
    reviews[name] = JSON.parse(b);
  }
  const review = reviews['source-groups.private.json'];
  const inventoryRef = review.inputs.find(r => r.sha256 === inventoryPin);
  if (!inventoryRef || sha256(await bytes(inventoryRef.path)) !== inventoryPin) fail('pilot-inventory-drift');
  const inventory = JSON.parse(await readFile(inventoryRef.path, 'utf8'));
  const sourcePaths = {}, audio = new Map(), selection = [];
  for (const s of spec.contract.samples) {
    const id = `source-${s.number}`, b = await bytes(s.path), samples = decodePcm16(b);
    if (sha256(b) !== s.sha256) fail('pilot-source-sha');
    const range = s.sourceSamples ?? [0, samples.length];
    if (range[0] < 0 || range[1] > samples.length || range[1] <= range[0] ||
        Math.abs((range[1] - range[0]) / 16000 - s.durationSeconds) > 1 / 16000) fail('pilot-source-range');
    const known = review.records.find(r => r.sha256 === s.sha256);
    const row = { id, number: s.number, sha256: s.sha256, range, sampleRate: 16000,
      split: [3, 4].includes(s.number) ? 'enrollment' : s.number === 1 ? 'calibration' : 'heldout',
      identity: s.number === 5 ? 'B' : 'A', identityConfirmed: true,
      identityProvenance: 'fixed-six-item-human-confirmation',
      activityProvenance: LABEL_CONVENTIONS.version, language: 'zh',
      sourceBoundary: 'stored-event', sourceProcessing: 'unverified',
      ancestor: s.sameAncestorGroup ?? known?.conservativeReviewGroup ?? `stored-event:${s.sha256}` };
    selection.push(row); sourcePaths[id] = s.path; audio.set(id, samples);
  }
  // One fixed, individually documented auxiliary speaker; the entire chapter is heldout.
  // A dataset speaker ID is used as identity metadata, never an EOT group or an SV prediction.
  const auxiliary = review.records.find(r => r.assetId === 'indexed-0001');
  if (!auxiliary || auxiliary.speakerId !== 'librispeech:6930' || auxiliary.speakerIdentityBasis !== 'dataset-speaker-id' ||
      !inventory.assets.some(a => a.actualSha256 === auxiliary.sha256 && a.path === auxiliary.path)) fail('pilot-identity');
  const auxBytes = await bytes(auxiliary.path), auxSamples = decodePcm16(auxBytes);
  if (sha256(auxBytes) !== auxiliary.sha256) fail('pilot-source-sha');
  selection.push({ id: 'auxiliary-1', number: null, sha256: auxiliary.sha256, range: [0, Math.min(48000, auxSamples.length)],
    sampleRate: 16000, split: 'heldout', identity: 'librispeech:6930', identityConfirmed: true,
    identityProvenance: 'dataset-speaker-id; distinct-from-confirmed-A-and-B-assumption',
    activityProvenance: LABEL_CONVENTIONS.version, language: 'en', sourceBoundary: 'stored-event', sourceProcessing: 'upstream-conversion-unverified',
    ancestor: auxiliary.conservativeReviewGroup });
  sourcePaths['auxiliary-1'] = auxiliary.path; audio.set('auxiliary-1', auxSamples);
  validatePilotGroups(selection);
  return { selection, sourcePaths, audio, reviewBindings: { ...reviewPins, inventory: inventoryPin } };
}

export function validatePilotGroups(selection) {
  if (!Array.isArray(selection) || selection.some(s => s.identityConfirmed !== true || !s.identity ||
      !s.identityProvenance || !s.ancestor || !s.sha256 || !['enrollment','calibration','heldout'].includes(s.split))) fail('pilot-identity');
  // Union both ancestor and whole-file byte identity; closure is transitive.
  const components = [];
  for (const row of selection) {
    const group = { keys: new Set([`ancestor:${row.ancestor}`, `sha:${row.sha256}`]), splits: new Set([row.split]) };
    for (let i = components.length - 1; i >= 0; i--) if ([...components[i].keys].some(k => group.keys.has(k))) {
      components[i].keys.forEach(k => group.keys.add(k)); components[i].splits.forEach(k => group.splits.add(k)); components.splice(i, 1);
    }
    if (group.splits.size > 1) fail('pilot-split-leakage');
    components.push(group);
  }
  return components.length;
}

function makeRecipes(selection, audio) {
  const recipes = [], byId = new Map(selection.map(s => [s.id, s]));
  const part = (id, offsetSamples = 16000, gain = 1, range = byId.get(id).range) => ({ sourceId: id, range, offsetSamples, gain });
  const add = (id, split, scene, family, durationSamples, parts, details = {}) => {
    if (parts.some(p => byId.get(p.sourceId).split !== split)) fail('pilot-split-leakage');
    recipes.push({ id, split, scene, family, durationSamples, sampleRate: 16000, parts, seed: 0, ...details });
  };
  for (const s of selection) {
    const len = s.range[1] - s.range[0];
    add(`source-window-${s.id}`, s.split, s.identity === 'A' ? 'P0' : 'P1', 'natural', len, [part(s.id, 0)],
      { cleanStemAvailable: true, primaryEnrollment: s.number === 3, prespecifiedSensitivity: s.number === 4 });
  }
  // Silence is exact inserted zeros, not a claim about an unreviewed natural background.
  for (const split of ['calibration', 'heldout']) add(`digital-silence-${split}`, split, 'silence', 'synthetic', 80000, [], { silenceKind: 'digital-zeros' });
  const rms = p => { const v = audio.get(p.sourceId); let n = 0; for (let i = p.range[0]; i < p.range[1]; i++) n += v[i] ** 2; return Math.sqrt(n / (p.range[1] - p.range[0])); };
  const t = part('source-6'), b = part('source-5', 16000, 1, [40000, 88000]);
  for (const snrDb of [-5, 0, 5, 10]) {
    const gain = rms(t) / (rms(b) * 10 ** (snrDb / 20));
    if (!Number.isFinite(gain) || gain <= 0) fail('pilot-source-energy');
    add(`overlap-snr-${snrDb}`, 'heldout', 'P3', 'synthetic', 80000, [t, { ...b, gain }], { snrDb, snrDefinition: 'whole-selected-stem-RMS-before-common-headroom', cleanStemAvailable: true });
  }
  add('non-target-two-source-overlap', 'heldout', 'P4', 'synthetic', 80000,
    [b, part('auxiliary-1', 16000)], { nonTargetSources: 2, nonTargetIdentities: 2, targetSiSdri: null });
  add('constructed-B-then-C', 'heldout', 'P2', 'synthetic', 240000,
    [part('source-5', 16000), part('source-6', 176000)]);
  // Preserve original B-to-C ordering and the unlabelled gap; never call that gap silence.
  add('natural-B-to-C', 'heldout', 'P2', 'natural', 200000,
    [part('source-5', 0, 1, [40000, 240000])], { ownershipRegions: [part('source-5', 0), part('source-6', 152000)], unknownIntervals: [[8, 9.5]], cleanStemAvailable: false });
  for (const id of ['source-1', 'source-2']) {
    const row = byId.get(id), len = row.range[1] - row.range[0];
    add(`return-${id}`, row.split, 'return', 'synthetic', len * 2 + 320000,
      [part(id, 0), part(id, len + 320000)], { absenceSeconds: 20 });
  }
  return recipes;
}
function render(recipe, audio, selection) {
  const output = new Float64Array(recipe.durationSamples), byId = new Map(selection.map(s => [s.id, s]));
  for (const p of recipe.parts) {
    const samples = audio.get(p.sourceId);
    for (let i = p.range[0]; i < p.range[1]; i++) output[p.offsetSamples + i - p.range[0]] += samples[i] * p.gain;
  }
  let peak = 0; for (const s of output) peak = Math.max(peak, Math.abs(s));
  const headroom = peak > .95 ? .95 / peak : 1;
  for (let i = 0; i < output.length; i++) output[i] *= headroom;
  const target = [], nonTarget = [], ownership = recipe.ownershipRegions ?? recipe.parts;
  for (const p of ownership) {
    const intervals = activity(audio.get(p.sourceId), ...p.range).map(([a, b]) => [a + p.offsetSamples / 16000, b + p.offsetSamples / 16000]);
    (byId.get(p.sourceId).identity === 'A' ? target : nonTarget).push(...intervals);
  }
  return { bytes: encodePcm16(output), headroom, label: { recordId: recipe.id,
    target: mergeIntervals(target), nonTarget: mergeIntervals(nonTarget),
    unknown: recipe.unknownIntervals ?? [], reliableFrameTruth: false, assumptionBased: true,
    identityProvenance: 'fixed-selection-ownership', activityProvenance: LABEL_CONVENTIONS,
    sceneProvenance: recipe.family === 'synthetic' ? 'constructed-placement' : 'original-region-ownership',
    naturalEnvironmentVerified: false, naturalOverlapVerified: false } };
}
export async function derivePilot(spec, specPath) {
  const { selection, sourcePaths, audio, reviewBindings } = await selectPilotSources(spec, specPath);
  const recipes = makeRecipes(selection, audio), rendered = recipes.map(r => render(r, audio, selection));
  const sourceGroups = selection.map(s => ({sourceId:s.id, ancestor:s.ancestor, sha256:s.sha256, split:s.split}));
  const manifest = recipes.map((r, i) => ({ id:r.id, split:r.split, scene:r.scene, family:r.family,
    asset:`${r.id}.wav`, sha256:sha256(rendered[i].bytes), durationSamples:r.durationSamples,
    parents:[...new Set(r.parts.map(p=>p.sourceId))], headroom:rendered[i].headroom,
    cleanStemAvailable:r.cleanStemAvailable ?? r.family === 'synthetic' }));
  const content = { version:VERSION, profile:PROFILE, approvalSha256:APPROVAL_SHA256, contractSha256:CONTRACT_SHA256,
    selection, sourceGroups, reviewBindings, manifest, labels:rendered.map(r=>r.label), recipes,
    reference:{ primary:'source-3', sensitivity:'source-4', selection:'prespecified-not-heldout-selected' },
    labelConventions:LABEL_CONVENTIONS, metricConventions:PILOT_METRIC_CONVENTIONS,
    sourceBoundary:'stored-event', sourceProcessing:'unverified', priorExposure:'fixed-heldout-not-untouched-blindtest',
    productionLabelsReliable:false, productionCorpusSufficient:false,
    limitations:['natural-environment-unverified','natural-overlap-unverified','coarse-tool-assisted-activity-not-frame-truth',
      'small-source-support-no-population-inference','no-calibration-interferer-or-overlap-support',
      'auxiliary-dataset-identity-distinctness-is-explicit-assumption','prior-source-processing-unverified'] };
  return { content, sourcePaths, rendered };
}

async function outsideRepository(path) {
  const absolute = resolve(path); let actual;
  try { actual = await realpath(absolute); }
  catch { actual = resolve(await realpath(dirname(absolute)), relative(dirname(absolute), absolute)); }
  if (inside(actual, await realpath(repo))) fail('pilot-private-output-in-repo');
  return absolute;
}
const fixedFiles = content => ({ 'labels.json':content.labels, 'recipe.json':content.recipes,
  'source-group.json':content.sourceGroups, 'selection.json':content.selection });
export async function preparePilot({ specPath, privateOut }) {
  const spec = await checkPilotApproval(specPath), derived = await derivePilot(spec, specPath);
  const dest = await outsideRepository(privateOut);
  try { await mkdir(dest, {mode:0o700}); } catch { fail('pilot-private-output-exists'); }
  await mkdir(resolve(dest,'audio'), {mode:0o700});
  for (let i=0;i<derived.content.manifest.length;i++) await writeFile(resolve(dest,'audio',derived.content.manifest[i].asset),derived.rendered[i].bytes,{flag:'wx',mode:0o600});
  const input = { schema:'wesep-continuous/pilot-input@1',content:derived.content,
    locations:{assetRoot:resolve(dest,'audio'), sourcePaths:derived.sourcePaths} };
  await put(resolve(dest,'input.json'),input);
  for (const [name,value] of Object.entries(fixedFiles(derived.content))) await put(resolve(dest,name),value);
  await writeFile(resolve(dest,'approval.json'), await bytes(specPath),{flag:'wx',mode:0o600});
  await put(resolve(dest,'contract.json'),spec.contract);
  return { schema:'wesep-continuous/pilot-preparation@1', status:'prepared-pilot', profile:PROFILE,
    scoringStarted:false, sourceCount:derived.content.selection.length, recordCount:derived.content.manifest.length,
    contentSha256:digest(derived.content), exitCode:0 };
}
async function validateInput(input, spec, specPath) {
  if (!input || !['wesep-continuous/pilot-input@1','wesep-continuous/frozen-pilot@1'].includes(input.schema)) fail('pilot-input');
  const content = input.content;
  if (!content || content.productionLabelsReliable !== false || content.productionCorpusSufficient !== false) fail('pilot-production-claim');
  validatePilotGroups(content.selection);
  const expected = await derivePilot(spec,specPath);
  if (!equal(content.selection,expected.content.selection)) fail('pilot-selection-drift');
  if (!equal(content.labels,expected.content.labels)) fail('pilot-label-scope');
  if (!equal(content,expected.content)) fail('pilot-content-drift');
  if (!equal(input.locations?.sourcePaths,expected.sourcePaths)) fail('pilot-source-location');
  for (let i=0;i<content.manifest.length;i++) {
    const r=content.manifest[i], raw=await bytes(resolve(input.locations.assetRoot,r.asset));
    if (sha256(raw)!==r.sha256 || !raw.equals(expected.rendered[i].bytes)) fail('pilot-asset-drift');
  }
  if (input.schema==='wesep-continuous/frozen-pilot@1' && input.contentSha256!==digest(content)) fail('pilot-content-digest');
  return expected;
}
const stableBindings = content => ({ content:digest(content),manifest:digest(content.manifest),labels:digest(content.labels),
  recipe:digest(content.recipes),selection:digest(content.selection),sourceGroup:digest(content.sourceGroups),
  approval:APPROVAL_SHA256, contract:CONTRACT_SHA256 });
export function pilotReport(content) {
  const splitCounts = Object.fromEntries(['enrollment','calibration','heldout'].map(s=>[s,content.manifest.filter(r=>r.split===s).length]));
  const sceneCounts = Object.fromEntries(['silence','environment','P0','P1','P2','P3','P4','return'].map(s=>[s,{
    natural:content.manifest.filter(r=>r.scene===s&&r.family==='natural').length,
    synthetic:content.manifest.filter(r=>r.scene===s&&r.family==='synthetic').length }]));
  const used = new Map();
  for (const s of content.selection) { const ranges=used.get(s.sha256)??[]; ranges.push(s.range.map(n=>n/16000)); used.set(s.sha256,ranges); }
  let sourceSeconds=0; for(const ranges of used.values()) for(const [a,b] of mergeIntervals(ranges)) sourceSeconds+=b-a;
  const duration = intervals => intervals.reduce((n,[a,b])=>n+b-a,0);
  const bySplit=Object.fromEntries(['enrollment','calibration','heldout'].map(split=>{
    const pool=new Map();
    for(const s of content.selection.filter(s=>s.split===split))pool.set(s.sha256,[...(pool.get(s.sha256)??[]),s.range.map(n=>n/16000)]);
    const records=content.manifest.filter(r=>r.split===split),ids=new Set(records.map(r=>r.id)),labels=content.labels.filter(l=>ids.has(l.recordId));
    return [split,{sourceSeconds:[...pool.values()].reduce((n,r)=>n+duration(mergeIntervals(r)),0),
      naturalPlaybackSeconds:records.filter(r=>r.family==='natural').reduce((n,r)=>n+r.durationSamples/16000,0),
      syntheticPlaybackSeconds:records.filter(r=>r.family==='synthetic').reduce((n,r)=>n+r.durationSamples/16000,0),
      targetToolActivePlaybackSeconds:labels.reduce((n,l)=>n+duration(l.target),0),
      nonTargetToolActivePlaybackSeconds:labels.reduce((n,l)=>n+duration(l.nonTarget),0),
      unknownPlaybackSeconds:labels.reduce((n,l)=>n+duration(l.unknown),0)}];
  }));
  return {schema:'wesep-continuous/pilot-audit@1',version:VERSION,profile:PROFILE,status:'frozen-pilot',pilotReady:true,
    productionReady:false,labelsReliable:false,corpusSufficient:false,scoringStarted:false,candidateScoringStarted:false,
    sourceBoundary:'stored-event',sourceProcessing:'unverified',labelPrecisionSeconds:0.02,
    contentSha256:digest(content),bindings:stableBindings(content),
    support:{sourceCount:content.selection.length,knownSourceComponents:validatePilotGroups(content.selection),
      sourceSeconds,playbackSeconds:content.manifest.reduce((n,r)=>n+r.durationSamples/16000,0),splitCounts,sceneCounts,bySplit,
      fixedHeldout:true,untouchedBlindtest:false},limitations:content.limitations,exitCode:0};
}
export async function buildPilot({specPath,manifestPath,privateOut}) {
  const spec=await checkPilotApproval(specPath), input=await json(manifestPath);
  await validateInput(input,spec,specPath);
  const dest=await outsideRepository(privateOut), source=dirname(resolve(manifestPath));
  // prepare and build may share their task-prescribed directory; no file is overwritten.
  if(dest!==source) { try {await mkdir(dest,{mode:0o700});} catch {fail('pilot-private-output-exists');}
    for(const [name,value] of Object.entries(fixedFiles(input.content))) await put(resolve(dest,name),value);
    await writeFile(resolve(dest,'approval.json'),await bytes(specPath),{flag:'wx',mode:0o600});
    await put(resolve(dest,'contract.json'),spec.contract);
  } else {
    for(const [name,value] of Object.entries(fixedFiles(input.content))) if(!equal(await json(resolve(dest,name)),value)) fail('pilot-private-files');
    if(sha256(await bytes(resolve(dest,'approval.json')))!==APPROVAL_SHA256 || !equal(await json(resolve(dest,'contract.json')),spec.contract)) fail('pilot-approval-digest');
  }
  const frozen={...input,schema:'wesep-continuous/frozen-pilot@1',contentSha256:digest(input.content)};
  try {await put(resolve(dest,'manifest.json'),frozen);await writeFile(resolve(dest,'digest.sha256'),frozen.contentSha256+'\n',{flag:'wx',mode:0o600});}
  catch {fail('pilot-private-output-exists');}
  return pilotReport(input.content);
}
export async function auditPilot({specPath,manifestPath}) {
  const spec=await checkPilotApproval(specPath), frozen=await json(manifestPath);
  if(frozen.schema!=='wesep-continuous/frozen-pilot@1') fail('pilot-not-frozen');
  await validateInput(frozen,spec,specPath);
  const dir=dirname(resolve(manifestPath));
  for(const [name,value] of Object.entries(fixedFiles(frozen.content))) if(!equal(await json(resolve(dir,name)),value)) fail('pilot-private-files');
  if(sha256(await bytes(resolve(dir,'approval.json')))!==APPROVAL_SHA256 || !equal(await json(resolve(dir,'contract.json')),spec.contract)) fail('pilot-approval-digest');
  if((await bytes(resolve(dir,'digest.sha256'))).toString()!==digest(frozen.content)+'\n') fail('pilot-content-digest');
  return pilotReport(frozen.content);
}
export function assertPublicPilotReport(v) {
  // Compare against a fixed aggregate shape rather than letting any private payload through.
  const allowed=['schema','version','profile','status','pilotReady','productionReady','labelsReliable','corpusSufficient','scoringStarted',
    'candidateScoringStarted','sourceBoundary','sourceProcessing','labelPrecisionSeconds','contentSha256','bindings','support','limitations','exitCode'];
  if(!v || Object.keys(v).sort().join('|')!==allowed.sort().join('|') || v.schema!=='wesep-continuous/pilot-audit@1' ||
      v.status!=='frozen-pilot' || v.pilotReady!==true || [v.productionReady,v.labelsReliable,v.corpusSufficient,v.scoringStarted,v.candidateScoringStarted].some(x=>x!==false)) fail('pilot-public-payload');
  const sha=/^[a-f0-9]{64}$/;
  if(!sha.test(v.contentSha256) || Object.keys(v.bindings).sort().join('|')!==['content','manifest','labels','recipe','selection','sourceGroup','approval','contract'].sort().join('|') || Object.values(v.bindings).some(s=>!sha.test(s))) fail('pilot-public-payload');
  if(v.version!==VERSION||v.profile!==PROFILE||v.sourceBoundary!=='stored-event'||v.sourceProcessing!=='unverified'||v.labelPrecisionSeconds!==.02||v.exitCode!==0) fail('pilot-public-payload');
  const support=v.support;
  if(Object.keys(support).sort().join('|')!==['sourceCount','knownSourceComponents','sourceSeconds','playbackSeconds','splitCounts','sceneCounts','bySplit','fixedHeldout','untouchedBlindtest'].sort().join('|') ||
      support.fixedHeldout!==true||support.untouchedBlindtest!==false) fail('pilot-public-payload');
  for(const k of ['sourceCount','knownSourceComponents','sourceSeconds','playbackSeconds']) if(!Number.isFinite(support[k])||support[k]<0) fail('pilot-public-payload');
  const countMap=(obj,keys)=>{if(Object.keys(obj).sort().join('|')!==keys.sort().join('|')||Object.values(obj).some(n=>!Number.isSafeInteger(n)||n<0))fail('pilot-public-payload');};
  countMap(support.splitCounts,['enrollment','calibration','heldout']);
  if(Object.keys(support.bySplit).sort().join('|')!==['calibration','enrollment','heldout'].join('|'))fail('pilot-public-payload');
  for(const s of Object.values(support.bySplit)) {
    if(Object.keys(s).sort().join('|')!==['sourceSeconds','naturalPlaybackSeconds','syntheticPlaybackSeconds','targetToolActivePlaybackSeconds','nonTargetToolActivePlaybackSeconds','unknownPlaybackSeconds'].sort().join('|') ||
      Object.values(s).some(n=>!Number.isFinite(n)||n<0))fail('pilot-public-payload');
  }
  if(Object.keys(support.sceneCounts).sort().join('|')!==['silence','environment','P0','P1','P2','P3','P4','return'].sort().join('|'))fail('pilot-public-payload');
  for(const s of Object.values(support.sceneCounts))countMap(s,['natural','synthetic']);
  const limits=['natural-environment-unverified','natural-overlap-unverified','coarse-tool-assisted-activity-not-frame-truth',
    'small-source-support-no-population-inference','no-calibration-interferer-or-overlap-support',
    'auxiliary-dataset-identity-distinctness-is-explicit-assumption','prior-source-processing-unverified'];
  if(!equal(v.limitations,limits)) fail('pilot-public-payload');
}
export async function pilotMain(mode,args,assertExistingPublicReport=assertPublicPilotReport) {
  let result;
  try {
    const v=parseArgs({args,strict:true,options:{profile:{type:'string'},'pilot-contract':{type:'string'},manifest:{type:'string'},'private-out':{type:'string'},out:{type:'string'}}}).values;
    if(v.profile!==PROFILE || !v['pilot-contract'] || (mode==='prepare'&&v.out) || (mode!=='prepare'&&!v.manifest) || (mode!=='audit'&&!v['private-out'])) fail('pilot-arguments');
    // Only the declared public artifact is writable, not arbitrary private paths.
    // Resolve ancestors and reject symlink/hardlink leaves before any construction.
    if(v.out) {
      const out=resolve(v.out), expected=resolve(await realpath(repo),'evidence/continuous/corpus-audit.json');
      if(out!==resolve(repo,'evidence/continuous/corpus-audit.json') || resolve(await realpath(dirname(out)),'corpus-audit.json')!==expected) fail('pilot-public-output-location');
      const info=await lstat(out).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
      if(info && (!info.isFile()||info.isSymbolicLink()||info.nlink!==1))fail('pilot-output-alias');
      if(info) {
        try {assertExistingPublicReport(await json(out));}catch {fail('pilot-output-alias');}
      }
    }
    const options={specPath:resolve(v['pilot-contract']),manifestPath:v.manifest&&resolve(v.manifest),privateOut:v['private-out']&&resolve(v['private-out'])};
    result=await (mode==='prepare'?preparePilot:mode==='audit'?auditPilot:buildPilot)(options);
    if(mode!=='prepare')assertPublicPilotReport(result);
    if(v.out) {
      // Rename replaces a raced leaf link rather than following it into private data.
      const temporary=resolve(dirname(v.out),`.pilot-audit-${randomUUID()}.tmp`);
      try {await writeFile(temporary,JSON.stringify(result,null,2)+'\n',{mode:0o600,flag:'wx'});await rename(temporary,resolve(v.out));}
      finally {await unlink(temporary).catch(()=>{});}
    }
  } catch(e) {
    const cause=typeof e.causeCode==='string'&&/^pilot-[a-z-]+$/.test(e.causeCode)?e.causeCode:'pilot-input';
    process.stderr.write(`CAUSE=${cause}\n`);result={schema:'wesep-continuous/pilot-refusal@1',profile:PROFILE,status:'refused',pilotReady:false,scoringStarted:false,cause,exitCode:1};
  }
  process.stdout.write(JSON.stringify(result,null,2)+'\n');return result.exitCode;
}
