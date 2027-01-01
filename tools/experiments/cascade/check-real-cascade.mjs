#!/usr/bin/env node
// Read-only semantic verifier: rederive routes, sample output and scores, never run a model.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { decodeOverlap, activityGates, makeRoutes, routeAudio, readWav, wavBytes, digest, fail, CONVENTIONS, SEGMENTATION } from './real-detectors.mjs';
import { ROOT, PUBLIC, ARMS, defaultPrivateOut, json, same, validateCache, admit, inferenceInputs, inputRecord, keyFor, codeIntervals, scoreOutput, assembleStable, assertPublicReport } from './run-real-cascade.mjs';

export function validatePrediction(prediction, inputs, split) {
  if (!prediction || prediction.schema !== 'real-overlap-predictions@1' || prediction.split !== split || !Array.isArray(prediction.records)) fail('real-overlap');
  same(prediction.records.map(r=>r.id),inputs.map(r=>r.id),'detector-coverage');
  const exec=prediction.execution;
  if(!exec||exec.runtime!=='onnxruntime'||exec.provider!=='CPUExecutionProvider'||exec.threads!==1||!/^\d+\.\d+/.test(exec.version)||
      exec.modelMetadata?.model_type!=='pyannote-segmentation-3.0'||exec.modelMetadata.receptive_field_shift!=='270'||exec.modelMetadata.receptive_field_size!=='991'||
      exec.modelMetadata.num_classes!=='7'||exec.modelMetadata.license!=='https://huggingface.co/pyannote/segmentation-3.0/blob/main/LICENSE'||
      !/^\d+$/.test(exec.startedNs)||!/^\d+$/.test(exec.finishedNs)||BigInt(exec.startedNs)>=BigInt(exec.finishedNs))fail('detector-execution');
  let calls=0;
  for(const [i,p]of prediction.records.entries()){
    decodeOverlap(p);if(p.inputSha256!==inputs[i].sha256||p.frames!==inputs[i].frames)fail('detector-timeline');calls+=p.chunks.length;
  }
  if(exec.calls!==calls||calls<1)fail('empty-detector');
}
async function checkSplit(ctx, dest, split, prediction) {
  const cached=await json(resolve(dest,`${split}-outputs.json`)), records=ctx.source.frozen.content.manifest.filter(r=>r.split===split), inference=ctx.inferences[split];
  if(cached.receipts.length!==records.length*6||cached.outputs.length!==records.length*6||cached.rows.length!==records.length*6)fail('required-arms');
  const rows=[],outputs=[];
  for(const [ordinal,record]of records.entries()){
    const audio=await inputRecord(ctx.source,record), p=prediction.records.find(p=>p.id===record.id), overlap=decodeOverlap(p);
    for(const role of ['primary','sensitivity']){
      const gates=activityGates(inference.records.find(p=>p.id===record.id),inference.references,ctx.activityLock.payload.policy,audio.length/16000,role);
      for(const arm of ARMS){
        const key=keyFor(record,ordinal,role,arm), index=outputs.length, r=cached.receipts[index];
        for(const k of Object.keys(key))if(r[k]!==key[k])fail('required-arms');
        const routes=makeRoutes({frames:audio.length,arm,gates,overlap});same(r.clustering,gates.clustering,'target-match');
        same(r.routes,{solo:codeIntervals(routes.codes,1),tse:codeIntervals(routes.codes,2),unknown:codeIntervals(routes.codes,3)},'route-timeline');
        const name=`${split}-${role}-${ordinal}-${arm}.wav`;
        if(r.file!==name||r.listenFile!==`listen-${name}`||!Array.isArray(r.blocks))fail('audio-name');
        let cursor=0;
        const value=await routeAudio(audio,routes,async()=>{
          const block=r.blocks[cursor++];if(!block||!/^[a-zA-Z0-9.-]+\.wav$/.test(block.file))fail('tse-context');
          const raw=await readFile(resolve(dest,block.file));if(sha256(raw)!==block.sha256)fail('tse-context-hash');return readWav(raw);
        });
        if(cursor!==r.blocks.length)fail('tse-context');
        same(value.blocks.map(({start,validSamples})=>({start,validSamples})),r.blocks.map(({start,validSamples})=>({start,validSamples})),'tse-context-timeline');
        const raw=await readFile(resolve(dest,name)),actual=readWav(raw);
        same(actual,value.audio,'timeline-pass-through');if(actual.length!==audio.length)fail('timeline');
        let peak=0;for(const v of actual)peak=Math.max(peak,Math.abs(v));const gain=peak?Math.min(100,.9/peak):1;
        if(r.listenGain!==gain)fail('listening-gain');same(await readFile(resolve(dest,r.listenFile)),wavBytes(actual,gain),'listening-audio');
        const out={...key,inputSha256:record.sha256,canonicalWavSha256:sha256(raw),frames:audio.length,routeSha256:sha256(routes.codes),modelCalls:value.modelCalls,
          contextSamples:value.contextSamples,validModelSamples:value.validModelSamples,routedSamples:value.routedSamples,
          passThroughSamples:routes.codes.filter(v=>v===1).length,mutedSamples:routes.codes.filter(v=>v===0).length,
          unknownRejectedSamples:routes.unknownRejectedSamples,maxBufferedSamples:routes.maxBufferedSamples,
          sampleRate:16000,nativeSampleRate:16000,delaySamples:0,generationSamples:value.blocks.length*32000};
        if(out.maxBufferedSamples>CONVENTIONS.unknownBufferSamples)fail('unknown-rejection');
        const score=scoreOutput({source:ctx.source,record,result:value,routes,arm,audio});out.source=score.source;
        same(cached.outputs[index],out,'output-receipt');
        const sourceGroups=[...new Set(record.parents.map(p=>digest(ctx.source.frozen.content.selection.find(s=>s.id===p).ancestor).slice(0,16)))].sort();
        rows.push({...key,...score,sourceGroups,snrDb:ctx.source.frozen.content.recipes.find(v=>v.id===record.id).snrDb ?? null});outputs.push(out);
      }
    }
  }
  same(cached.rows,rows,'scores-drift');return {rows,outputs};
}
export async function checkRealCascade({reportPath,privateOut=defaultPrivateOut()}) {
  const report=await json(reportPath);
  if (report?.schema === 'cascade-metric-corrections@1') {
    const { checkMetricCorrections } = await import('./metric-corrections.mjs');
    return checkMetricCorrections({ reportPath, privateOut });
  }
  assertPublicReport(report);
  if(report.stable.outputs.length<6||report.stable.support.heldoutRecords<1)fail('required-arms');
  const {dest,invocation,lock}=await validateCache(privateOut,report),ctx=await admit(invocation.options);
  same(ctx.source.audit.bindings,lock.corpusBindings,'corpus-lock');same(digest(ctx.activityLock),lock.activityLockSha256,'activity-lock');
  same(ctx.activityReportSha256,lock.activityReportSha256,'activity-lock');same(ctx.source.model,lock.model,'model-lock');
  if(lock.referencePolicy!==CONVENTIONS.references||lock.selection!==CONVENTIONS.selection||invocation.candidatePhase2!=='not_run')fail('selection-lock');
  const calibration=await json(resolve(dest,'calibration-overlap.json')),heldout=await json(resolve(dest,'heldout-overlap.json'));
  validatePrediction(calibration,inferenceInputs(ctx.source,'calibration'),'calibration');validatePrediction(heldout,inferenceInputs(ctx.source,'heldout'),'heldout');
  if(lock.calibrationPredictionSha256!==sha256(await readFile(resolve(dest,'calibration-overlap.json')))||
      lock.calibrationOutputsSha256!==sha256(await readFile(resolve(dest,'calibration-outputs.json'))))fail('calibration-lock');
  const reservation=await json(resolve(dest,'heldout-reservation.json')),execution=await json(resolve(dest,'execution-receipt.json'));
  if(reservation.lockSha256!==digest(lock)||reservation.finalHeldoutEvaluations!==1||execution.finalHeldoutEvaluations!==1||execution.overlapInvocations!==2||
      execution.heldoutDetectorCalls!==heldout.execution.calls||execution.calibrationDetectorCalls!==calibration.execution.calls||
      ![lock.lockedNs,reservation.reservedNs,invocation.startedNs,execution.finishedNs].every(n=>typeof n==='string'&&/^\d+$/.test(n))||
      !(BigInt(invocation.startedNs)<=BigInt(calibration.execution.startedNs)&&BigInt(calibration.execution.finishedNs)<=BigInt(lock.lockedNs)&&
        BigInt(lock.lockedNs)<=BigInt(reservation.reservedNs)&&BigInt(reservation.reservedNs)<=BigInt(heldout.execution.startedNs)&&BigInt(heldout.execution.finishedNs)<=BigInt(execution.finishedNs)))fail('evaluation-order');
  const cal=await checkSplit(ctx,dest,'calibration',calibration),final=await checkSplit(ctx,dest,'heldout',heldout);
  same(assembleStable(ctx,lock,cal,final,execution.runtime),report.stable,'report-drift');
  return {ok:true,phase:'wesep-baseline',experimentStatus:'complete',arms:ARMS,pilotDecision:report.stable.pilotDecision,
    stableSha256:report.stableSha256,finalHeldoutEvaluations:1,canonicalOutputs:report.stable.outputs.length,overlapSha256:SEGMENTATION.sha256};
}
const ALLOWED=['tools/experiments/cascade/run-real-cascade.mjs','tools/experiments/cascade/real-detectors.mjs','tools/experiments/cascade/check-real-cascade.mjs',
  'test/real-cascade.test.ts',PUBLIC,'docs/experiments/real-cascade-comparison.md','tasks/gap-real-diarization-tse-cascade.md'];
