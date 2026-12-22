---
id: AC-002
title: 消费方 dry run 不改变模型排序（>=8 条跨录音参考）
status: achieved
kind: criterion
goal: GOAL-001
criterion: "node -e 'const fs=require(\"node:fs\");const rd=p=>{try{return
  JSON.parse(fs.readFileSync(p,\"utf8\"))}catch(e){throw new
  Error(\"CAUSE=dryrun-artifact-unreadable — \"+p+\" 不可读或不是合法 JSON:
  \"+e.message)}};const
  c=rd(\"evidence/parity/parity-criteria.json\"),d=rd(\"evidence/parity/consume\
  r-dry-run.json\");if(!(Number.isInteger(d.referenceSamples)&&d.referenceSampl\
  es>=8))throw new Error(\"CAUSE=consumer-samples-missing — 消费方 dry run 必须含至少 8
  条跨录音参考样本，实际
  referenceSamples=\"+d.referenceSamples);if(d.crossRecording!==true)throw new
  Error(\"CAUSE=not-cross-recording —
  样本未声明为跨录音注册子集，无法证明真实条件\");if(d.orderChanged!==false)throw new
  Error(\"CAUSE=model-order-changed — ONNX
  结果改变了消费方冻结样本上的模型排序\");if(!(Math.abs(d.sisdrDelta)<=c.thresholds.sisdrDelta))t\
  hrow new Error(\"CAUSE=sisdr-delta-over-threshold — dry run
  sisdrDelta=\"+d.sisdrDelta);if(d.sampleSetId!==c.sampleSetId)throw new
  Error(\"CAUSE=sample-set-mismatch — dry run 与预注册 criteria 的 sampleSetId
  不同\");console.log(\"dry run ok: samples=\"+d.referenceSamples+\"
  crossRecording=true sisdrDelta=\"+d.sisdrDelta)'"
expect: 消费方 8 条跨录音参考在同一批冻结样本上 dry run，排序不变、SI-SDR 差在阈值内 ⇒ 替换 sidecar 的语义前提成立。
origin: 消费方 2026-12-22 契约要求 Phase A 增加消费方 dry run；docs/PLAN.md §6 第 6
  步：确认不改变模型排序后才谈替换 Python sidecar。
activatedAt: 2026-12-22T02:02:45.348Z
statusLog:
  - at: 2026-12-22T02:02:45.348Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-22T03:18:21.510Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-22T02:02:45.348Z
---
