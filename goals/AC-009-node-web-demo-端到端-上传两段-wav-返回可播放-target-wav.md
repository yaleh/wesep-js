---
id: AC-009
title: Node Web demo 端到端：上传两段 WAV 返回可播放 target WAV
status: achieved
kind: criterion
goal: GOAL-005
criterion: "node -e 'const
  fs=require(\"node:fs\"),cp=require(\"node:child_process\");const
  r=cp.spawnSync(\"npm\",[\"test\",\"--\",\"--test-name-pattern\",\"demo-web\"]\
  ,{encoding:\"utf8\",timeout:600000});if(r.error)throw new
  Error(\"CAUSE=demo-suite-not-runnable —
  \"+r.error.message);if(r.status!==0)throw new Error(\"CAUSE=demo-suite-red —
  npm test --test-name-pattern demo-web status=\"+r.status);const
  rd=p=>{try{return JSON.parse(fs.readFileSync(p,\"utf8\"))}catch(e){throw new
  Error(\"CAUSE=demo-evidence-unreadable — \"+p+\" 不可读或非法 JSON:
  \"+e.message)}};const
  e=rd(\"evidence/demo/web-run.json\"),m=rd(\"evidence/model/metadata.json\");i\
  f(e.exitCode!==0)throw new Error(\"CAUSE=demo-run-failed —
  exitCode=\"+e.exitCode);if(e.status!==200)throw new Error(\"CAUSE=demo-status
  — HTTP
  status=\"+e.status);if(!String(e.contentType||\"\").includes(\"audio/wav\"))t\
  hrow new Error(\"CAUSE=demo-content-type —
  contentType=\"+e.contentType);if(!(Number.isInteger(e.outputFrames)&&e.output\
  Frames>0))throw new Error(\"CAUSE=demo-output-empty —
  outputFrames=\"+e.outputFrames);if(e.boundHost!==\"127.0.0.1\")throw new
  Error(\"CAUSE=demo-bound-host —
  boundHost=\"+e.boundHost);if(e.modelSha256!==m.onnxSha256)throw new
  Error(\"CAUSE=demo-model-mismatch — 运行模型哈希与 metadata 不同\");console.log(\"demo
  ok: frames=\"+e.outputFrames+\" host=\"+e.boundHost)'"
expect: demo-web 测试通过；evidence/demo/web-run.json 记录 HTTP
  200、audio/wav、outputFrames>0、boundHost=127.0.0.1、modelSha256 与 metadata
  一致、exitCode=0。
origin: 2026-12-22 人裁定：项目自带 TSE web demo，先 Node 本地服务；docs/PLAN.md §3 目标 7、§8
  Phase E、§11。
activatedAt: 2026-12-22T03:36:32.588Z
statusLog:
  - at: 2026-12-22T03:36:32.588Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-22T04:06:13.506Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-22T03:36:32.588Z
---
