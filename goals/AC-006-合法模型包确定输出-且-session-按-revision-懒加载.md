---
id: AC-006
title: 合法模型包确定输出，且 session 按 revision 懒加载
status: achieved
kind: criterion
goal: GOAL-002
criterion: "node -e 'const fs=require(\"node:fs\");const rd=p=>{try{return
  JSON.parse(fs.readFileSync(p,\"utf8\"))}catch(e){throw new
  Error(\"CAUSE=determinism-artifact-unreadable — \"+p+\" 不可读或不是合法 JSON:
  \"+e.message)}};const
  d=rd(\"evidence/runtime/determinism.json\"),m=rd(\"evidence/model/metadata.js\
  on\");if(!(Number.isInteger(d.runs)&&d.runs>=2))throw new
  Error(\"CAUSE=determinism-runs-missing — 需 runs>=2，实际
  \"+d.runs);if(!Array.isArray(d.outputSha256)||d.outputSha256.length!==d.runs)\
  throw new Error(\"CAUSE=determinism-outputs-missing — outputSha256 必须与 runs
  同长\");if(new Set(d.outputSha256).size!==1)throw new
  Error(\"CAUSE=determinism-violated — 同一输入多次输出哈希不同:
  \"+JSON.stringify(d.outputSha256));if(!(d.maxAbsDiff===0))throw new
  Error(\"CAUSE=determinism-diff —
  输出未逐元素完全相同，maxAbsDiff=\"+d.maxAbsDiff);if(!(d.sessionsCreated&&d.sessionsCrea\
  ted.sameRevision===1))throw new Error(\"CAUSE=session-not-cached — 同一 revision
  连续调用应只建 1 个 session，实际
  \"+(d.sessionsCreated&&d.sessionsCreated.sameRevision));if(!(d.sessionsCreate\
  d&&d.sessionsCreated.distinctRevision>=2))throw new
  Error(\"CAUSE=session-revision-not-rebuilt — 不同 revision 应各自新建 session，实际
  \"+(d.sessionsCreated&&d.sessionsCreated.distinctRevision));if(d.modelSha256!\
  ==m.onnxSha256)throw new Error(\"CAUSE=determinism-model-mismatch —
  determinism.json 的 modelSha256 与 metadata.onnxSha256
  不同\");if(d.exitCode!==0)throw new Error(\"CAUSE=determinism-run-failed — 产出
  determinism.json 的运行 exitCode=\"+d.exitCode);console.log(\"determinism ok:
  sha=\"+d.outputSha256[0].slice(0,12)+\"
  sessions(cache=1,rebuild=\"+d.sessionsCreated.distinctRevision+\")\")'"
expect: 同一合法模型包 + 同一输入连续两次 extract() 输出逐元素完全相同（maxAbsDiff=0、输出哈希相同）；同一 revision
  连续调用只创建 1 个 session，不同 revision 各自新建；determinism.json 的 modelSha256 与
  metadata.onnxSha256 一致。
origin: docs/PLAN.md §10「给定合法的模型包与两段音频，输出确定的目标音频」与 §4.2「InferenceSession 按 model
  revision 懒加载并缓存，不得每个音频段创建」；2026-12-22 充分性判官指出 AC-003/AC-004 未见证这两条，人类裁定接受
  AC-006（gap-goal002-deterministic-output-ac）。
activatedAt: 2026-12-22T02:23:07.320Z
statusLog:
  - at: 2026-12-22T02:23:07.320Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-22T08:31:43.753Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-22T02:23:07.319Z
---
