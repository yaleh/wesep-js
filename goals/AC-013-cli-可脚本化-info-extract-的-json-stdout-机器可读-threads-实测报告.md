---
id: AC-013
title: CLI 可脚本化：info/extract 的 --json stdout 机器可读，--threads 实测报告
status: achieved
kind: criterion
goal: GOAL-004
criterion: "node -e 'const fs=require(\"node:fs\");const rd=p=>{try{return
  JSON.parse(fs.readFileSync(p,\"utf8\"))}catch(e){throw new
  Error(\"CAUSE=scripting-evidence-unreadable — \"+p+\" 不可读或不是合法 JSON:
  \"+e.message)}};const
  s=rd(\"evidence/cli/scripting.json\"),m=rd(\"evidence/model/metadata.json\");\
  if(!(Number.isInteger(s.requestedThreads)&&s.requestedThreads>=1))throw new
  Error(\"CAUSE=requested-threads-invalid —
  requestedThreads=\"+s.requestedThreads);if(!(Number.isInteger(s.measuredThrea\
  ds)&&s.measuredThreads>=1&&s.measuredThreads<=s.requestedThreads))throw new
  Error(\"CAUSE=threads-not-measured — measuredThreads 必须是 1..requestedThreads
  的实测整数，实际 \"+s.measuredThreads);const parse=(o,name)=>{if(!o||typeof
  o.jsonStdout!==\"string\")throw new Error(\"CAUSE=json-stdout-missing —
  \"+name+\" 未记录 --json 的原始 stdout\");try{return
  JSON.parse(o.jsonStdout)}catch(e){throw new
  Error(\"CAUSE=json-stdout-unparseable — \"+name+\" --json stdout 不是合法 JSON:
  \"+e.message)}};if(s.info.exitCode!==0)throw new Error(\"CAUSE=info-json-exit
  — exitCode=\"+s.info.exitCode);if(s.extract.exitCode!==0)throw new
  Error(\"CAUSE=extract-json-exit — exitCode=\"+s.extract.exitCode);const
  pi=parse(s.info,\"info\"),pe=parse(s.extract,\"extract\");if(pi.modelSha256!=\
  =m.onnxSha256)throw new Error(\"CAUSE=info-json-model — jsonStdout.modelSha256
  与 metadata.onnxSha256 不同\");if(pi.modelRevision!==m.sourceRevision)throw new
  Error(\"CAUSE=info-json-revision — jsonStdout.modelRevision 与
  metadata.sourceRevision 不同\");if(pi.opset!==m.opset)throw new
  Error(\"CAUSE=info-json-opset — jsonStdout.opset 与 metadata.opset
  不同\");if(!(Number.isInteger(pi.threads)&&pi.threads>=1&&pi.threads<=s.request\
  edThreads))throw new Error(\"CAUSE=info-json-threads —
  jsonStdout.threads=\"+pi.threads);if(!(typeof
  pi.runtimeVersion===\"string\"&&pi.runtimeVersion.length>0))throw new
  Error(\"CAUSE=info-json-runtime — jsonStdout.runtimeVersion
  缺失\");if(!/^[0-9a-f]{64}$/.test(String(pe.outputSha256||\"\")))throw new
  Error(\"CAUSE=extract-json-output-sha — jsonStdout.outputSha256 缺失或非 64 位
  hex\");console.log(\"cli scripting ok: threads=\"+s.measuredThreads+\"
  info=\"+pi.modelSha256.slice(0,12)+\" out=\"+pe.outputSha256.slice(0,12))'"
expect: info/extract 的 --json stdout 均可 JSON.parse；info 含
  modelSha256/modelRevision/opset/threads/runtimeVersion 且与 metadata 一致；extract
  JSON 含 64 位 outputSha256；evidence/cli/scripting.json 记录 requestedThreads 与实测
  measuredThreads（1..N）及两次 exitCode=0。
origin: 2026-12-22 人裁定接受 gap-goal004-cli-scriptability-ac 提案；CLI 已实现
  --json/--threads，缺的是判据与证据。
activatedAt: 2026-12-22T05:20:00.338Z
statusLog:
  - at: 2026-12-22T05:20:00.338Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-22T05:33:51.033Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-22T05:20:00.338Z
---
