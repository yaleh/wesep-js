#!/usr/bin/env node
// Full raw replay while receipts exist. Published-seal mode is explicitly not raw replay.
import { readFile,lstat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ROOT,PUBLIC,PRIVATE,FILES,DEPENDENCIES,PRESERVED,ARMS,POLICY,fail,same,json,hashes,sha256,digest,constructOverlay,chooseTargets,targetSupport,getRoutes,overlayMetrics,groupsFor,assertReport } from './long-target-overlay.mjs';
import { decodeInput,sealedBindings,validateProbeInference } from './long-target-probe.mjs';
import { readWav,wavBytes,routeAudio } from './real-detectors.mjs';
import { scoreCluster } from './score-clusters.mjs';
import { pcm16,inventory,loadContext } from './run-long-target-overlay.mjs';
async function checked(path,hash) {const raw=await readFile(path);if(sha256(raw)!==hash)fail('media-hash');return raw;}
export async function deriveRaw(privateOut=PRIVATE) {
  if(resolve(privateOut)!==PRIVATE)fail('private-location');
  const inv=await json(resolve(privateOut,'construction.json')),d=await json(resolve(privateOut,'detectors.json')),execution=await json(resolve(privateOut,'execution.json'));
  const sourceRaw=await readFile(resolve(ROOT,PRESERVED[3])),source=JSON.parse(sourceRaw);
  if(sha256(sourceRaw)!==inv.sourceReportSha256||source.bindings.selectionSha256!==inv.selectionSha256)fail('source-report');
  same(inv.sourceReport,{selection:source.selection},'source-report');same(inv.decisions,chooseTargets(source),'selection');
  same(await hashes(PRESERVED),inv.preserved,'preserved');same(await sealedBindings(),inv.sealedImplementation,'sealed-implementation');
  const reservation=await json(resolve(privateOut,'inference-reservation.json'));
  // Reader-only corrections may rederive the completed run, never repeat inference.
  // Bind the exact original producer snapshots as well as the current reader.
  const readerImplementation=await hashes(FILES);
  same(Object.keys(reservation.implementation),FILES,'producer-keys');
  for(const [index,path] of FILES.entries()) {
    if(readerImplementation[path]!==reservation.implementation[path])await checked(resolve(privateOut,`producer-${index}.txt`),reservation.implementation[path]);
  }
  const material=await inventory(inv.options.zh,inv.options.en);same(material.public,inv.inventory,'inventory');
  const {ctx,scoring,scoringBindings}=await loadContext();same(d.scoring,scoring,'scoring');same(d.scoringBindings,scoringBindings,'scoring-binding');
  same(d.policy,ctx.activityLock.payload.policy,'activity-policy');same(d.stage.references,ctx.inferences.heldout.references,'references');
  if(d.segmentation.execution.provider!=='CPUExecutionProvider'||d.segmentation.execution.threads!==1)fail('detector-runtime');
  const frozen={content:{manifest:inv.records.map(r=>({id:r.id,sha256:r.sha256,durationSamples:r.frames,split:'long-target'}))}};
  validateProbeInference(d.stage,frozen,[d.policy.windowSeconds]);
  if(inv.records.length!==24||d.segmentation.records.length!==24)fail('record-coverage');
  const rows=[],receipts={},actualStarts=new Set();let reverifyCalls=0;
  for(const r of inv.records) {
    const target=decodeInput(await checked(resolve(privateOut,r.targetFile),r.targetSha256)),input=decodeInput(await checked(resolve(privateOut,r.file),r.sha256)),n=readWav(await checked(resolve(privateOut,r.stemFile),r.stemSha256));
    const selected=source.selection.records.find(s=>s.id===r.targetId);if(!selected||selected.sha256!==r.targetSha256||selected.longestTargetRunSeconds<9)fail('target-selection');
    const [a,b]=targetSupport(target).runs.sort((a,b)=>(b[1]-b[0])-(a[1]-a[0])||a[0]-b[0])[0],start=a+Math.floor((b-a-48000)/2);
    if(r.leftContextSeconds!==(start-a)/16000||r.rightContextSeconds!==(b-start-48000)/16000)fail('context');
    const asset=material.private[r.language+'Selected'][POLICY.snrs.indexOf(r.snrDb)];
    if(!asset||r.interfererSha256!==asset.sha256||r.interfererSpeakerId!==asset.interfererSpeakerId)fail('interferer-selection');
    const c=constructOverlay({target,interferer:decodeInput(await checked(asset.path,asset.sha256)),start,snrDb:r.snrDb});
    same(pcm16(c.mixture),await readFile(resolve(privateOut,r.file)),'construction-replay');same(r.truth,c.truth,'truth');
    let tt=0,nn=0;
    for(let i=0;i<input.length;i++) {const active=i>=start&&i<start+48000;const expected=active?input[i]-target[i]:0;if(n[i]!==expected)fail('stem-replay');if(!active&&input[i]!==target[i])fail('outside-placement');if(active){tt+=target[i]**2;nn+=n[i]**2;}}
    if(r.actualSnrDb!==10*Math.log10(tt/nn))fail('snr');
    const pred=d.segmentation.records.find(x=>x.id===r.id);if(pred?.inputSha256!==r.sha256||pred.frames!==r.frames)fail('prediction-binding');
    const routes=getRoutes(r,d.stage,d.segmentation,d.policy,scoring);
    for(const arm of ARMS) {
      const receiptRaw=await readFile(resolve(privateOut,`${r.id}-${arm}-receipt.json`)),receipt=JSON.parse(receiptRaw);let index=0;
      const replay=await routeAudio(input,routes[arm],async () => {
        const block=receipt.blocks[index++];if(!block||!/^[-a-zA-Z0-9]+\.wav$/.test(block.file))fail('block');
        actualStarts.add(`${r.id}:${block.start}`);return readWav(await checked(resolve(privateOut,block.file),block.sha256));
      });
      if(index!==receipt.blocks.length||receipt.routeSha256!==sha256(routes[arm].codes)||receipt.routedSamples!==replay.routedSamples||receipt.validModelSamples!==replay.validModelSamples||receipt.contextSamples!==replay.contextSamples)fail('route-replay');
      for(const [i,block] of receipt.blocks.entries()) {
        const actual=replay.blocks[i];if(block.start!==actual.start||block.validSamples!==actual.validSamples)fail('block-placement');
        if(arm==='B2prime') {
          reverifyCalls++;const score=block.embedding===null?{state:'unknown'}:scoreCluster({mean:block.embedding,seconds:block.validSamples/16000},scoring.references,scoring.cohort,scoring.policy);
          same(block.score,score,'veto-score');if(block.accepted!==(score.state==='target'))fail('veto');
          if(!block.accepted)for(let j=block.start;j<block.start+block.validSamples;j++)if(routes[arm].codes[j]===2)replay.audio[j]=0;
        }else if(block.accepted!==true||block.embedding!==null||block.score!==null)fail('baseline-veto');
      }
      if(receipt.file!==`${r.id}-${arm}.wav`)fail('output-path');
      const outputRaw=await checked(resolve(privateOut,receipt.file),receipt.sha256);same(outputRaw,wavBytes(replay.audio),'output-replay');
      const {file,targetFile,stemFile,sha256:inputSha256,stemSha256,...metadata}=r;
      rows.push({...metadata,arm,inputSha256,outputSha256:receipt.sha256,modelCalls:replay.modelCalls,wallSeconds:receipt.wallSeconds,
        metrics:overlayMetrics(target,n,input,readWav(outputRaw),r.truth,replay.routedSamples,replay.validModelSamples,replay.contextSamples)});
      receipts[`${r.id}:${arm}`]=sha256(receiptRaw);
    }
  }
  if(execution.actualSeparationCalls!==actualStarts.size||execution.reverifyCalls!==reverifyCalls||execution.threads!==1||execution.provider!=='cpu')fail('execution');
  const groups=groupsFor(rows),b2=rows.filter(r=>r.language==='zh'&&r.arm==='B2');
  const usedSpeakers=[...new Set(rows.filter(r=>r.language==='zh').map(r=>r.interfererSpeakerId))].sort().map(id=>({
    ...material.public.zh.speakers.find(s=>s.interfererSpeakerId===id),
    constructedRecords:inv.records.filter(r=>r.language==='zh'&&r.interfererSpeakerId===id).length,
    armEvaluations:rows.filter(r=>r.language==='zh'&&r.interfererSpeakerId===id).length,
    uniqueUsedSeconds:3,usedSegmentSeconds:3,splicePoints:[] }));
  const body={schema:'long-target-overlay@1',naturalOverlapVerified:false,productionGo:false,policy:POLICY,
    sourceReport:inv.sourceReport,selection:{sourceReportSha256:inv.sourceReportSha256,selectionSha256:inv.selectionSha256,decisions:inv.decisions},
    inventory:{...inv.inventory,usedChineseSpeakers:usedSpeakers,actualChineseSpeakerCount:usedSpeakers.length},execution:{...execution,detectorWallSeconds:d.detectorWallSeconds},
    bindings:{implementation:readerImplementation,producerImplementation:reservation.implementation,additiveDependencies:await hashes(DEPENDENCIES),sealedImplementation:inv.sealedImplementation,preservedBefore:inv.preserved,preservedAfter:await hashes(PRESERVED),
      constructionSha256:sha256(await readFile(resolve(privateOut,'construction.json'))),detectorsSha256:sha256(await readFile(resolve(privateOut,'detectors.json'))),receipts},
    records:rows,groups,decision:b2.every(r=>r.metrics.physicalDeliveryRate>=.95&&r.metrics.siSdriDb!==null&&r.metrics.siSdriDb>0)?'recovery-support-in-this-probe':'not-restored-in-this-probe',
    limitations:['synthetic placement, not natural overlap','whole-file target ownership self-reported; gaps<=0.5s bridge energy runs, not certified continuous speech',
      '3 reused targets, 4 SNR repeats per target/language; no population inference or CI','English speaker identities unknown; 语言差异导致偏乐观',
      'zh original renders only; variants not independent source clips; 3s fixed excerpt per chosen speaker reused across three targets and four-SNR confounding disclosed',
      'physical delivery preserves historical mixture-input-zero exclusion; clean-target-zero support is separate; neither establishes identity or intelligibility',
      'three seconds is excerpt placement, not certified uninterrupted joint speech; per-record scaled RMS activity and joint energy proxy are separate from labels',
      'RMS delivery is amplitude-dependent historical proxy; same frozen enrollment and model limitations as the old experiment',
      'wrong-person/severe are two-stem dominance proxies over GT overlap, not human-confirmed identity; exclusive-nontarget support absent => null',
      'no causal proof that failure is independent of duration; short and long recordings are not a paired length intervention',
      'B2prime tau=2 diagnostic only; duty outside [0.10,0.20] remains infeasible, no new selected threshold',
      'raw replay verifies cached predictions/blocks, not independent model reinference; sealed-hash mode after cache deletion only attests retained bytes']};
  const report={...body,contentSha256:digest(body)};assertReport(report);return report;
}
export async function checkReport(reportPath,privateOut) {
  const raw=await readFile(reportPath),report=JSON.parse(raw);assertReport(report);
  same(await hashes(FILES),report.bindings.implementation,'implementation');
  same(await hashes(DEPENDENCIES),report.bindings.additiveDependencies,'additive-dependencies');
  same(await hashes(PRESERVED),report.bindings.preservedAfter,'preserved');
  same(report.bindings.preservedBefore,report.bindings.preservedAfter,'preserved');same(await sealedBindings(),report.bindings.sealedImplementation,'sealed-implementation');
  const st=await lstat(privateOut??PRIVATE).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
  if(st||privateOut) {
    const actual=await deriveRaw(privateOut??PRIVATE);same(report,actual,'raw-rederivation');
    return {ok:true,records:report.records.length,newInferenceCalls:0,mode:'raw-route-and-score-replay',rawReplay:true};
  }
  // Do not misrepresent an absent private cache as raw verification. A present corrupt cache never falls back.
  const doc=await readFile(resolve(ROOT,'docs/experiments/long-target-overlay.md'),'utf8');
  const seals=[...doc.matchAll(/<!-- overlay-report-sha256:([a-f0-9]{64}) -->/g)];
  if(seals.length!==1||seals[0][1]!==sha256(raw))fail('published-seal');
  return {ok:true,records:report.records.length,newInferenceCalls:0,mode:'sealed-report-hashes',rawReplay:false};
}
export async function main(args=process.argv.slice(2)) {
  try {const {values:v}=parseArgs({args,strict:true,options:{report:{type:'string'},'private-out':{type:'string'}}});
    const result=await checkReport(resolve(v.report??resolve(ROOT,PUBLIC)),v['private-out']);process.stdout.write(JSON.stringify(result)+'\n');return 0;
  }catch(e){process.stderr.write(`${e.message}\n`);return 1;}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))process.exitCode=await main();
