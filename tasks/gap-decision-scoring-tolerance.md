---
id: gap-decision-scoring-tolerance
title: 按 0.5 s 边界容差复算判定层两法（缓存重算，无新推理）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-decision-stage-scoring
goal_ac: AC-022
---
## Proposal

判定层的两法对比已出结果（`decision-scoring.json`）：簇级+归一化+margin 把误收从 8.32 s 砍到 **5.32 s**、严重错人从 **15 降到 10**，但 raw 召回从 .979 掉到 .882，因此按预注册规则判 no_go。

owner 随后试听了全部 21 个失落碎片（合计 3.56 s，最长 0.58 s），确认其中四个句尾/停顿片段**可以接受丢弃**：

- `overlap-snr-0` 1.42–1.50（+7.7 dB，疑为干扰起音被标进目标）
- `overlap-snr-10` 3.20–3.78（语音电平的句尾）
- `source-window-source-2` 9.50–9.80（句尾）
- `return-source-2` 36.90–37.06（重返首音节）

其余失落片段能量低于前段目标 10–23 dB（停顿/衰减）。也就是说：raw 召回把"句尾被削 0.2 s"与"丢一整句"记成同样的错误。本任务用**预注册的边界容差**重算，不改模型、不重跑推理。

## Plan

1. 预注册 τ = 0.5 s（依据是 owner 的试听裁定，不是结果拟合）：`toleranceRecall = |target ∩ expand(kept, τ)| / |target|`，kept 区间向两侧各膨胀 τ 并 clamp 到记录时长；**同一 τ 同时施加于窗口阈值基线与簇级方法**。
2. 新增 `tools/experiments/cascade/score-decision-tolerance.mjs`，只读 `wesep-cascade-private/decision-scoring-v1` 的既有 `scored.json`（kept 区间、簇状态）与冻结 labels，重算 raw 与 tolerance 两种召回、误收秒/事件、unknown 比例、严重错人，不做新推理。
3. 判定规则预注册：tolerance 召回满足 floors（overall 0.95 / P0 0.97）且独占非目标接受秒不劣于基线 → go；否则 no_go。raw 召回与差值必须原样并列保留。
4. 新增 `check-decision-scoring-tolerance.mjs` 与脱敏聚合 `evidence/cascade/decision-scoring-tolerance.json`；checker 从私有缓存重算若干点，并含"篡改 τ""用 eval 选参"两条负控。

## Acceptance Criteria

- [ ] `node --import tsx --test test/decision-scoring-tolerance.test.ts` 退出 0；具名子测实际执行：膨胀/裁剪语义、P0 子集、raw 与 tolerance 并列、"篡改 τ""用 eval 选参"两条负控非零拒绝。
- [ ] `node tools/experiments/cascade/score-decision-tolerance.mjs --scored "$WESEP_SCORING_PRIVATE/scored.json" --labels "$WESEP_FROZEN_LABELS" --tau 0.5 --out evidence/cascade/decision-scoring-tolerance.json` 退出 0，无新推理；公开件并列两法的 raw 与 tolerance 召回、误收秒/事件、unknown、严重错人，并写明 τ 来源与 owner 试听裁定。
- [ ] `node tools/experiments/cascade/check-decision-scoring-tolerance.mjs --report evidence/cascade/decision-scoring-tolerance.json --private "$WESEP_SCORING_PRIVATE"` 退出 0；checker 重算至少两法各三个分数点，拒绝只回读公开件。
- [ ] 报告给出显式 go/no_go：以 tolerance 召回是否满足 floors 且误收不劣化为准，并披露 raw 召回下降幅度与 owner 接受的四个碎片；若仍 no_go，保留两法读数不调参。
- [ ] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/decision-scoring-tolerance.test.ts` 退出 0；仓内无 embedding/逐帧分数/私有路径索引。

## DoD

在既有缓存上完成双口径复算，τ 与判定规则运行前冻结，raw 与 tolerance 同时可查；结论按预注册规则给出，允许 no_go。不得改 floors、不得改 τ 去凑结果、不得覆盖 `decision-scoring.json` 或 `decision-contract.json` 的既有字节。

## Touches

- tools/experiments/cascade/score-decision-tolerance.mjs (new)
- tools/experiments/cascade/check-decision-scoring-tolerance.mjs (new)
- test/decision-scoring-tolerance.test.ts (new)
- evidence/cascade/decision-scoring-tolerance.json (new)
- docs/experiments/decision-scoring-tolerance.md (new)
- tasks/gap-decision-scoring-tolerance.md
