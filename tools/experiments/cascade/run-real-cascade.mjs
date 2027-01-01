#!/usr/bin/env node
// Local research only: no network, uploads, training or production API changes.
import { readFile, writeFile, mkdir, readdir, lstat, realpath, rename, unlink } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { register } from 'tsx/esm/api';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { privateDirectory } from '../continuous/run-activity-gates.mjs';
import { validateReadDerivation } from './read-derivation.mjs';
import { checkActivityGates } from '../continuous/check-activity-gates.mjs';
import { admit as admitWeSep, scoreRecord, summarizeRows, budgetDecision } from '../continuous/run-oracle-routing.mjs';
import { decodePcm16 } from '../continuous/pilot-contract.mjs';
import { mergeIntervals } from '../continuous/metrics.mjs';
import { fail, digest, SEGMENTATION, CONVENTIONS, INFERENCE_PROGRAM, inferOverlap, decodeOverlap, activityGates, makeRoutes, routeAudio, wavBytes } from './real-detectors.mjs';
register();
const { WeSepExtractor } = await import('../../../src/extractor.ts');
export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/real-cascade-evaluation.json';
export const ARMS = Object.freeze(['B0','B1','B2']);
export const defaultPrivateOut = () => process.env.WESEP_PRIVATE_CASCADE_RUN || resolve(homedir(), '.local/share/wesep-cascade-private/wesep-baseline-20261231-v4');
export const json = async p => JSON.parse(await readFile(p, 'utf8'));
export const bytes = x => Buffer.from(x.buffer, x.byteOffset, x.byteLength);
export const put = (dir, name, v) => writeFile(resolve(dir, name), JSON.stringify(v) + '\n', { mode: 0o600, flag: 'wx' });
export const same = (a,b,name) => { if (!isDeepStrictEqual(a,b)) fail(name); };
export async function privateOutPath(path, create = false) { return privateDirectory(path, create); }
export async function cacheHashes(dir) {
  const names = (await readdir(dir)).filter(n => /\.(json|wav|f32|md)$/.test(n) && n !== 'cached-report.json').sort();
  return Object.fromEntries(await Promise.all(names.map(async name => {
    const p = resolve(dir,name), st = await lstat(p);
    if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || (st.mode & 0o077)) fail('cache-permissions');
    return [name,sha256(await readFile(p))];
  })));
}
const SOURCES = ['tools/experiments/cascade/run-real-cascade.mjs','tools/experiments/cascade/real-detectors.mjs',
  'tools/experiments/cascade/read-derivation.mjs','tools/experiments/continuous/activity-evidence-root.mjs',
  'tools/experiments/continuous/run-oracle-routing.mjs','tools/experiments/continuous/activity-policy.mjs',
  'tools/experiments/continuous/pilot-metrics.mjs','tools/experiments/continuous/metrics.mjs','tools/evidence/target_absent.mjs',
  'tools/experiments/continuous/pilot-contract.mjs','tools/experiments/continuous/check-policy-lock.mjs','tools/experiments/continuous/validate-manifest.mjs',
  'tools/experiments/continuous/run-activity-gates.mjs','tools/experiments/continuous/check-activity-gates.mjs',
  'src/extractor.ts','src/model.ts','src/runtime/node.ts','src/audio.ts','src/errors.ts','src/quality.ts'];
