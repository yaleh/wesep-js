// Additive synthetic diagnostic: truth is placement, never a detector prediction.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { targetSupport, deliveryMetrics } from './long-target-probe.mjs';
import { activityGates, makeRoutes, decodeOverlap } from './real-detectors.mjs';
import { scoreCluster } from './score-clusters.mjs';
import { clusterWindows } from '../continuous/activity-policy.mjs';
import { windowedSourceMetrics } from '../continuous/windowed-source-metrics.mjs';
export { targetSupport, sha256 };
export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/long-target-overlay-probe.json';
export const PRIVATE = resolve(ROOT, '.quay/long-target-overlay-run-v1');
export const FILES = ['tools/experiments/cascade/long-target-overlay.mjs', 'tools/experiments/cascade/run-long-target-overlay.mjs', 'tools/experiments/cascade/check-long-target-overlay-probe.mjs'];
// Additive pins: these helpers are deliberately outside the historical sealed maps.
export const DEPENDENCIES = ['tools/experiments/continuous/windowed-source-metrics.mjs', 'tools/experiments/cascade/long-target-probe.mjs', 'tools/experiments/cascade/run-long-target-probe.mjs'];
export const PRESERVED = ['evidence/cascade/real-cascade-evaluation.json', 'evidence/cascade/cascade-v2-evaluation.json', 'evidence/cascade/recall-physical-delivery.json', 'evidence/cascade/long-target-probe.json'];
export const ARMS = ['B0', 'B2', 'B2prime'];
export const POLICY = Object.freeze({ sampleRate: 16000, contextSeconds: 3, overlaySeconds: 3, minimumRunSeconds: 9,
  eligibility: 'eligible ⇔ 最长连续目标段 ≥ 3 s + 2×3 s = 9 s', snrs: [-5, 0, 5, 10], tau: 2,
  placement: 'centered three seconds inside earliest longest energy run; >=3s context each side; no splicing',
  truth: 'exact-placement@1; whole-file target ownership assumed; bridged silence not certified active speech',
  snr: 'target/interferer RMS over exact placement, no clipping or gain outside placement; float32 mixture',
  prime: '54d2106 B2prime: VAD active AND (AS-norm margin<2 OR predicted overlap OR unknown); frozen CAM++ target-winner veto',
  duty: 'validModelSamples/listeningSamples; routedSampleFraction and paddedContextDuty separate; before veto',
  physical: 'GT overlap intersect mixture-input!=0; delivered iff output!=0; clean-target!=0 support separately named',
  wrongPerson: 'overlap whole-window two-stem LS dominance proxy; interferer projected energy > target => wrong, >=10x => severe; not human identity truth',
  decision: 'descriptive only; report recovery support when all zh B2 overlap physical delivery>=0.95 and finite SI-SDRi>0; otherwise not-restored; not causal length invariance',
  naturalOverlapVerified: false, productionGo: false, threads: 1, provider: 'cpu' });
