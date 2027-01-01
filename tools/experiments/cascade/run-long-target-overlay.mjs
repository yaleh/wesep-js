#!/usr/bin/env node
// Offline only. All writes are inside this module's worktree; assets are read-only.
import { readFile,writeFile,readdir,lstat,mkdir,realpath } from 'node:fs/promises';
import { resolve,dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ROOT,PUBLIC,PRIVATE,FILES,PRESERVED,ARMS,POLICY,fail,same,json,hashes,sha256,digest,constructOverlay,chooseTargets,targetSupport,getRoutes,overlayMetrics,groupsFor,assertReport } from './long-target-overlay.mjs';
import { decodeInput,checkPublishedSeal,sealedBindings,validateProbeInference } from './long-target-probe.mjs';
import { readWav,wavBytes,routeAudio,inferOverlap,digest as canonicalDigest } from './real-detectors.mjs';
import { inferProbeStage,publishExclusive } from './run-long-target-probe.mjs';
import { embedOutput } from './cascade-v2.mjs';
import { scoreCluster } from './score-clusters.mjs';
const put=(p,v)=>writeFile(p,JSON.stringify(v,null,2)+'\n',{flag:'wx',mode:0o600});
export function pcm16(x) {
  const b=Buffer.alloc(44+x.length*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(x.length*2,40);
  for(let i=0;i<x.length;i++) {const q=Math.round(x[i]*32768);if(q< -32768||q>32767)fail('clipping');b.writeInt16LE(q,44+2*i);} return b;
}
async function filesAt(base,recursive=false) {
  const out=[];
  for(const name of (await readdir(base)).sort()) {const path=resolve(base,name),s=await lstat(path);if(s.isSymbolicLink())fail('asset-symlink');if(s.isDirectory()&&recursive)out.push(...await filesAt(path,true));else if(s.isFile()&&name.endsWith('.wav'))out.push(path);}
  return out;
}
export async function inventory(zh,en) {
  const allZh=await filesAt(zh), z=[], seen=new Set();
  // Semantic render variants are not new clips even when their bytes differ. Only canonical original renders enter selection; then content-SHA dedup globally.
  for(const path of allZh.filter(p=>p.endsWith('.original.wav'))) {
    const raw=await readFile(path),s=sha256(raw);if(seen.has(s))continue;seen.add(s);
    const x=decodeInput(raw),speaker=path.split('/').at(-1).split('_')[0];
    if(!/^\d{3}$/.test(speaker))fail('speaker-id');z.push({path,sha256:s,frames:x.length,interfererSpeakerId:speaker,language:'zh'});
  }
  const english=[], es=new Set();
  // Sentence-level material only. Top-level long parent WAVs must not be counted again.
  for(const path of await filesAt(en,true)) {
    if(!/_sent\d+\.wav$/.test(path))continue;
    const raw=await readFile(path),s=sha256(raw);if(es.has(s))continue;es.add(s);
    const x=decodeInput(raw);english.push({path,sha256:s,frames:x.length,interfererSpeakerId:'unknown-en-'+s.slice(0,12),language:'en'});
  }
  const speakers=[...new Set(z.map(r=>r.interfererSpeakerId))].sort().map(id=>{
    const rows=z.filter(r=>r.interfererSpeakerId===id);return {interfererSpeakerId:id,uniqueClips:rows.length,uniqueSeconds:rows.reduce((n,r)=>n+r.frames/16000,0),maxClipSeconds:Math.max(...rows.map(r=>r.frames/16000))};
  });
  const zhSelected=speakers.map(s=>z.find(r=>r.interfererSpeakerId===s.interfererSpeakerId&&r.frames>=48000)).filter(Boolean).slice(0,4);
  const enSelected=english.filter(r=>r.frames>=48000).slice(0,4);
  if(zhSelected.length<4||enSelected.length<4)fail('interferer-support');
  return {private:{zh:z,en:english,zhSelected,enSelected},public:{zh:{renderFiles:allZh.length,canonicalRule:'*.original.wav only, then full-file SHA dedup; other renders excluded by source clip identity',speakers,uniqueClips:z.length,uniqueSeconds:z.reduce((n,r)=>n+r.frames/16000,0)},en:{sentenceClips:english.length,uniqueSeconds:english.reduce((n,r)=>n+r.frames/16000,0),speakerLabelsAvailable:false,bias:'语言差异导致偏乐观',selection:'sorted sentence-level paths, SHA dedup, first four clips >=3s; no inference-based filtering'}}};
}
export async function construct(options) {
  if(await realpath(dirname(PRIVATE))!==dirname(PRIVATE))fail('private-root');
  await mkdir(PRIVATE,{mode:0o700});
  const selectionRaw=await readFile(options.selection),selection=JSON.parse(selectionRaw),sourceRaw=await readFile(resolve(ROOT,PRESERVED[3])),source=JSON.parse(sourceRaw);
  await checkPublishedSeal(resolve(ROOT,PRESERVED[3]));
  if(sha256(selectionRaw)!==source.bindings.selectionSha256)fail('source-selection-sha');
  same(selection.records.map(({id,sha256,seconds,longestTargetRunSeconds})=>({id,sha256,seconds,longestTargetRunSeconds})),source.selection.records,'source-selection');
  const inv=await inventory(options.zh,options.en), decisions=chooseTargets(source),records=[];
  for(const chosen of decisions.filter(r=>r.eligible)) {
    const selected=selection.records.find(r=>r.id===chosen.id),raw=await readFile(selected.path);if(sha256(raw)!==chosen.sha256)fail('target-sha');
    const target=decodeInput(raw),runs=targetSupport(target).runs.sort((a,b)=>(b[1]-b[0])-(a[1]-a[0])||a[0]-b[0]),[a,b]=runs[0];
    const start=a+Math.floor((b-a-48000)/2);if(start-a<48000||b-start-48000<48000)fail('context');
    const targetFile=`${chosen.id}-target.wav`;await writeFile(resolve(PRIVATE,targetFile),raw,{flag:'wx',mode:0o600});
    for(const language of ['zh','en']) for(const [i,snrDb] of POLICY.snrs.entries()) {
      const asset=inv.private[language+'Selected'][i],r=await readFile(asset.path);if(sha256(r)!==asset.sha256)fail('interferer-sha');
      const c=constructOverlay({target,interferer:decodeInput(r),start,snrDb}),mixedRaw=pcm16(c.mixture),mixed=decodeInput(mixedRaw),n=new Float32Array(target.length);
      let tt=0,nn=0;for(let j=0;j<target.length;j++) {if(j<start||j>=start+48000){if(mixed[j]!==target[j])fail('outside-placement');}else{n[j]=mixed[j]-target[j];tt+=target[j]**2;nn+=n[j]**2;}}
      const actualSnrDb=10*Math.log10(tt/nn);if(Math.abs(actualSnrDb-snrDb)>.1)fail('quantized-snr');
      const id=`${chosen.id}-${language}-snr-${snrDb}`,file=`${id}-input.wav`,stemFile=`${id}-interferer.wav`;
      await writeFile(resolve(PRIVATE,file),mixedRaw,{flag:'wx',mode:0o600});await writeFile(resolve(PRIVATE,stemFile),wavBytes(n),{flag:'wx',mode:0o600});
      records.push({id,targetId:chosen.id,language,snrDb,frames:target.length,file,targetFile,stemFile,sha256:sha256(mixedRaw),stemSha256:sha256(wavBytes(n)),
        targetSha256:chosen.sha256,interfererSha256:asset.sha256,interfererSpeakerId:asset.interfererSpeakerId,sourceClipSeconds:asset.frames/16000,usedSeconds:3,splicePoints:[],
        truth:c.truth,leftContextSeconds:(start-a)/16000,rightContextSeconds:(b-start-48000)/16000,actualSnrDb,outsidePlacementMismatches:0});
    }
  }
  const invocation={options,selectionSha256:sha256(selectionRaw),sourceReportSha256:sha256(sourceRaw),sourceReport:{selection:source.selection},decisions,inventory:inv.public,records,preserved:await hashes(PRESERVED),sealedImplementation:await sealedBindings()};
  await put(resolve(PRIVATE,'construction.json'),invocation);
  return {ok:true,records:records.length,targets:decisions.filter(r=>r.eligible).length,excluded:decisions.filter(r=>!r.eligible).length,inventory:inv.public};
}
export async function loadContext() {
  const {admit,defaultPrivateOut}=await import('./run-real-cascade.mjs');
  const invocation=await json(resolve(defaultPrivateOut(),'invocation.json'));
  const ctx=await admit({...invocation.options,activityReport:resolve(ROOT,invocation.options.activityReport)});
  const dir=resolve(dirname(defaultPrivateOut()),'decision-scoring-v1');
  const [configRaw,evaluationRaw]=await Promise.all(['config.json','evaluation.json'].map(p=>readFile(resolve(dir,p))));
  const report=await json(resolve(ROOT,'evidence/cascade/decision-scoring.json'));
  if(sha256(configRaw)!==report.bindings.configSha256||canonicalDigest(JSON.parse(evaluationRaw))!==report.bindings.evaluationSha256)fail('scoring-bindings');
  const config=JSON.parse(configRaw),evaluation=JSON.parse(evaluationRaw);
  same(evaluation.references,[ctx.inferences.heldout.references.primary],'reference');
  return {ctx,scoring:{policy:config.policy,references:evaluation.references,cohort:evaluation.cohort},scoringBindings:report.bindings};
}
export async function execute({resume=false}={}) {
  if(resume) {
    // Resume this actual run only after its final execution checkpoint exists.
    // rebuild replays all 72 arm outputs and verifies call counts before success.
    await json(resolve(PRIVATE,'execution.json'));
    return {...await rebuild(),mode:'resumed-completed-real-run',newInferenceCalls:0};
  }
  const existing=await lstat(resolve(ROOT,PUBLIC)).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
  if(existing)fail('published-output-exists-use-rebuild');
  const inv=await json(resolve(PRIVATE,'construction.json'));
  // Exclusive run reservation; an interrupted run is rebuilt, not silently re-inferred.
  await put(resolve(PRIVATE,'inference-reservation.json'),{startedAt:new Date().toISOString(),implementation:await hashes(FILES)});
  const {ctx,scoring,scoringBindings}=await loadContext(),policy=ctx.activityLock.payload.policy;
  const frozen={content:{manifest:inv.records.map(r=>({id:r.id,sha256:r.sha256,durationSamples:r.frames,asset:resolve(PRIVATE,r.file),split:'long-target'}))},locations:{assetRoot:'/'}};
  const before=performance.now();
  const stage=inferProbeStage({frozen,models:ctx.registry,widths:[policy.windowSeconds],references:ctx.inferences.heldout.references});
  const segmentation=inferOverlap({python:ctx.registry.python,model:ctx.model,split:'long-target',records:inv.records.map(r=>({id:r.id,sha256:r.sha256,frames:r.frames,path:resolve(PRIVATE,r.file)}))});
  const detectors={stage,segmentation,policy,scoring,scoringBindings,detectorWallSeconds:(performance.now()-before)/1000};
  await put(resolve(PRIVATE,'detectors.json'),detectors);
  const {WeSepExtractor}=await import('../../../src/extractor.ts');
  const extractor=await WeSepExtractor.load({modelDir:ctx.o.modelDir,threads:1}),info=extractor.info();
  if(info.threads!==1||info.modelSha256!==ctx.source.model.onnxSha256)fail('model-identity');
  const reference=ctx.source.references.find(r=>r.role==='primary').samples;
  let actualSeparationCalls=0,reverifyCalls=0;
  for(const [ordinal,r] of inv.records.entries()) {
    const input=decodeInput(await readFile(resolve(PRIVATE,r.file))),routes=getRoutes(r,stage,segmentation,policy,scoring),cache=new Map();
    for(const arm of ARMS) {
      const start=performance.now();let index=0;
      const starts=[];for(let at=0;at<input.length;at+=32000)if(routes[arm].codes.subarray(at,at+32000).includes(2))starts.push(at);
      const value=await routeAudio(input,routes[arm],async x=>{
        const at=starts[index++];let block=cache.get(at);
        if(!block){actualSeparationCalls++;block=(await extractor.extract({mixture:x,reference})).audio;cache.set(at,block);}return block;
      });
      const blocks=[];
      for(const b of value.blocks) {
        let accepted=true,embedding=null,score=null;
        if(arm==='B2prime') {
          const valid=new Float32Array(32000);valid.set(b.samples.subarray(0,b.validSamples));
          reverifyCalls++;const e=embedOutput(ctx.registry.python,ctx.registry.sv,valid);embedding=e.embedding;
          score=embedding===null?{state:'unknown'}:scoreCluster({mean:embedding,seconds:b.validSamples/16000},scoring.references,scoring.cohort,scoring.policy);
          accepted=score.state==='target';if(!accepted)for(let j=b.start;j<b.start+b.validSamples;j++)if(routes[arm].codes[j]===2)value.audio[j]=0;
        }
        const file=`${r.id}-${arm}-block-${b.start}.wav`,raw=wavBytes(b.samples);await writeFile(resolve(PRIVATE,file),raw,{flag:'wx',mode:0o600});
        blocks.push({start:b.start,validSamples:b.validSamples,file,sha256:sha256(raw),accepted,embedding,score});
      }
      const file=`${r.id}-${arm}.wav`,raw=wavBytes(value.audio);await writeFile(resolve(PRIVATE,file),raw,{flag:'wx',mode:0o600});
      await put(resolve(PRIVATE,`${r.id}-${arm}-receipt.json`),{file,sha256:sha256(raw),blocks,wallSeconds:(performance.now()-start)/1000,routeSha256:sha256(routes[arm].codes),routedSamples:value.routedSamples,validModelSamples:value.validModelSamples,contextSamples:value.contextSamples});
    }
    process.stderr.write(`overlay record=${ordinal+1}/${inv.records.length} language=${r.language} snr=${r.snrDb}\n`);
  }
  await put(resolve(PRIVATE,'execution.json'),{provider:'cpu',threads:1,wallSeconds:(performance.now()-before)/1000,model:ctx.source.model,runtime:{name:info.runtime.name,version:info.runtime.version},actualSeparationCalls,reverifyCalls});
  return rebuild();
}
export async function rebuild() {
  const {deriveRaw}=await import('./check-long-target-overlay-probe.mjs');
  const report=await deriveRaw(PRIVATE);
  const out=resolve(ROOT,PUBLIC),bytes=Buffer.from(JSON.stringify(report,null,2)+'\n');
  const existing=await lstat(out).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
  if(existing) {
    if(!existing.isFile()||existing.isSymbolicLink())fail('public-location');
    same(await readFile(out),bytes,'existing-report-differs');
  }else await publishExclusive(out,bytes);
  return {ok:true,records:report.records.length,groups:report.groups,contentSha256:report.contentSha256};
}
export async function main(args=process.argv.slice(2)) {
  try {
    const {values:v}=parseArgs({args,strict:true,options:{inventory:{type:'boolean'},construct:{type:'boolean'},run:{type:'boolean'},resume:{type:'boolean'},rebuild:{type:'boolean'},selection:{type:'string'},zh:{type:'string'},en:{type:'string'}}});
    let result;
    if(v.resume&&!v.run)fail('resume-requires-run');
    if(v.resume&&(v.inventory||v.construct||v.rebuild))fail('resume-mode-conflict');
    if(v.inventory)result=(await inventory(resolve(v.zh),resolve(v.en))).public;
    else if(v.construct)result=await construct({selection:resolve(v.selection),zh:resolve(v.zh),en:resolve(v.en)});
    else if(v.run)result=await execute({resume:v.resume??false});
    else if(v.rebuild)result=await rebuild();
    else fail('arguments');
    process.stdout.write(JSON.stringify(result,null,2)+'\n');return 0;
  }catch(e){process.stderr.write(`${e.stack}\n`);return 1;}
}
// main may dynamically import the checker, which imports these exported helpers.
// Do not hold module evaluation open with a top-level await across that cycle.
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().then(code=>{process.exitCode=code;});
