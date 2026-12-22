---
id: AC-004
title: info() 返回实测运行时身份（哈希/revision/opset/线程数）
status: achieved
kind: criterion
goal: GOAL-002
criterion: "node -e 'const fs=require(\"node:fs\");const rd=p=>{try{return
  JSON.parse(fs.readFileSync(p,\"utf8\"))}catch(e){throw new
  Error(\"CAUSE=info-artifact-unreadable — \"+p+\" 不可读或不是合法 JSON:
  \"+e.message)}};const
  i=rd(\"evidence/runtime/info.json\"),m=rd(\"evidence/model/metadata.json\");f\
  or(const k of
  [\"modelSha256\",\"modelRevision\",\"opset\",\"threads\",\"requestedThreads\",\
  \"runtimeVersion\"]){if(i[k]===undefined||i[k]===null||i[k]===\"\")throw new
  Error(\"CAUSE=info-field-missing — info.json 缺
  \"+k)}if(i.modelSha256!==m.onnxSha256)throw new
  Error(\"CAUSE=info-sha-mismatch — info() 的 modelSha256 与 metadata.onnxSha256
  不同\");if(i.modelRevision!==m.sourceRevision)throw new
  Error(\"CAUSE=info-revision-mismatch — info() 的 modelRevision 与
  metadata.sourceRevision
  不同\");if(!(Number.isInteger(i.opset)&&i.opset===m.opset))throw new
  Error(\"CAUSE=info-opset-mismatch — info() 的 opset 与 metadata.opset
  不同\");if(!(Number.isInteger(i.threads)&&i.threads>=1&&i.threads<=i.requestedT\
  hreads))throw new Error(\"CAUSE=info-threads-unmeasured — info().threads 必须是
  1..requestedThreads 的实测整数，实际 \"+i.threads);if(!(typeof
  i.runtimeVersion===\"string\"&&i.runtimeVersion.length>0))throw new
  Error(\"CAUSE=info-runtime-version-missing — info() 未返回
  runtimeVersion\");if(i.exitCode!==0)throw new Error(\"CAUSE=info-run-failed —
  产出 info.json 的运行 exitCode=\"+i.exitCode);console.log(\"info ok:
  sha=\"+i.modelSha256.slice(0,12)+\" revision=\"+i.modelRevision+\"
  opset=\"+i.opset+\" threads=\"+i.threads)'"
expect: info() 返回的 modelSha256/modelRevision/opset/threads/runtimeVersion 与模型包
  metadata 一致或为实测值，证明运行时身份可核对。
origin: docs/PLAN.md §5：info() 返回实际运行时身份；消费方契约要求模型包哈希是唯一身份、线程数读回实测值（ea5e477）。
activatedAt: 2026-12-22T02:02:46.061Z
statusLog:
  - at: 2026-12-22T02:02:46.061Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-22T03:06:54.901Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-22T02:02:46.060Z
---