export async function codeBindings() { return Object.fromEntries(await Promise.all(SOURCES.map(async p => [p, sha256(await readFile(resolve(ROOT,p)))]))); }
export function defaults(o) {
  const base = resolve(homedir(), '.local/share');
  return { ...o, phase: o.phase, privateOut: o.privateOut || defaultPrivateOut(),
    activityPrivate: o.activityPrivate || process.env.WESEP_ACTIVITY_PRIVATE || resolve(base,'wesep-continuous-private/activity-gate-three-arm-20261231-44f4d19'),
    modelDir: o.modelDir || process.env.WESEP_CASCADE_MODEL || resolve(base,'wesep-model-release/staging/v1.0.0'),
    segmentationDir: o.segmentationDir || process.env.WESEP_SEGMENTATION_DIR || resolve(base,'wesep-cascade-private/official-segmentation-20261231/release-20261231/sherpa-onnx-pyannote-segmentation-3-0') };
}
export async function admit(options) {
  const o = defaults(options);
  if (o.phase !== 'wesep-baseline') fail('phase-not-run');
  const activity = await checkActivityGates({ reportPath: o.activityReport, privateOut: o.activityPrivate });
  const ai = await json(resolve(o.activityPrivate,'invocation.json'));
  const source = await admitWeSep({ profile: 'exploratory-pilot', specPath: o.specPath, manifestPath: o.manifestPath, modelDir: o.modelDir });
  same(ai.bindings.content,source.audit.bindings.content,'activity-corpus');
  const registry = await json(ai.options.modelsPath), model = resolve(o.segmentationDir,'model.onnx');
  if (sha256(await readFile(model)) !== SEGMENTATION.sha256 || sha256(await readFile(resolve(o.segmentationDir,'LICENSE'))) !== SEGMENTATION.licenseSha256 ||
      sha256(await readFile(resolve(o.segmentationDir,'export-onnx.py'))) !== SEGMENTATION.conversionSha256) fail('overlap-asset');
  const activityLock = await json(resolve(o.activityPrivate,'policy-lock.json'));
  const inferences = {};
  for (const split of ['calibration','heldout']) inferences[split] = await json(resolve(o.activityPrivate,`${split}-inference.json`));
  registry.python ||= inferences.calibration.inference.python;
  if (typeof registry.python !== 'string' || !registry.python.length) fail('detector-interpreter');
  return { o, source, registry, activity, activityLock, inferences, model, activityReportSha256: sha256(await readFile(o.activityReport)) };
}
function stemsFor(recipe, source, headroom) {
  if (recipe.family !== 'synthetic' || recipe.cleanStemAvailable === false) return null;
  const target = new Float32Array(recipe.durationSamples), interferer = new Float32Array(recipe.durationSamples);
  for (const part of recipe.parts) {
    const selected = source.frozen.content.selection.find(s => s.id === part.sourceId), x = source.sources.get(selected.id), out = selected.identity === 'A' ? target : interferer;
    for (let i = part.range[0]; i < part.range[1]; i++) out[part.offsetSamples + i - part.range[0]] += x[i] * part.gain * headroom;
  } return { target, interferer };
}
export function codeIntervals(codes, value) {
  const out = []; let start = null;
  for (let i = 0; i <= codes.length; i++) {
    if (i < codes.length && codes[i] === value && start === null) start = i;
    if ((i === codes.length || codes[i] !== value) && start !== null) { out.push([start / 16000,i / 16000]); start = null; }
  } return out;
}
export function scoreOutput({ source, record, result, routes, arm, audio }) {
  const label = source.frozen.content.labels.find(l => l.recordId === record.id), recipe = source.frozen.content.recipes.find(r => r.id === record.id);
  const score = scoreRecord({ input: audio, label, result: { output: result.audio, modelSamples: result.routedSamples, modelCalls: result.modelCalls,
    contextSamples: result.contextSamples, validModelSamples: result.validModelSamples }, scene: record.scene, family: record.family, stems: stemsFor(recipe,source,record.headroom) });
  // Canonical unknown metrics retain the approved label convention; detector rejects are a separate observable, not new truth.
  score.detectorUnknownSeconds = routes.unknownRejectedSamples / 16000;
  if (record.scene === 'return') {
    const second = recipe.parts[1].offsetSamples / 16000, target = label.target.filter(([a]) => a >= second), active = [];
    for (let start = 0; start < result.audio.length; start += 320) {
      const end = Math.min(start + 320,result.audio.length); let energy = 0;
      for (let i = start; i < end; i++) energy += result.audio[i] ** 2;
      if (Math.sqrt(energy / (end-start)) >= .01) active.push([start / 16000,end / 16000]);
    }
    const kept = mergeIntervals(active).flatMap(([a,b]) => target.map(([c,d]) => [Math.max(a,c),Math.min(b,d)])).filter(([a,b]) => a < b);
    score.returnLatencySeconds = target.length && kept.length ? kept[0][0] - target[0][0] : null;
    score.returnMissed = target.length > 0 && !kept.length;
  }
  return score;
}
export function groupsFor(rows) {
  const groups = [], metricKeys = ['falseKeepSecondsPerNonTargetActiveMinute','falseKeepEventsPerListeningHour','targetDurationRecall','targetDurationRecallP0','targetDurationRecallP3','p95OnsetCutSeconds','p95OffsetCutSeconds'];
  const summarize = selected => {
    const s = summarizeRows(selected); s.detectorUnknownSeconds = selected.reduce((n,r) => n + r.detectorUnknownSeconds,0);
    s.detectorUnknownRate = s.listeningSeconds ? s.detectorUnknownSeconds / s.listeningSeconds : null;
    for (const [key,field] of [['applicableRetentionMean','retention'],['applicableLeakageMean','leakage']]) {
      const values = selected.map(r=>r.source[field]).filter(v=>typeof v==='number');
      s[key] = values.length ? values.reduce((a,b)=>a+b,0)/values.length : null;
    } return s;
  };
  for (const referenceRole of ['primary','sensitivity']) for (const arm of ARMS) for (const split of ['calibration','heldout']) {
    const selected = rows.filter(r => r.referenceRole === referenceRole && r.arm === arm && r.split === split);
    const add = (scene,family,sourceGroup,values) => { const summary = summarize(values); groups.push({ referenceRole,arm,split,scene,family,sourceGroup,summary,
      budget: budgetDecision(summary), availability: values.length ? 'measured-coarse-pilot-labels' : 'unverified-no-support' }); };
    add('all','all','all',selected);
    for (const scene of ['silence','environment','P0','P1','P2','P3','P4','return']) for (const family of ['natural','synthetic']) add(scene,family,'all',selected.filter(r => r.scene === scene && r.family === family));
    for (const group of [...new Set(selected.flatMap(r => r.sourceGroups))].sort()) add('all','all',group,selected.filter(r => r.sourceGroups.includes(group)));
    for (const snr of [-5,0,5,10]) add(`P3-snr-${snr}`,'synthetic','all',selected.filter(r=>r.scene==='P3'&&r.snrDb===snr));
  }
  const worstGroups = [];
  for (const referenceRole of ['primary','sensitivity']) for (const arm of ARMS) for (const metric of metricKeys) {
    const descending = /falseKeep|Cut/.test(metric);
    const sorted = groups.filter(g => g.referenceRole === referenceRole && g.arm === arm && g.split === 'heldout' && g.sourceGroup !== 'all' && g.summary[metric] !== null)
      .sort((a,b) => (descending ? -1 : 1) * (a.summary[metric] - b.summary[metric]) || a.sourceGroup.localeCompare(b.sourceGroup));
    worstGroups.push({ referenceRole,arm,metric,sourceGroup: sorted[0]?.sourceGroup ?? null,value: sorted[0]?.summary[metric] ?? null });
  } return { groups,worstGroups };
}
export const keyFor = (record, ordinal, role, arm) => ({ referenceRole: role,recordOrdinal: ordinal,arm,split: record.split,scene: record.scene,family: record.family });
export async function inputRecord(source, r) {
  const raw = await readFile(resolve(source.frozen.locations.assetRoot,r.asset));
  if (sha256(raw) !== r.sha256) fail('input-sha');
  const audio = Float32Array.from(decodePcm16(raw)); if (audio.length !== r.durationSamples) fail('input-timeline'); return audio;
}
export function inferenceInputs(source,split) {
  return source.frozen.content.manifest.filter(r => r.split === split).map(r => ({ id:r.id,frames:r.durationSamples,sha256:r.sha256,path:resolve(source.frozen.locations.assetRoot,r.asset) }));
}
async function executeSplit(ctx, split, overlap, extractor, dest) {
  const rows = [], outputs = [], receipts = [], inference = ctx.inferences[split];
  for (const [ordinal,record] of ctx.source.frozen.content.manifest.filter(r => r.split === split).entries()) {
    const audio = await inputRecord(ctx.source,record), prediction = overlap.records.find(p => p.id === record.id);
    const decoded = decodeOverlap(prediction), activity = inference.records.find(p => p.id === record.id);
    for (const role of ['primary','sensitivity']) {
      const gates = activityGates(activity,inference.references,ctx.activityLock.payload.policy,audio.length / 16000,role);
      const reference = ctx.source.references.find(r => r.role === role);
      for (const arm of ARMS) {
        const key = keyFor(record,ordinal,role,arm), routes = makeRoutes({ frames:audio.length,arm,gates,overlap:decoded });
        const value = await routeAudio(audio,routes,async mixture => (await extractor.extract({ mixture,reference:reference.samples })).audio);
        const name = `${split}-${role}-${ordinal}-${arm}.wav`, raw = wavBytes(value.audio);
        await writeFile(resolve(dest,name),raw,{mode:0o600,flag:'wx'});
        let peak = 0; for (const v of value.audio) peak = Math.max(peak,Math.abs(v)); const gain = peak ? Math.min(100,.9/peak) : 1;
        const listenName = `listen-${name}`; await writeFile(resolve(dest,listenName),wavBytes(value.audio,gain),{mode:0o600,flag:'wx'});
        const blocks = [];
        for (const [i,b] of value.blocks.entries()) { const file = `${split}-${role}-${ordinal}-${arm}-context-${i}.wav`, raw = wavBytes(b.samples);
          await writeFile(resolve(dest,file),raw,{mode:0o600,flag:'wx'}); blocks.push({start:b.start,validSamples:b.validSamples,file,sha256:sha256(raw)}); }
        const out = { ...key,inputSha256:record.sha256,canonicalWavSha256:sha256(raw),frames:audio.length,routeSha256:sha256(routes.codes),
          modelCalls:value.modelCalls,contextSamples:value.contextSamples,validModelSamples:value.validModelSamples,
          routedSamples:value.routedSamples,passThroughSamples:routes.codes.filter(v=>v===1).length,
          mutedSamples:routes.codes.filter(v=>v===0).length,unknownRejectedSamples:routes.unknownRejectedSamples,maxBufferedSamples:routes.maxBufferedSamples,
          sampleRate:16000,nativeSampleRate:16000,delaySamples:0,generationSamples:value.blocks.length*32000 };
        const sourceGroups = [...new Set(record.parents.map(p => digest(ctx.source.frozen.content.selection.find(s=>s.id===p).ancestor).slice(0,16)))].sort();
        const score = scoreOutput({source:ctx.source,record,result:value,routes,arm,audio});
        out.source = score.source;
        rows.push({...key,...score,sourceGroups,snrDb:ctx.source.frozen.content.recipes.find(v=>v.id===record.id).snrDb ?? null}); outputs.push(out);
        receipts.push({...out,file:name,listenFile:listenName,listenGain:gain,blocks,clustering:gates.clustering,
          routes:{solo:codeIntervals(routes.codes,1),tse:codeIntervals(routes.codes,2),unknown:codeIntervals(routes.codes,3)}});
      }
    }
    process.stderr.write(`cascade ${split} record=${ordinal+1} arms=3 references=2\n`);
  }
  await put(dest,`${split}-outputs.json`,{rows,outputs,receipts}); return {rows,outputs,receipts};
}
export function assembleStable(ctx, lock, cal, heldout, runtime) {
  const rows = [...cal.rows,...heldout.rows], {groups,worstGroups} = groupsFor(rows);
  const severe = rows.flatMap(r=>r.wrongPerson.map((v,i)=>({...keyFor(r,r.recordOrdinal,r.referenceRole,r.arm),eventOrdinal:i,spanSeconds:v.spanSeconds,severity:v.severity,basis:v.basis})));
  const summary = groups.find(g=>g.arm==='B2'&&g.referenceRole==='primary'&&g.split==='heldout'&&g.scene==='all'&&g.sourceGroup==='all');
  return { schema:'real-cascade-stable@1',phase:'wesep-baseline',experimentStatus:'complete',arms:ARMS,productionGo:false,
    pilotDecision:summary.budget.decision,inferentialStatus:'insufficient_evidence',routeLockSha256:digest(lock),activityReportSha256:ctx.activityReportSha256,
    conventions:CONVENTIONS,model:ctx.source.model,speakerModels:{vad:{id:ctx.registry.vad.id,sha256:ctx.registry.vad.sha256,license:{spdx:ctx.registry.vad.license.spdx,sha256:ctx.registry.vad.license.sha256,source:ctx.registry.vad.license.source}},
      sv:{id:ctx.registry.sv.id,sha256:ctx.registry.sv.sha256,license:{spdx:ctx.registry.sv.license.spdx,sha256:ctx.registry.sv.license.sha256,
        source:ctx.registry.sv.license.source,evidenceKind:ctx.registry.sv.license.evidenceKind,reason:ctx.registry.sv.license.reason,
        declarationSha256:ctx.registry.sv.license.declaration.sha256,conversionRevision:ctx.registry.sv.license.conversionRevision}},
      runtime:{name:'sherpa-onnx',version:ctx.inferences.heldout.inference.runtimeVersion,provider:'cpu',threads:1,codeLicense:'Apache-2.0'}}, latency:{segmentationContextSeconds:10,activityWindowSeconds:ctx.activityLock.payload.policy.windowSeconds,tseBlockSeconds:2,fullPipelineDelaySeconds:null,claim:'offline-availability-only-not-streaming-latency'},
    runtime,overlapDetector:SEGMENTATION,activityPolicy:ctx.activityLock.payload.policy,
    support:{sourceCount:ctx.source.audit.support.sourceCount,sourceSeconds:ctx.source.audit.support.sourceSeconds,knownSourceComponents:ctx.source.audit.support.knownSourceComponents,
      calibrationRecords:cal.outputs.length/6,heldoutRecords:heldout.outputs.length/6,untouchedBlindtest:false},
    predictionProvenance:'cached real Silero/CAM++ from admitted T2 activity experiment; new independent Pyannote logits; no oracle routing',
    outputs:[...cal.outputs,...heldout.outputs],groups,worstGroups,severeWrongPersonCases:severe,
    limitations:[...ctx.source.audit.limitations,'exposed-fixed-pilot-not-new-blind-evaluation','cached-upstream-speaker-predictions-not-new-SV-access',
      'no-calibration-interferer-or-overlap-support-fixed-default-overlap-not-tuned','10s-offline-segmentation-context-not-streaming',
      'nonoverlap-chunk-seams-unobserved-edges-unknown-rejected','target-gated-overlap-may-miss-target-in-mixtures',
      'severe-events-energy-ownership-proxies-not-human-listening-confirmation','detector-unknown-separate-from-coarse-label-unknown-metric',
      'canonical-raw-scored-listening-gain-never-scored','natural-source-metrics-null-without-independent-stems',
      'no-population-CI-small-nonindependent-source-components','candidate-phase2-not-run-nongating'],ci:null };
}
export async function runExperiment(options) {
  const ctx = await admit(options), {o,source} = ctx;
  const dest = await privateOutPath(o.privateOut,true);
  if ((await readdir(dest)).length) fail('output-exists');
  const implementation = await codeBindings(), startedNs = String(BigInt(Date.now())*1000000n);
  await put(dest,'invocation.json',{schema:'real-cascade-invocation@1',options:o,implementation,startedNs,activityReportSha256:ctx.activityReportSha256,
    detectorProgramSha256:sha256(INFERENCE_PROGRAM),candidatePhase2:'not_run'});
  const calPrediction = inferOverlap({python:ctx.registry.python,model:ctx.model,split:'calibration',records:inferenceInputs(source,'calibration')});
  await put(dest,'calibration-overlap.json',calPrediction);
  let extractor; try { extractor=await WeSepExtractor.load({modelDir:o.modelDir,threads:1}); } catch { fail('tse-startup'); }
  const info=extractor.info(), runtime={name:info.runtime.name,version:info.runtime.version,threads:info.threads};
  const cal=await executeSplit(ctx,'calibration',calPrediction,extractor,dest);
  const lock={schema:'real-cascade-lock@1',conventions:CONVENTIONS,activityLockSha256:digest(ctx.activityLock),activityReportSha256:ctx.activityReportSha256,
    corpusBindings:source.audit.bindings,implementation,calibrationPredictionSha256:sha256(await readFile(resolve(dest,'calibration-overlap.json'))),
    calibrationOutputsSha256:sha256(await readFile(resolve(dest,'calibration-outputs.json'))),model:source.model,lockedNs:String(BigInt(Date.now())*1000000n),
    referencePolicy:CONVENTIONS.references,selection:CONVENTIONS.selection};
  await put(dest,'route-lock.json',lock);
  await put(dest,'heldout-reservation.json',{lockSha256:digest(lock),finalHeldoutEvaluations:1,reservedNs:String(BigInt(Date.now())*1000000n)});
  const prediction=inferOverlap({python:ctx.registry.python,model:ctx.model,split:'heldout',records:inferenceInputs(source,'heldout')});
  await put(dest,'heldout-overlap.json',prediction);
  const heldout=await executeSplit(ctx,'heldout',prediction,extractor,dest);
  same(implementation,await codeBindings(),'implementation-drift');
  const final=await admit(options); same(final.source.audit,source.audit,'input-drift');
  await put(dest,'execution-receipt.json',{runtime,finishedNs:String(BigInt(Date.now())*1000000n),finalHeldoutEvaluations:1,overlapInvocations:2,
    heldoutDetectorCalls:prediction.execution.calls,calibrationDetectorCalls:calPrediction.execution.calls,
    fullPipelineDelaySeconds:null,delayReason:'offline inference; receptive-field coordinates only; not measured streaming latency'});
  const index=['# Private listening index','Canonical float WAVs are scored; listen-* PCM16 copies have explicit peak gain and are never scored.',
    ...[...cal.receipts,...heldout.receipts].map(r=>`${r.file}\t${r.listenFile}\tgain=${r.listenGain}\tframes=${r.frames}\t${r.split}/${r.scene}/${r.arm}/${r.referenceRole}`)].join('\n')+'\n';
  await writeFile(resolve(dest,'listening-index.md'),index,{mode:0o600,flag:'wx'});
  const stable=assembleStable(ctx,lock,cal,heldout,runtime);
  const report={schema:'real-cascade-evaluation@1',phase:'wesep-baseline',experimentStatus:'complete',phase2:{status:'not_run',gating:false},
    stable,stableSha256:digest(stable),cacheHashes:await cacheHashes(dest),execution:{mode:'inference'}};
  assertPublicReport(report); await put(dest,'cached-report.json',report); return report;
}
export async function validateCache(privateOut, report) {
  const dest=await privateOutPath(privateOut,false);
  same(await cacheHashes(dest),report.cacheHashes,'cache-hash');
  const invocation=await json(resolve(dest,'invocation.json')),lock=await json(resolve(dest,'route-lock.json'));
  const current = await codeBindings();
  await validateReadDerivation({ root: ROOT, dest, producer: invocation.implementation, current });
  same(lock.implementation,invocation.implementation,'route-lock');
  same(lock.conventions,CONVENTIONS,'route-lock');
  if(digest(lock)!==report.stable.routeLockSha256||invocation.detectorProgramSha256!==sha256(INFERENCE_PROGRAM))fail('route-lock');
  return {dest,invocation,lock};
}
export async function rebuild(options) {
  if(options.phase!=='wesep-baseline')fail('phase-not-run');
  const report=await json(resolve(options.privateOut||defaultPrivateOut(),'cached-report.json')); assertPublicReport(report);
  const {dest,invocation,lock}=await validateCache(options.privateOut||defaultPrivateOut(),report);
  for(const key of ['manifestPath','specPath','activityReport'])if(options[key]&&resolve(options[key])!==resolve(invocation.options[key]))fail('rebuild-input-drift');
  const ctx=await admit(invocation.options); same(ctx.activityReportSha256,report.stable.activityReportSha256,'activity-drift');
  // Reassemble already-scored rows only, never rescore heldout or invoke a model.
  // cached-report is intentionally outside cacheHashes, so its self-digest alone
  // cannot authorize republishing a modified aggregate.
  const cal=await json(resolve(dest,'calibration-outputs.json')),heldout=await json(resolve(dest,'heldout-outputs.json'));
  const execution=await json(resolve(dest,'execution-receipt.json'));
  const stable=assembleStable(ctx,lock,cal,heldout,execution.runtime);
  same(stable,report.stable,'rebuild-report-drift');
  return {...report,stable,stableSha256:digest(stable),execution:{mode:'cache-rebuild'}};
}
const OUTPUT_KEYS='referenceRole recordOrdinal arm split scene family inputSha256 canonicalWavSha256 frames routeSha256 modelCalls contextSamples validModelSamples routedSamples passThroughSamples mutedSamples unknownRejectedSamples maxBufferedSamples sampleRate nativeSampleRate delaySamples generationSamples'.split(' ');
export function assertPublicReport(r) {
  const exact=(v,keys)=>{if(!v||Array.isArray(v)||typeof v!=='object'||Object.keys(v).sort().join('|')!==[...keys].sort().join('|'))fail('public-payload');};
  exact(r,['schema','phase','experimentStatus','phase2','stable','stableSha256','cacheHashes','execution']);
  if(r.schema!=='real-cascade-evaluation@1'||r.phase!=='wesep-baseline'||r.experimentStatus!=='complete')fail('public-payload');
  same(r.phase2,{status:'not_run',gating:false},'public-payload');
  exact(r.execution,['mode']);if(!['inference','cache-rebuild'].includes(r.execution.mode))fail('public-payload');
  const s=r.stable;
  exact(s,['schema','phase','experimentStatus','arms','productionGo','pilotDecision','inferentialStatus','routeLockSha256','activityReportSha256','conventions','model','speakerModels','latency','runtime','overlapDetector','activityPolicy','support','predictionProvenance','outputs','groups','worstGroups','severeWrongPersonCases','limitations','ci']);
  same(s.arms,ARMS,'public-payload');same(s.conventions,CONVENTIONS,'public-payload');same(s.overlapDetector,SEGMENTATION,'public-payload');
  if(s.productionGo!==false||s.ci!==null||s.phase!=='wesep-baseline'||s.experimentStatus!=='complete'||!['no_go','pilot_go','not_evaluable'].includes(s.pilotDecision))fail('public-payload');
  exact(s.model,['onnxSha256','metadataSha256','sumsSha256','licenseSha256','noticesSha256','riskAcceptanceSha256','licenseStatus','sourceRevision','family','outputNormalization']);
  exact(s.speakerModels,['vad','sv','runtime']);
  exact(s.speakerModels.vad,['id','sha256','license']);exact(s.speakerModels.vad.license,['spdx','sha256','source']);
  exact(s.speakerModels.sv,['id','sha256','license']);exact(s.speakerModels.sv.license,['spdx','sha256','source','evidenceKind','reason','declarationSha256','conversionRevision']);
  exact(s.speakerModels.runtime,['name','version','provider','threads','codeLicense']);
  exact(s.latency,['segmentationContextSeconds','activityWindowSeconds','tseBlockSeconds','fullPipelineDelaySeconds','claim']);
  exact(s.runtime,['name','version','threads']);exact(s.activityPolicy,['windowSeconds','threshold','hysteresis','hangoverSeconds']);
  exact(s.support,['sourceCount','sourceSeconds','knownSourceComponents','calibrationRecords','heldoutRecords','untouchedBlindtest']);
  const summaryKeys=[...Object.keys(summarizeRows([])),'detectorUnknownSeconds','detectorUnknownRate','applicableRetentionMean','applicableLeakageMean'];
  for(const out of s.outputs){
    exact(out,[...OUTPUT_KEYS,'source']);
    const sourceKeys=['siSdriDb','retention','leakage','reason'];
    if(Object.hasOwn(out.source,'noOp'))sourceKeys.push('noOp','qualityRejected','policy');
    exact(out.source,sourceKeys);
    for(const key of ['siSdriDb','retention','leakage'])if(out.source[key]!==null&&typeof out.source[key]!=='number')fail('public-payload');
    if(typeof out.source.reason!=='string'||(Object.hasOwn(out.source,'noOp')&&(typeof out.source.noOp!=='boolean'||typeof out.source.qualityRejected!=='boolean'||typeof out.source.policy!=='string')))fail('public-payload');
    for(const key of OUTPUT_KEYS)if(typeof out[key]!==(['referenceRole','arm','split','scene','family','inputSha256','canonicalWavSha256','routeSha256'].includes(key)?'string':'number'))fail('public-payload');
  }
  for(const g of s.groups){exact(g,['referenceRole','arm','split','scene','family','sourceGroup','summary','budget','availability']);exact(g.summary,summaryKeys);
    exact(g.budget,['items','severeWrongPersonEvents','decision']);for(const b of g.budget.items)exact(b,['metric','operator','limit','unit','value','verdict']);}
  for(const w of s.worstGroups)exact(w,['referenceRole','arm','metric','sourceGroup','value']);
  for(const e of s.severeWrongPersonCases)exact(e,['referenceRole','recordOrdinal','arm','split','scene','family','eventOrdinal','spanSeconds','severity','basis']);
  const scalarTree=(v)=>{if(v===null)return;if(Array.isArray(v)){for(const x of v)scalarTree(x);return;}if(typeof v==='object'){for(const x of Object.values(v))scalarTree(x);return;}
    if(!['string','number','boolean'].includes(typeof v)||(typeof v==='number'&&!Number.isFinite(v))||(typeof v==='string'&&(/(?:\/home\/|\/data\/|PRIVATE_SENTINEL)/.test(v))))fail('public-payload');};
  scalarTree(r);
  // Every public leaf has a declared primitive type: arbitrary recursive objects
  // in metadata, limitations or a reason string must never carry private data.
  const strings=v=>{for(const x of Object.values(v))if(typeof x!=='string')fail('public-payload');};
  strings(s.model);strings(s.speakerModels.vad.license);strings(s.speakerModels.sv.license);
  for(const role of ['vad','sv'])if(typeof s.speakerModels[role].id!=='string'||typeof s.speakerModels[role].sha256!=='string')fail('public-payload');
  if(typeof s.speakerModels.runtime.name!=='string'||typeof s.speakerModels.runtime.version!=='string'||typeof s.speakerModels.runtime.provider!=='string'||typeof s.speakerModels.runtime.codeLicense!=='string'||typeof s.speakerModels.runtime.threads!=='number')fail('public-payload');
  for(const key of ['schema','phase','experimentStatus','pilotDecision','inferentialStatus','routeLockSha256','activityReportSha256','predictionProvenance'])if(typeof s[key]!=='string')fail('public-payload');
  if(!Array.isArray(s.limitations)||!s.limitations.every(v=>typeof v==='string')||typeof s.runtime.name!=='string'||(s.runtime.version!==null&&typeof s.runtime.version!=='string')||typeof s.runtime.threads!=='number')fail('public-payload');
  for(const v of Object.values(s.activityPolicy))if(typeof v!=='number')fail('public-payload');
  for(const [k,v]of Object.entries(s.support))if(typeof v!==(k==='untouchedBlindtest'?'boolean':'number'))fail('public-payload');
  for(const [k,v]of Object.entries(s.latency))if(typeof v!==(k==='claim'?'string':'number')&&!(k==='fullPipelineDelaySeconds'&&v===null))fail('public-payload');
  for(const g of s.groups){
    for(const key of ['referenceRole','arm','split','scene','family','sourceGroup','availability'])if(typeof g[key]!=='string')fail('public-payload');
    for(const [k,v]of Object.entries(g.summary))if(k==='ciReason'?typeof v!=='string':v!==null&&typeof v!=='number')fail('public-payload');
    if(typeof g.budget.decision!=='string'||typeof g.budget.severeWrongPersonEvents!=='number')fail('public-payload');
    for(const b of g.budget.items){for(const k of ['metric','operator','unit','verdict'])if(typeof b[k]!=='string')fail('public-payload');if(typeof b.limit!=='number'||(b.value!==null&&typeof b.value!=='number'))fail('public-payload');}
  }
  for(const w of s.worstGroups){for(const k of ['referenceRole','arm','metric'])if(typeof w[k]!=='string')fail('public-payload');if((w.sourceGroup!==null&&typeof w.sourceGroup!=='string')||(w.value!==null&&typeof w.value!=='number'))fail('public-payload');}
  for(const e of s.severeWrongPersonCases)for(const [k,v]of Object.entries(e))if(typeof v!==(['recordOrdinal','eventOrdinal','spanSeconds'].includes(k)?'number':'string'))fail('public-payload');
  if(digest(s)!==r.stableSha256)fail('public-digest');
  for(const [name,hash]of Object.entries(r.cacheHashes))if(!/^[a-zA-Z0-9.-]+\.(json|wav|md)$/.test(name)||!/^\w{64}$/.test(hash))fail('public-payload');
}
async function publicDestination(out) {
  const p=resolve(out);if(p!==resolve(ROOT,PUBLIC))fail('public-location');
  await mkdir(dirname(p),{recursive:true});if(await realpath(dirname(p))!==dirname(p))fail('public-location');
  const st=await lstat(p).catch(()=>null);if(st){if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1)fail('public-alias');assertPublicReport(await json(p));}return p;
}
export async function main(args=process.argv.slice(2)) {
  try {
    const {values:v}=parseArgs({args,strict:true,options:{phase:{type:'string'},manifest:{type:'string'},'pilot-contract':{type:'string'},'activity-report':{type:'string'},'private-out':{type:'string'},out:{type:'string'},rebuild:{type:'boolean'},'candidate-report':{type:'string'},'decision-stage':{type:'string'},'output-reverify':{type:'boolean'},'metric-corrections':{type:'boolean'}}});
    if (v['metric-corrections']) {
      if (v.phase || v.manifest || v['pilot-contract'] || v['activity-report'] || v.rebuild || v['candidate-report'] || v['decision-stage'] || v['output-reverify']) fail('metric-arguments');
      const { writeMetricCorrections } = await import('./metric-corrections.mjs');
      const report = await writeMetricCorrections({ privateOut: v['private-out'] || defaultPrivateOut(), ...(v.out ? { out: v.out } : {}) });
      process.stdout.write(JSON.stringify({ schema: report.schema, records: report.records.length, ...report.execution,
        approvedReportUnchanged: report.bindings.approvedReportSha256Before === report.bindings.approvedReportSha256After }) + '\n');
      return 0;
    }
    if(v.phase!=='wesep-baseline'||v['candidate-report'])fail('phase-not-run');
    if (v['decision-stage'] === 'v2') {
      if (!v['output-reverify'] || !v.manifest || !v['pilot-contract'] || !v['private-out'] || !v.out) fail('arguments');
      const { runV2 } = await import('./cascade-v2.mjs');
      const report = await runV2({ phase:v.phase, manifestPath:resolve(v.manifest), specPath:resolve(v['pilot-contract']), privateOut:resolve(v['private-out']), out:resolve(v.out), rebuild:Boolean(v.rebuild) });
      process.stdout.write(JSON.stringify({ decision:report.stable.comparison.decision, stableSha256:report.stableSha256, mode:v.rebuild?'cache-rebuild':'inference' })+'\n');
      return 0;
    }
    if (v['output-reverify']) fail('decision-mode');
    if(!v.manifest||!v['pilot-contract']||!v['activity-report']||!v['private-out']||!v.out)fail('arguments');
    if (Object.hasOwn(v, 'decision-stage')) {
      if (v['decision-stage'] !== 'contract' || v.rebuild) fail('decision-mode');
      const { runContract } = await import('./decision-stage.mjs');
      const report = await runContract({ phase: v.phase, manifestPath: v.manifest, specPath: v['pilot-contract'],
        activityReport: v['activity-report'], privateOut: v['private-out'], out: v.out });
      process.stdout.write(JSON.stringify({ mode: report.mode, records: report.records, reportSha256: report.reportSha256 }) + '\n');
      return 0;
    }
    const out=await publicDestination(v.out), options={phase:v.phase,manifestPath:v.manifest,specPath:v['pilot-contract'],activityReport:v['activity-report'],privateOut:v['private-out']};
    const report=await(v.rebuild?rebuild(options):runExperiment(options)),tmp=out+`.${randomUUID()}.tmp`;
    try{await writeFile(tmp,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});await rename(tmp,out);}finally{await unlink(tmp).catch(()=>{});}
    process.stdout.write(JSON.stringify({experimentStatus:report.experimentStatus,pilotDecision:report.stable.pilotDecision,stableSha256:report.stableSha256,mode:report.execution.mode})+'\n');return 0;
  }catch(e){process.stderr.write(`CAUSE=${e.causeCode||'cascade-input'}\n`);return 1;}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().then(code => { process.exitCode = code; });
