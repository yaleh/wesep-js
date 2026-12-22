---
id: AC-015
title: 静态浏览器 demo 产出可播放 WAV 且两次运行可复跑
status: achieved
kind: criterion
goal: GOAL-006
criterion: |-
  node --import tsx -e 'const fs=require("node:fs"),crypto=require("node:crypto"),path=require("node:path");
  const rd=p=>{try{return JSON.parse(fs.readFileSync(p,"utf8"))}catch(e){throw new Error("CAUSE=browser-audio-evidence-unreadable — "+p+" 不可读或非法 JSON: "+e.message)}};
  const run=rd("evidence/demo/browser-run.json");
  const meta=rd("evidence/model/metadata.json");
  const crit=rd("evidence/parity/parity-criteria.json");
  const decode=p=>{
    if(!p||!fs.existsSync(p)||!fs.statSync(p).size)throw new Error("CAUSE=browser-output-artifact-missing — 输出音频不存在或为空: "+String(p));
    const b=fs.readFileSync(p);
    if(b.length<44||b.toString("ascii",0,4)!=="RIFF"||b.toString("ascii",8,12)!=="WAVE")throw new Error("CAUSE=browser-output-not-wav — 不是 RIFF/WAVE: "+p);
    let fmt=null,data=null,off=12;
    while(off+8<=b.length){
      const id=b.toString("ascii",off,off+4),sz=b.readUInt32LE(off+4),body=off+8;
      if(id==="fmt "&&body+16<=b.length){fmt={audioFormat:b.readUInt16LE(body),channels:b.readUInt16LE(body+2),sampleRate:b.readUInt32LE(body+4),bitsPerSample:b.readUInt16LE(body+14)}}
      else if(id==="data"){data=b.subarray(body,Math.min(body+sz,b.length))}
      off=body+sz+(sz&1);
    }
    if(!fmt)throw new Error("CAUSE=browser-output-no-fmt — 缺 fmt chunk: "+p);
    if(!data||data.length===0)throw new Error("CAUSE=browser-output-empty — 缺 data chunk 或为空: "+p);
    if(fmt.sampleRate!==16000)throw new Error("CAUSE=browser-output-sample-rate — sampleRate="+fmt.sampleRate+" ("+p+")");
    if(fmt.channels!==1)throw new Error("CAUSE=browser-output-channels — channels="+fmt.channels+" ("+p+")");
    const bpf=fmt.channels*(fmt.bitsPerSample/8);
    if(!(bpf>0))throw new Error("CAUSE=browser-output-bits — bitsPerSample="+fmt.bitsPerSample);
    const frames=Math.floor(data.length/bpf);
    if(!(frames>0))throw new Error("CAUSE=browser-output-empty — 0 frames: "+p);
    let s;
    if(fmt.audioFormat===1&&fmt.bitsPerSample===16){s=new Float32Array(frames);for(let i=0;i<frames;i++)s[i]=data.readInt16LE(i*2)/32768}
    else if(fmt.audioFormat===3&&fmt.bitsPerSample===32){s=new Float32Array(frames);for(let i=0;i<frames;i++)s[i]=data.readFloatLE(i*4)}
    else throw new Error("CAUSE=browser-output-encoding — audioFormat="+fmt.audioFormat+" bits="+fmt.bitsPerSample+" ("+p+")");
    return {path:path.resolve(p),frames,samples:s,sha256:crypto.createHash("sha256").update(b).digest("hex")};
  };
  const primary=decode(run.outputWav),rerun=decode(run.rerunWav);
  if(primary.frames!==rerun.frames)throw new Error("CAUSE=browser-output-rerun-frames — 两次运行帧数不同: "+primary.frames+" vs "+rerun.frames);
  if(!(Number.isInteger(run.outputFrames)&&run.outputFrames===primary.frames))throw new Error("CAUSE=browser-output-frames-mismatch — run.outputFrames="+run.outputFrames+" wav frames="+primary.frames);
  let maxAbsDiff=0;for(let i=0;i<primary.frames;i++){const d=Math.abs(primary.samples[i]-rerun.samples[i]);if(d>maxAbsDiff)maxAbsDiff=d}
  if(!(maxAbsDiff<=crit.thresholds.maxAbsDiff))throw new Error("CAUSE=browser-output-not-reproducible — 两次运行 maxAbsDiff="+maxAbsDiff+" > "+crit.thresholds.maxAbsDiff);
  if(run.modelSha256!==meta.onnxSha256)throw new Error("CAUSE=browser-output-model-mismatch — modelSha256="+run.modelSha256+" 与 metadata.onnxSha256 不同");
  if(!String(run.runtime||"").includes("onnxruntime-web"))throw new Error("CAUSE=browser-output-runtime — runtime="+run.runtime);
  if(run.headless!==true)throw new Error("CAUSE=browser-not-headless — headless="+run.headless);
  if(run.exitCode!==0)throw new Error("CAUSE=browser-output-run-failed — exitCode="+run.exitCode);
  if(typeof run.command!=="string"||!run.command.trim())throw new Error("CAUSE=browser-output-command-missing — 未记录可复跑命令");
  if(!Array.isArray(run.runs)||run.runs.length<2)throw new Error("CAUSE=browser-output-not-reproduced — runs 需 >=2，实际 "+(Array.isArray(run.runs)?run.runs.length:run.runs));
  const seen=new Set();
  for(let i=0;i<run.runs.length;i++){
    const r=run.runs[i];
    if(!r||typeof r.runAt!=="string"||!r.runAt.trim())throw new Error("CAUSE=browser-output-run-meta — runs["+i+"].runAt 缺失");
    if(seen.has(r.runAt))throw new Error("CAUSE=browser-output-not-reproduced — runs 的 runAt 重复: "+r.runAt);
    seen.add(r.runAt);
    if(r.exitCode!==0)throw new Error("CAUSE=browser-output-rerun-failed — runs["+i+"].exitCode="+r.exitCode);
    const d=decode(r.outputWav);
    if(!(Number.isInteger(r.outputFrames)&&r.outputFrames===d.frames))throw new Error("CAUSE=browser-output-rerun-frames — runs["+i+"].outputFrames="+r.outputFrames+" wav frames="+d.frames);
    if(r.outputWavSha256!==d.sha256)throw new Error("CAUSE=browser-output-rerun-sha — runs["+i+"].outputWavSha256 与 WAV 不一致");
  }
  if(run.runs[0].outputWav!==run.outputWav||run.runs[1].outputWav!==run.rerunWav)throw new Error("CAUSE=browser-output-runs-mismatch — runs 未指向 outputWav/rerunWav");
  console.log("browser audio ok: frames="+primary.frames+" dur="+(primary.frames/16000).toFixed(2)+"s maxAbsDiff="+maxAbsDiff+" sha="+primary.sha256.slice(0,12)+" runs="+run.runs.length);'
expect: evidence/demo/browser-run.json 记录 outputWav/rerunWav、runtime 含
  onnxruntime-web、headless=true、modelSha256 与 metadata 一致、command
  非空、exitCode=0、runs>=2 且 runAt 不同；两份输出都是非空 16k mono 可解码 WAV，磁盘 SHA 与
  runs[].outputWavSha256 一致，两次逐样本 maxAbsDiff 不超过 criteria 阈值。
origin: 2026-12-22 人裁定接受 gap-goal006-playable-audio-repro-ac 提案；浏览器 demo
  已实现播放/下载，缺的是落盘 WAV 与第二次可复跑证据。
activatedAt: 2026-12-22T05:20:01.117Z
statusLog:
  - at: 2026-12-22T05:20:01.117Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-22T06:02:24.341Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-22T05:20:01.116Z
---
