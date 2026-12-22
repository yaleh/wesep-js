---
id: AC-001
title: 冻结样本 parity 达标（预注册阈值 + 参考长度与长输入分桶）
status: achieved
kind: criterion
goal: GOAL-001
criterion: "node -e 'const
  fs=require(\"node:fs\"),cp=require(\"node:child_process\");const
  rd=p=>{try{return JSON.parse(fs.readFileSync(p,\"utf8\"))}catch(e){throw new
  Error(\"CAUSE=parity-artifact-unreadable — \"+p+\" 不可读或不是合法 JSON:
  \"+e.message)}};const
  c=rd(\"evidence/parity/parity-criteria.json\"),r=rd(\"evidence/parity/parity-\
  report.json\");if(!c.lockedAt||!c.commit||!c.thresholds)throw new
  Error(\"CAUSE=criteria-not-preregistered — parity-criteria.json 缺
  lockedAt/commit/thresholds，阈值必须在出结果前落库\");if(c.sampleSetId!==r.sampleSetId)th\
  row new Error(\"CAUSE=sample-set-mismatch — criteria 与 report 的 sampleSetId
  不同\");if(c.checkpointSha256!==r.checkpointSha256)throw new
  Error(\"CAUSE=checkpoint-mismatch — criteria 与 report 的 checkpoint
  哈希不同\");try{cp.execFileSync(\"git\",[\"merge-base\",\"--is-ancestor\",c.commi\
  t,r.commit],{stdio:\"ignore\"})}catch(e){throw new
  Error(\"CAUSE=criteria-not-an-ancestor-of-report —
  阈值提交不是报告提交的祖先，先注册后出结果不可证明\")}const
  need=[\"ref3s\",\"ref5s\",\"ref10s\",\"inputLong\"];for(const b of need){const
  x=r.buckets&&r.buckets[b];if(!x||!(x.count>0))throw new
  Error(\"CAUSE=missing-bucket — 报告缺分桶 \"+b+\"（参考 3/5/10 s
  与长输入都必需）\");if(!(x.maxAbsDiff<=c.thresholds.maxAbsDiff))throw new
  Error(\"CAUSE=max-abs-diff-over-threshold — 分桶 \"+b+\"
  maxAbsDiff=\"+x.maxAbsDiff);if(!(x.meanAbsDiff<=c.thresholds.meanAbsDiff))thr\
  ow new Error(\"CAUSE=mean-abs-diff-over-threshold — 分桶 \"+b+\"
  meanAbsDiff=\"+x.meanAbsDiff);if(!(Math.abs(x.sisdrDelta)<=c.thresholds.sisdr\
  Delta))throw new Error(\"CAUSE=sisdr-delta-over-threshold — 分桶 \"+b+\"
  sisdrDelta=\"+x.sisdrDelta);if(x.orderChanged)throw new
  Error(\"CAUSE=model-order-changed — 分桶 \"+b+\" 的 ONNX
  结果改变了模型排序\")}console.log(\"parity ok:
  \"+need.map(b=>b+\"=\"+r.buckets[b].count).join(\" \"))'"
expect: ONNX 导出在冻结样本上与 Python 输出波形级一致：ref3s/ref5s/ref10s/inputLong
  四个分桶全部在预注册阈值内，且 ONNX 不改变模型排序。
origin: docs/PLAN.md §6 与消费方 2026-12-22 集成契约（ea5e477）：阈值必须在 Phase A 开始前写入仓库；60 s
  是上限但质量需实测；参考 3–10 s。
activatedAt: 2026-12-22T02:02:45.031Z
statusLog:
  - at: 2026-12-22T02:02:45.031Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-22T03:02:13.193Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-22T02:02:45.031Z
---
