---
id: gap-cascade-v2-e2e
title: 三段式级联端到端对比（精确标签、四臂同表）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-decision-stage-scoring
goal_ac: AC-021
---
## Proposal

前两个任务分别冻结了四态接口（AC-019）与簇级判定评分（AC-020），但都没有回答架构层面的问题：**判定优先的三段式，端到端是否真的优于现有 B0/B1/B2**。本任务在**精确 placement 标签**上做一次同表对比：

- B0：VAD 全送 WeSep；
- B1：SV 门 → WeSep；
- B2：现有 diarization 路由（单人直通、非目标静音、重叠送 WeSep）；
- V2：三段式（target 直通 / other 静音 / overlap 送 WeSep / unknown 丢弃）+ 分离输出回验（输出再嵌入，不匹配即静音）。

标签一律取数据源与 placement 精确区间（target/nonTarget/overlap 来自 recipe 的 `offsetSamples`/`durationSamples`），VAD/SV/聚类一律不得进标签；片段内无标签部分记 `unlabeled-within-clip` 并从 recall 分母排除并披露。

## Plan

1. 用精确 placement 标签语料（由 `gap-activity-gate-rejection-aware-calibration` 的 placement-truth 口径产出）构建 v2 评估集；与旧 canonical 级联报告并存，不覆盖。
2. 在 `run-real-cascade.mjs` 增加 `--decision-stage v2 --output-reverify` 路径：调用前两个任务的四态与评分模块，分离输出做一次嵌入回验。
3. 同表产出四臂的分场景召回、独占非目标接受秒/事件、严重错人例数、分离占空比、耗时；B0/B1 复用既有结果不重跑。
4. 新增 `check-cascade-v2.mjs` 与脱敏聚合 `evidence/cascade/cascade-v2-evaluation.json`。
5. `--rebuild` 从缓存重建同一 stable 摘要。

## Acceptance Criteria

- [ ] `node tools/experiments/cascade/run-real-cascade.mjs --phase wesep-baseline --decision-stage v2 --output-reverify --manifest "$WESEP_PLACEMENT_MANIFEST" --pilot-contract "$WESEP_PLACEMENT_SPEC" --private-out "$WESEP_CASCADE_V2_PRIVATE" --out evidence/cascade/cascade-v2-evaluation.json` 退出 0；四臂同表，B0/B1 复用既有结果不重跑，标签来源为 placement 精确区间而非 VAD。
- [ ] `node tools/experiments/cascade/check-cascade-v2.mjs --report evidence/cascade/cascade-v2-evaluation.json --private "$WESEP_CASCADE_V2_PRIVATE"` 退出 0；checker 重算标签来源（拒绝 VAD 派生标签）、unknown 未回放、target 未进分离、输出回验绑定，并对"用 VAD 标签充数""unknown 回放"两条负控非零拒绝。
- [ ] 同一命令加 `--rebuild` 退出 0，stable 摘要与执行版逐字节一致，无新推理；`evidence/cascade/real-cascade-evaluation.json` 字节 SHA 前后不变（作为独立断言记录）。
- [ ] 报告给出四臂对比与逐例严重错人，并明确 V2 相对 B2 的增量（含负增量）；若 V2 未优于 B2，结论写 no_go 并保留两臂读数，不调参凑优。
- [ ] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-v2.test.ts` 退出 0；仓内无音频/embedding/逐帧分数/私有路径索引。

## DoD

在精确标签语料上真实跑完四臂并给出可复核对比；标签来源、unknown 语义与输出回验由 checker 从私有产物重算；允许 no_go。不得覆盖旧 canonical 报告，不得用 VAD 派生标签充当真值，不得在 eval 上调参。私有媒体留仓外 0700/0600。

## Touches

- tools/experiments/cascade/run-real-cascade.mjs
- tools/experiments/cascade/cascade-v2.mjs (new)
- tools/experiments/cascade/check-cascade-v2.mjs (new)
- test/cascade-v2.test.ts (new)
- evidence/cascade/cascade-v2-evaluation.json (new)
- evidence/cascade/activity-root-reader-derivation.json
- docs/experiments/cascade-v2.md (new)
- tasks/gap-cascade-v2-e2e.md



## Dependency decoupled from the activity-gate rejection line (2027-01-01)

- 人 yale 裁定：退役 rejection-aware 活动门这条线（机制 no_go），并把本任务解耦后实跑。原 `depends_on` 中的 `gap-activity-gate-rejection-aware-calibration` 已移除，只保留 `gap-decision-stage-scoring`（已 done）。
- 依据：该任务在已确认 v4 口径下 18 个冻结网格候选 **0 可行**；最佳 SV conditional recall overall 0.8080 / P0 0.8452，对门槛 0.95/0.97；误收 11.56 s 对允许 2.70 s（0.5 s/min × 5.41 min），事件预算 6/h × 0.0901 h = **0.54 个**，即任何一次误收都超预算；最优解落在网格最松最长角（1.5 s 窗 / thr 0.3），说明该机制在召回与误收上被同一阈值绑死。
- 因此本任务不再等待它产出的 τ：目标判定改用已实测的簇级归一化判定层（tolerance recall .9848 / P0 1.0 / 误收 5.32 s，见 `evidence/cascade/decision-scoring-tolerance.json` 与 AC-022）。本任务的验收原文、AC 与 DoD 均未改动。