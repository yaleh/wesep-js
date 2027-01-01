---
id: gap-overlap-routing-decision-uncertainty
title: 重叠路由改由判定层不确定度触发 + 占空比闭环（P3 首次真正调用分离器）
status: superseded
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-cascade-metric-corrections
---
## Proposal

B2 的 P3 读数测的是直通，不是分离。4 条 `overlap-snr-*` 记录上，Pyannote 3.0 argmax 在 GT 重叠区间内 **66/66 帧判为"单人"**（class 2），两说话人概率均值 0.045–0.090、最大 0.070–0.165（对照真实共说记录 0.51–0.80：source-6 0.62、natural-B-to-C 0.76、non-target-two-source-overlap 0.80）。结果 B2 在这四条记录上的 WeSep 调用次数为 **0**，`passThrough` 20.8k–40.8k 样本，SI-SDRi −3.74 / −0.76 / −0.17 / +0.30 —— 全是"没分离"，而同四条 B0 各 3 次调用拿到 **+4.13 / +4.99 / +5.18 / +4.10**。

因此"只送重叠"这条策略从未被检验。本任务把触发信号从独立重叠检测器换成**判定层自身的不确定度**（簇级归一化 margin 低于阈值，或状态 ∈ {overlap, unknown}），Pyannote 降级为确认触发；用占空比预算做闭环——现 B2 duty 4.95%、B0 72.8%，中间余量极大——在有限推理预算内测出可达的 P3 分离质量。全部推理本地、CPU、单线程，不上传、不付费、不训练。

<!-- dedup-ref --> 机制相近但不同的既有任务 `gap-oracle-overlap-routing-eval`（done）用 GT 标签测 oracle 路由上限；本任务把同一路由换成可部署触发信号并测可达性，不重做其实现，也不声称它能达到 oracle 上限。

## Plan

1. 红先行 `test/cascade-overlap-routing.test.ts`：margin 低于/高于阈值的 fixture 必须分别被判为触发/不触发；overlap fixture 上断言 `modelCalls ≥ 1`；未知状态必须触发；不得用 GT 标签做路由输入（负控：只有 GT 标签、无 margin 时不得触发）。
2. `tools/experiments/cascade/real-detectors.mjs` 的 `makeRoutes` 增加 `decisionUncertainty` 触发通道，阈值参数化；Pyannote 预测降级为 OR 项中的"确认触发"，单独命中不再足以判定重叠。
3. 占空比闭环：扫 margin 阈值，使 heldout duty 落入预注册区间 `[0.10, 0.20]`；扫参表全额写入报告，不挑最优。
4. 一次新推理（本地 ONNX），写 `evidence/cascade/overlap-routing-uncertainty.json`；不改写旧报告。
5. 报告同表给出 B0 / B2 / B2′ 的 GT 重叠窗口内 SI-SDRi、duty、误收、严重错人，并写明 B2′ 相对 B2 的增量（含负增量）。

## Acceptance Criteria

