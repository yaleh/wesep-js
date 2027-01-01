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

- [x] `node --import tsx --test test/decision-scoring-tolerance.test.ts` 退出 0；具名子测实际执行：膨胀/裁剪语义、P0 子集、raw 与 tolerance 并列、"篡改 τ""用 eval 选参"两条负控非零拒绝。
- [x] `node tools/experiments/cascade/score-decision-tolerance.mjs --scored "$WESEP_SCORING_PRIVATE/scored.json" --labels "$WESEP_FROZEN_LABELS" --tau 0.5 --out evidence/cascade/decision-scoring-tolerance.json` 退出 0，无新推理；公开件并列两法的 raw 与 tolerance 召回、误收秒/事件、unknown、严重错人，并写明 τ 来源与 owner 试听裁定。
- [x] `node tools/experiments/cascade/check-decision-scoring-tolerance.mjs --report evidence/cascade/decision-scoring-tolerance.json --private "$WESEP_SCORING_PRIVATE"` 退出 0；checker 重算至少两法各三个分数点，拒绝只回读公开件。
- [x] 报告给出显式 go/no_go：以 tolerance 召回是否满足 floors 且误收不劣化为准，并披露 raw 召回下降幅度与 owner 接受的四个碎片；若仍 no_go，保留两法读数不调参。
- [x] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/decision-scoring-tolerance.test.ts` 退出 0；仓内无 embedding/逐帧分数/私有路径索引。

## DoD

在既有缓存上完成双口径复算，τ 与判定规则运行前冻结，raw 与 tolerance 同时可查；结论按预注册规则给出，允许 no_go。不得改 floors、不得改 τ 去凑结果、不得覆盖 `decision-scoring.json` 或 `decision-contract.json` 的既有字节。

## Touches

- tools/experiments/cascade/score-decision-tolerance.mjs (new)
- tools/experiments/cascade/check-decision-scoring-tolerance.mjs (new)
- test/decision-scoring-tolerance.test.ts (new)
- evidence/cascade/decision-scoring-tolerance.json (new)
- docs/experiments/decision-scoring-tolerance.md (new)
- tasks/gap-decision-scoring-tolerance.md

## Verification

以下为协调者提供的实际执行结果与独立审计结果；本次 ABI 更新仅记录证据，不声称由任务记录代理重新执行测试或推理。

- 预注册文档与测试在首次 tolerance 计算前提交于 `1911d84`；实现提交 `90251e5`，整数时长修复提交 `035fd1d`。τ 固定为 0.5 s，overall/P0 floors 固定为 0.95/0.97，未按 eval 结果选参。
- AC1：`node --import tsx --test test/decision-scoring-tolerance.test.ts` 退出 0，11/11 通过。覆盖膨胀/裁剪、P0 时长加权、精确含等号的 .95/.97 floors 与低一个 sample 的失败边界、1001-sample 整数时长回归（修复前 RED、修复后 GREEN）、raw+tolerance 并列、重哈希 aggregate 篡改、tau CLI override 与重哈希 tau report 非零拒绝、eval-selection CLI flag 与重哈希 policy 非零拒绝，以及 privacy。
- AC2：原文 producer 命令 `node tools/experiments/cascade/score-decision-tolerance.mjs --scored "$WESEP_SCORING_PRIVATE/scored.json" --labels "$WESEP_FROZEN_LABELS" --tau 0.5 --out evidence/cascade/decision-scoring-tolerance.json` 已通过环境变量绑定真实存在的 sealed scored cache 与 frozen manifest 执行，退出 0；`newInferenceCalls=0`。两法各 13 records，listening 121.2 s，target 36.74 s；P0 各 2 records / 9.02 s。公开报告并列 raw/tolerance 与下表各项，写明 τ 来源及 owner 试听裁定。

| Metric | Baseline | Candidate |
| --- | --- | --- |
| rawRecall | .979314099074578 | .8823489384866625 |
| toleranceRecall | 1 | .9847577572128472 |
| P0 rawRecall | 1 | .933342572062084 |
| P0 toleranceRecall | .9999999999999998 | .9999999999999998 |
| falseAcceptSeconds | 8.32 | 5.323749999999999 |
| falseAcceptEvents | 15 | 10 |
| unknownSeconds | 1.5 | 9.245625000000002 |
| unknownRate | .012376237623762375 | .07628403465346537 |
| severeWrongSpeaker | 15 | 10 |

- AC3：`node tools/experiments/cascade/check-decision-scoring-tolerance.mjs --report evidence/cascade/decision-scoring-tolerance.json --private "$WESEP_SCORING_PRIVATE"` 退出 0；从私有 kept/state timelines 与冻结 labels 对两法各重算 13 个分数点，拒绝 public-only 回读。独立 fresh-context audit 另行实现区间算术并确认报告，发现 duration roundtrip bug；该 bug 已由 `035fd1d` 修复，并有 RED-before/GREEN-after 回归。独立有界修复复核已完成：审阅 `90251e5..HEAD`，执行一次任务测试 11/11 通过，确认整数时长 bug 已解决，未发现新的具体问题；复核者未做 broad re-audit、typecheck 或 full suite。
- AC4：固定 tolerance floors 与独占非目标误收不劣化规则给出 exploratory `go`，`deploymentGo=false`；raw overall delta 为 -9.69651605879155 percentage points。文档与报告逐字披露 Proposal 中全部四个 owner 接受片段；无 label deletion、无 manual waiver；没有改 τ 或 floors 凑结果。
- AC5：`npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/decision-scoring-tolerance.test.ts` 退出 0，具名 privacy 测试 1/1 通过。已提交公开报告使用 closed schema，不含 embeddings、逐帧分数或私有路径索引。相邻回归文件 `test/decision-scoring.test.ts` 与 `test/decision-stage.test.ts` 合计 47/47 通过。
- 不变性：执行前后 SHA256 对比确认全部 8 个 sealed scoring JSON、frozen manifest、原始 `decision-scoring.json` 与 `decision-contract.json` 字节不变。
- 外层验证如实记录而非冒充绿套件：`verify-run` 退出 0，`classification=not-evaluated`、`reason=no-scoped-command-declared`；`verify-rerun` 退出 0，`state=not-evaluated`、`reason=verify-state-missing`、`fellBackToScopedGate=true`。不声称 green scoped suite。
- Required registry：`--check` 退出 1，known-sample missing，在 pristine develop archive 上完全复现；`--scan` 为 0 refs / universe 0；`--check-delta` 退出 3，缺少 plugin/scripts universe。该项为环境性 NOT-EVALUATED，不是 pass；未添加 plugin stubs 或 waiver。
- 已提交实现后的 anti-drift 退出 0，5 个文件均在 6 条 Touches 内；任务传播后的最终 rerun 尚待执行。

该轴仍暗,理由:本任务为缓存区间复算与数值正确性验证，未采集架构 L_D/L_G 数值，不能将测试通过冒充架构读数。
