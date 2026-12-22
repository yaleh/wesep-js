---
id: AC-014
title: demo e2e：两段上传的响应体可解码回放，且同一进程 /api/info 身份与 metadata 一致
status: achieved
kind: criterion
goal: GOAL-005
criterion: "node --import tsx -e 'const
  fs=require(\"node:fs\"),crypto=require(\"node:crypto\");const
  {decodeWav}=require(\"./src/audio.ts\");const rd=(p)=>{try{return
  JSON.parse(fs.readFileSync(p,\"utf8\"))}catch(e){throw new
  Error(\"CAUSE=demo-playback-evidence-unreadable — \"+p+\" 不可读或非法 JSON:
  \"+e.message)}};const
  sha=(p)=>crypto.createHash(\"sha256\").update(fs.readFileSync(p)).digest(\"hex\
  \");const dec=(p,l)=>{try{return
  decodeWav(fs.readFileSync(p),{label:l})}catch(e){throw new
  Error(\"CAUSE=demo-playback-decode — \"+p+\" 不是可解码的 16 kHz mono WAV:
  \"+e.message)}};const
  e=rd(\"evidence/demo/web-run.json\"),m=rd(\"evidence/model/metadata.json\"),i\
  nfo=rd(\"evidence/demo/web-info.json\");if(e.exitCode!==0)throw new
  Error(\"CAUSE=demo-playback-run-failed —
  exitCode=\"+e.exitCode);if(e.status!==200)throw new
  Error(\"CAUSE=demo-playback-status — HTTP
  status=\"+e.status);if(!String(e.contentType||\"\").includes(\"audio/wav\"))t\
  hrow new Error(\"CAUSE=demo-playback-content-type —
  contentType=\"+e.contentType);const
  parts=Array.isArray(e.requestParts)?e.requestParts:[];if(!parts.includes(\"mi\
  xture\")||!parts.includes(\"reference\"))throw new
  Error(\"CAUSE=demo-playback-parts — 请求未同时上传 mixture+reference:
  \"+JSON.stringify(parts));if(!e.inputSha256||e.inputSha256.mixture!==sha(\"te\
  st/fixtures/audio/mixture-1s.wav\")||e.inputSha256.reference!==sha(\"test/fix\
  tures/audio/reference-3s.wav\"))throw new
  Error(\"CAUSE=demo-playback-input-mismatch — 证据未绑定本次上传的两段 fixture\");const
  responsePath=e.responsePath||\"evidence/demo/web-target.wav\";if(!fs.existsSy\
  nc(responsePath))throw new Error(\"CAUSE=demo-playback-body-missing — 未保存响应体:
  \"+responsePath);if(sha(responsePath)!==e.responseSha256)throw new
  Error(\"CAUSE=demo-playback-body-mismatch — responseSha256 与响应体不同\");const
  wav=dec(responsePath,\"demo-target\"),mix=dec(\"test/fixtures/audio/mixture-1\
  s.wav\",\"mixture\");if(wav.sampleRate!==16000||wav.channels!==1)throw new
  Error(\"CAUSE=demo-playback-format — sampleRate=\"+wav.sampleRate+\"
  channels=\"+wav.channels);if(!(wav.samples.length>0))throw new
  Error(\"CAUSE=demo-playback-empty — 解码样本为空\");if(m.outputLengthRule===\"target
  length equals mixture length\"&&wav.samples.length!==mix.samples.length)throw
  new Error(\"CAUSE=demo-playback-length — target 帧=\"+wav.samples.length+\" 与
  mixture 帧=\"+mix.samples.length+\" 不同\");let sum=0;for(let
  i=0;i<wav.samples.length;i+=1){const
  v=wav.samples[i];if(!Number.isFinite(v))throw new
  Error(\"CAUSE=demo-playback-nonfinite — 样本 \"+i+\"
  非有限\");sum+=v*v}if(!(sum>0))throw new Error(\"CAUSE=demo-playback-silent —
  解码后样本全零，无法作为目标音频回放\");if(info.status!==200)throw new
  Error(\"CAUSE=demo-info-status — GET /api/info
  status=\"+info.status);if(info.modelSha256!==m.onnxSha256)throw new
  Error(\"CAUSE=demo-info-model-mismatch —
  info.modelSha256=\"+info.modelSha256+\"
  metadata.onnxSha256=\"+m.onnxSha256);if(info.sourceRevision!==m.sourceRevisio\
  n||info.opset!==m.opset)throw new Error(\"CAUSE=demo-info-identity-mismatch —
  revision/opset 与 metadata 不同\");if(e.serverPid!==info.serverPid)throw new
  Error(\"CAUSE=demo-info-different-process — info 与 extract
  不是同一服务进程\");console.log(\"demo playback ok: frames=\"+wav.samples.length+\"
  bytes=\"+fs.statSync(responsePath).size+\"
  model=\"+info.modelSha256.slice(0,12))'"
expect: 同一次真实服务运行：multipart 上传 fixture mixture+reference 得到 200
  audio/wav；evidence/demo/web-target.wav 为响应原始字节且可被仓库 decodeWav 解码为 16k
  mono、非空、非静音、帧数=mixture；web-run.json 记录 requestParts/输入 SHA/responseSha；同一
  serverPid 的 GET /api/info 200 且身份与 metadata 一致。
origin: 2026-12-22 人裁定接受 gap-goal005-demo-e2e-playable-wav-ac 提案；demo 已实现
  /api/info 与 multipart，缺的是响应体/输入/进程身份证据。
activatedAt: 2026-12-22T05:20:00.736Z
statusLog:
  - at: 2026-12-22T05:20:00.736Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-22T06:01:36.641Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-22T05:20:00.736Z
---