- [ ] `node --import tsx --test test/cascade-overlap-routing.test.ts` 退出 0，五个具名子测（低 margin 触发、高 margin 不触发、unknown 触发、overlap fixture `modelCalls ≥ 1`、仅 GT 无 margin 不触发）实际执行、0 skip。
- [ ] 实跑命令退出 0，写出 `evidence/cascade/overlap-routing-uncertainty.json`；报告中 **4 条 `overlap-snr-*` 记录上 B2′ 的 WeSep 调用次数均 ≥ 1**（当前为 0）。
- [ ] 报告逐条给出 GT 重叠窗口内 SI-SDRi（口径取自 `gap-cascade-metric-corrections` 的 `metric-corrections.json`），并与 B0、B2 同表对照；不得用整条记录均值代替窗口读数。
- [ ] heldout duty 落在预注册区间 `[0.10, 0.20]`，扫参表全额披露；若该区间内无可行阈值或窗口 SI-SDRi 无正增益，结论写 `no_go` 并保留全部读数，**不调参凑优**。
- [ ] 同一命令加 `--rebuild` 退出 0，stable 摘要与执行版逐字节一致，无第二次推理；`evidence/cascade/real-cascade-evaluation.json` 字节 SHA 前后不变。
- [ ] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-overlap-routing.test.ts` 退出 0，确认仓内无音频/嵌入/逐帧分数/私有路径。

## DoD

报告与文档合入 develop，且 P3 读数首次是在**分离器真的被调用**之后取得的（不再是直通读数）；B2′ 与 B0、B2 的同表对照可复算。若结论为 `no_go`，同样落地上表与扫参全表，不得只留一句结论。

## Touches

- `tools/experiments/cascade/real-detectors.mjs`
- `tools/experiments/cascade/run-real-cascade.mjs`
- `tools/experiments/cascade/check-cascade-v2.mjs`
- `test/cascade-overlap-routing.test.ts`
- `docs/experiments/overlap-routing-uncertainty.md`
- `evidence/cascade/overlap-routing-uncertainty.json`
- `tasks/gap-overlap-routing-decision-uncertainty.md`
- `tools/experiments/cascade/overlap-uncertainty.mjs`
- `tools/experiments/cascade/run-overlap-uncertainty.mjs`

## Input provenance

修正后的 SI-SDRi / retention 读取 `evidence/cascade/metric-corrections.json`，使用 `node tools/experiments/cascade/check-metric-corrections.mjs --report evidence/cascade/metric-corrections.json` 校验。旧基线工件 `evidence/cascade/real-cascade-evaluation.json` 仅保留为历史记录，不代表修正后的质量读数。

## Implementation boundary

已接受的 baseline / V2 证据封存了原 detector、runner、checker 的整文件哈希：`tools/experiments/cascade/real-detectors.mjs`、`tools/experiments/cascade/run-real-cascade.mjs`、`tools/experiments/cascade/check-cascade-v2.mjs`。本任务不得修改这些冻结原文件，也不得改写旧证据或其哈希绑定；原 Touches 条目保留以保持正文既有声明，本节明确其只读实现边界。

Plan 第 2 步的 `decisionUncertainty` 路由行为改由 additive `makeUncertaintyRoutes` 在 `tools/experiments/cascade/overlap-uncertainty.mjs` 中实现，并由新增入口 `tools/experiments/cascade/run-overlap-uncertainty.mjs` 调用既有 legacy routing executor 执行，而不是修改冻结的原 detector / runner / checker。该实现边界只调整承载位置，保留 Proposal、Plan、全部 Acceptance Criteria、DoD 与 Input provenance 原文及其质量、预算、隐私、重建和旧报告不变要求；本次不勾选任何 AC，不改变任务状态。



## Superseded — 并入 gap-cascade-b2prime-low-margin-route-to-separation (2027-01-01)

- 人 yale 明确执行：本任务按 superseded 并入 `gap-cascade-b2prime-low-margin-route-to-separation`。
- 理由：两者改的是同一处路由，但本任务只规定"触发信号从 Pyannote 换成判定层不确定度"，未规定把 **mute 分支**从静音改为送分离；而 2027-01-01 的逐样点核对证明损失正发生在 mute 分支（4 条 overlap 记录 WeSep 调用 0 次、GT 重叠内 1.10 s 目标被静音，`unknownRejected=0`）。两条任务 Touches 不同，调度器不会串行化，会同时派发改同一处，因此合并为一个执行者。
- 本任务原内容中**唯一独有**的是 duty 扫参闭环，已由承接任务覆盖（预注册 `[0.10, 0.20]`、扫参全披露、不可行写 no_go 不调参凑优）。
- AC 6 条全部保持未勾，正文与既有裁定逐字保留；不声称任何一条通过。承接任务的 AC 才是验收面。