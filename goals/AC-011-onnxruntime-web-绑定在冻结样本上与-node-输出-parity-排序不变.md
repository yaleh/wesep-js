---
id: AC-011
title: onnxruntime-web 绑定在冻结样本上与 Node 输出 parity（排序不变）
status: achieved
kind: criterion
goal: GOAL-006
criterion: "node -e 'const fs=require(\"node:fs\");const rd=p=>{try{return
  JSON.parse(fs.readFileSync(p,\"utf8\"))}catch(e){throw new
  Error(\"CAUSE=browser-parity-unreadable — \"+p+\" 不可读或非法 JSON:
  \"+e.message)}};const
  b=rd(\"evidence/demo/browser-parity.json\"),c=rd(\"evidence/parity/parity-cri\
  teria.json\");if(b.runtime!==\"onnxruntime-web\")throw new
  Error(\"CAUSE=browser-runtime —
  runtime=\"+b.runtime);if(b.sampleSetId!==c.sampleSetId)throw new
  Error(\"CAUSE=browser-sample-set-mismatch — sampleSetId 与 criteria
  不同\");if(!(Number.isInteger(b.samples)&&b.samples>0))throw new
  Error(\"CAUSE=browser-samples-missing —
  samples=\"+b.samples);if(!(b.maxAbsDiff<=c.thresholds.maxAbsDiff))throw new
  Error(\"CAUSE=browser-max-abs-diff —
  maxAbsDiff=\"+b.maxAbsDiff);if(!(Math.abs(b.sisdrDelta)<=c.thresholds.sisdrDe\
  lta))throw new Error(\"CAUSE=browser-sisdr-delta —
  sisdrDelta=\"+b.sisdrDelta);if(b.orderChanged!==false)throw new
  Error(\"CAUSE=browser-order-changed — 浏览器结果改变了模型排序\");console.log(\"browser
  parity ok: samples=\"+b.samples+\" maxAbsDiff=\"+b.maxAbsDiff)'"
expect: evidence/demo/browser-parity.json 记录 runtime=onnxruntime-web、与同一
  criteria 的 sampleSetId 一致、maxAbsDiff/sisdrDelta 在阈值内、orderChanged=false。
origin: docs/PLAN.md Phase C/F 与 §6：浏览器是独立绑定，必须独立 parity，不能沿用 Node 结论。
activatedAt: 2026-12-22T03:36:33.248Z
statusLog:
  - at: 2026-12-22T03:36:33.248Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-22T04:43:38.335Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-22T03:36:33.247Z
---