export async function checkScope(injected) {
  let entries=injected;
  if(!entries){
    const git=(...args)=>execFileSync('git',['-C',ROOT,...args],{encoding:'utf8',maxBuffer:16*1024*1024});
    if(git('branch','--show-current').trim()!=='task/gap-real-diarization-tse-cascade')return {ok:true,evaluated:false};
    const base=git('merge-base','develop','HEAD').trim();
    const paths=new Set([...git('diff','--name-only','-z',base).split('\0'),...git('ls-files','--others','--exclude-standard','-z').split('\0')].filter(Boolean));
    entries=await Promise.all([...paths].map(async path=>({path,bytes:await readFile(resolve(ROOT,path),'utf8').catch(()=> '')})));
  }
  const violations=[];
  for(const {path,bytes}of entries){
    if(!ALLOWED.includes(path))violations.push('scope');
    if(/\.(wav|f32|onnx|npz|mp3|m4a)$/i.test(path))violations.push('private-media');
    if(path===PUBLIC)try{assertPublicReport(JSON.parse(bytes));}catch{violations.push('public-payload');}
    if(bytes.includes(['PRIVATE','SENTINEL'].join('_'))&&!path.endsWith('real-detectors.mjs')&&!path.endsWith('run-real-cascade.mjs'))violations.push('private-payload');
  }return {ok:violations.length===0,evaluated:true,violations,checkedFiles:entries.length};
}
export async function main(args=process.argv.slice(2)) {
  try{const {values}=parseArgs({args,strict:true,options:{report:{type:'string'},'private-out':{type:'string'}}});if(!values.report)fail('arguments');
    process.stdout.write(JSON.stringify(await checkRealCascade({reportPath:resolve(values.report),privateOut:values['private-out']||defaultPrivateOut()}))+'\n');return 0;
  }catch(e){process.stderr.write(`CAUSE=${e.causeCode||'cascade-checker-input'}\n`);return 1;}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().then(code => { process.exitCode = code; });