export const fail = x => { throw new Error(`CAUSE=overlay-${x}`); };
export const same = (a,b,x) => { if (!isDeepStrictEqual(a,b)) fail(x); };
export const json = async p => JSON.parse(await readFile(p, 'utf8'));
export const hashes = async paths => Object.fromEntries(await Promise.all(paths.map(async p => [p, sha256(await readFile(resolve(ROOT,p)))])));
const audio = x => { if (!(x instanceof Float32Array) || !x.length || !x.every(Number.isFinite)) fail('audio'); };
const energy = x => { let s=0; for (const v of x) s += v*v; return s; };
export function placementTruth(frames, start, options = {}) {
  if (Object.keys(options).length || !Number.isSafeInteger(frames) || !Number.isSafeInteger(start) || start < 48000 || start+96000 > frames) fail('label-source');
  return { source: 'exact-placement@1', frames, target: [[0, frames]], nonTarget: [[start, start+48000]], overlap: [[start, start+48000]] };
}
export function constructOverlay({ target, interferer, start, snrDb }) {
  audio(target); audio(interferer);
  if (interferer.length < 48000) fail('short-interferer');
  if (!POLICY.snrs.includes(snrDb)) fail('snr');
  const truth = placementTruth(target.length,start), source=interferer.subarray(0,48000), t=target.subarray(start,start+48000);
  if (!energy(t) || !energy(source)) fail('silent-stem');
  const gain=Math.sqrt(energy(t)/energy(source)/10**(snrDb/10));
  const interfererStem=new Float32Array(target.length), mixture=target.slice();
  for(let i=0;i<48000;i++) { interfererStem[start+i]=source[i]*gain; mixture[start+i]=target[start+i]+interfererStem[start+i]; }
  const actualSnrDb=10*Math.log10(energy(t)/energy(interfererStem.subarray(start,start+48000)));
  if(Math.abs(actualSnrDb-snrDb)>.1) fail('snr-realization');
  return { mixture, interfererStem, truth, gain, actualSnrDb };
}
export function chooseTargets(report) {
  return report.selection.records.map(r => ({ ...r, eligible: r.longestTargetRunSeconds >= 9,
    reason: r.longestTargetRunSeconds >= 9 ? 'longest-run>=9s; verify actual placement contexts' : 'longest-run<9s; cannot fit 3s overlay plus 3s context each side' }));
}
export function primeRoutes(row, references, cohort, policy, states, baseCodes = null) {
  // Exactly the historical diagnostic's base B2 identity gate plus normalized margin.
  if (!row?.windows || !(states instanceof Uint8Array)) fail('prediction-only');
  const clustering=clusterWindows(row.windows,references);
  if (!(baseCodes instanceof Uint8Array) || baseCodes.length!==states.length) fail('base-prediction');
  const base=baseCodes;
  const scored=clustering.clusters.map((c,index) => scoreCluster({mean:c.mean,seconds:row.windows.reduce((n,w,i) => n+(clustering.assignments[i]===index ? w.end-w.start : 0),0)},references,cohort,policy));
  const codes=new Uint8Array(states.length); let w=0;
  for(let i=0;i<codes.length;i++) {
    while(w+1<row.windows.length && i>=Math.round(row.windows[w].end*16000)) w++;
    const window=row.windows[w], index=clustering.assignments[w], margin=index===null ? null : scored[index].margin;
    const vad=window.vad, unknown=base[i]===3 || states[i]===3;
    codes[i]=!vad ? 0 : unknown || states[i]===2 || (margin!==null && margin<2) ? 2 : base[i]===1 ? 1 : 0;
  }
  return { codes, maxBufferedSamples:0,unknownRejectedSamples:0 };
}
export function getRoutes(record, stage, segmentation, policy, scoring) {
  const row=stage.records.find(r=>r.id===record.id), overlap=decodeOverlap(segmentation.records.find(r=>r.id===record.id));
  const gates=activityGates(row,stage.references,policy,record.frames/16000,'primary');
  const b0=makeRoutes({frames:record.frames,arm:'B0',gates,overlap}), b2=makeRoutes({frames:record.frames,arm:'B2',gates,overlap});
  return { B0:b0,B2:b2,B2prime:primeRoutes(row,scoring.references,scoring.cohort,scoring.policy,overlap.states,b2.codes) };
}
export function overlayMetrics(target, interferer, mixture, output, truth, routedSamples, validModelSamples, contextSamples = validModelSamples) {
  for(const x of [target,interferer,mixture,output]) { audio(x); if(x.length!==target.length) fail('timeline'); }
  same(truth,placementTruth(target.length,truth.overlap[0][0]),'label-source');
  const [a,b]=truth.overlap[0], t=target.subarray(a,b), n=interferer.subarray(a,b), y=output.subarray(a,b);
  const source=windowedSourceMetrics({output,mixture,target,targetIntervals:[[a/16000,b/16000]],nonTargetIntervals:[[a/16000,b/16000]]});
  const delivery=deliveryMetrics(target,output,routedSamples,contextSamples);
  let support=0,kept=0,cleanSupport=0,cleanKept=0,tt=0,nn=0,tn=0,yt=0,yn=0;
  for(let i=0;i<t.length;i++) {
    if(mixture[a+i]!==0) {support++;if(y[i]!==0)kept++;}
    if(t[i]!==0) {cleanSupport++;if(y[i]!==0)cleanKept++;}
    tt+=t[i]**2;nn+=n[i]**2;tn+=t[i]*n[i];yt+=y[i]*t[i];yn+=y[i]*n[i];
  }
  const targetActivity=targetSupport(t),interfererActivity=targetSupport(n),otherStarts=new Set(interfererActivity.spans.map(([start])=>start));
  const jointEnergyProxySeconds=targetActivity.spans.reduce((sum,[start,end])=>sum+(otherStarts.has(start)?end-start:0),0)/16000;
  const determinant=tt*nn-tn*tn, alpha=determinant>0 ? (yt*nn-yn*tn)/determinant : null, beta=determinant>0 ? (yn*tt-yt*tn)/determinant : null;
  const targetProjectionEnergy=alpha===null ? null : alpha**2*tt, interfererProjectionEnergy=beta===null ? null : beta**2*nn;
  const wrongPerson=targetProjectionEnergy===null ? null : interfererProjectionEnergy>targetProjectionEnergy && interfererProjectionEnergy>0;
  const severeWrongPerson=wrongPerson===null ? null : wrongPerson && interfererProjectionEnergy>=10*targetProjectionEnergy;
  return { siSdriDb:source.siSdriDb,siSdrExclusion:source.exclusionReason,overlapInputSiSdrDb:source.overlapInputSiSdrDb,overlapOutputSiSdrDb:source.overlapOutputSiSdrDb,
    overlapSeconds:3,physicalSupportSamples:support,physicalDeliveredSamples:kept,physicalDeliveryRate:support?kept/support:null,physicalDroppedSeconds:(support-kept)/16000,
    cleanTargetPhysicalSupportSamples:cleanSupport,cleanTargetPhysicalDeliveredSamples:cleanKept,cleanTargetPhysicalDeliveryRate:cleanSupport?cleanKept/cleanSupport:null,cleanTargetPhysicalDroppedSeconds:(cleanSupport-cleanKept)/16000,
    targetEnergyActiveOverlapSeconds:targetActivity.targetSeconds,interfererEnergyActiveSeconds:interfererActivity.targetSeconds,jointEnergyProxySeconds,
    deliveryRate:delivery.deliveryRate,targetSeconds:delivery.targetSeconds,droppedSeconds:delivery.droppedSeconds,
    targetProjectionEnergy,interfererProjectionEnergy,wrongPerson,severeWrongPerson,
    exclusiveWrongPerson:null,exclusiveWrongPersonReason:'no-exclusive-nontarget-support-in-overlay',
    routedSamples,validModelSamples,contextSamples,duty:validModelSamples/target.length,routedSampleFraction:routedSamples/target.length,paddedContextDuty:contextSamples/target.length };
}
export function groupsFor(rows) {
  return ['zh','en'].flatMap(language=>ARMS.map(arm=>{
    const x=rows.filter(r=>r.language===language&&r.arm===arm), sum=k=>x.reduce((n,r)=>n+r.metrics[k],0), finite=x.map(r=>r.metrics.siSdriDb).filter(Number.isFinite);
    return { language,arm,n:x.length,independentTargets:new Set(x.map(r=>r.targetId)).size,
      meanSiSdriDb:finite.length?finite.reduce((a,b)=>a+b,0)/finite.length:null,siSdriDefined:finite.length,
      physicalDeliveryRate:sum('physicalSupportSamples')?sum('physicalDeliveredSamples')/sum('physicalSupportSamples'):null,
      physicalDroppedSeconds:sum('physicalDroppedSeconds'),meanDeliveryRate:x.length?sum('deliveryRate')/x.length:null,
      wrongPerson:x.filter(r=>r.metrics.wrongPerson).length,severeWrongPerson:x.filter(r=>r.metrics.severeWrongPerson).length,
      duty:x.length?sum('validModelSamples')/x.reduce((n,r)=>n+r.frames,0):null };
  }));
}
export const digest = r => sha256(JSON.stringify(r));
export function assertReport(r) {
  if(r?.schema!=='long-target-overlay@1'||r.naturalOverlapVerified!==false||r.productionGo!==false) fail('scope');
  same(r.policy,POLICY,'policy');
  if(!Array.isArray(r.records)||r.records.length!==72) fail('coverage');
  same(r.selection.decisions,chooseTargets(r.sourceReport),'selection');
  const selected=r.selection.decisions.filter(x=>x.eligible); if(selected.length!==3) fail('selection');
  const keys=new Set();
  for(const row of r.records) {
    if(!['zh','en'].includes(row.language)||!ARMS.includes(row.arm)||!POLICY.snrs.includes(row.snrDb)||!selected.some(s=>s.id===row.targetId))fail('coverage');
    const key=[row.targetId,row.language,row.snrDb,row.arm].join(':'); if(keys.has(key))fail('coverage'); keys.add(key);
    if(row.truth.source!=='exact-placement@1'||!row.interfererSpeakerId||Math.abs(row.actualSnrDb-row.snrDb)>.1)fail('construction');
    same(row.truth,placementTruth(row.frames,row.truth.overlap[0][0]),'truth');
    if(row.leftContextSeconds<3||row.rightContextSeconds<3)fail('context');
  }
  const used=new Set(r.records.filter(x=>x.language==='zh').map(x=>x.interfererSpeakerId)); if(used.size<4)fail('speaker-diversity');
  same(r.groups,groupsFor(r.records),'groups');
  const {contentSha256,...content}=r; if(contentSha256!==digest(content))fail('content-sha');
  const raw=JSON.stringify(r); if(/\/home\/|\/data\/|"embedding"|"logits"|"samples"\s*:/.test(raw))fail('privacy');
}
