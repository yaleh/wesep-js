---
id: gap-cascade-recall-physical-delivery
title: 召回改物理口径：targetKeptSeconds 现按路由声明计分，B0 报告 54.5–82.6% 而物理 100%，与 B2 不可比
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-cascade-metric-corrections
---
## Proposal

级联报告的召回按**路由声明**计分：`targetKeptSeconds` 统计的是该臂"声称路由为目标"的目标秒数（B0 即 `target ∩ VAD`），而不是输出音频里**实际存在**的目标秒数。2027-01-01 逐样点核对 canonical WAV（精确非零判定）：

| 记录 | B0 报告 kept | B0 物理非零 | B2 报告 kept | B2 物理非零 |
|---|---|---|---|---|
| overlap-snr −5 | 1.32/2.42 = **54.5%** | **100%** | 52.1% | 53.7% |
| overlap-snr 0 | **66.1%** | **100%** | 78.5% | 78.5% |
| source-window-source-2 | **73.0%** | **100%** | 98.5% | 98.4% |
| constructed-B-then-C | **82.6%** | **100%** | 95.0% | 95.6% |

B2 报告值≈物理值（它真的静音）；**B0 报告值远低于物理值**（它不静音，非 VAD 段直通，目标音频物理上 100% 在输出里）。因此两臂的召回数不可比，"B2 的 P3 召回 .7748 高于 B0 的 .6653" 是两个口径相减。

`gap-cascade-metric-corrections` 只修了 SI-SDRi 与 retention，**未覆盖 `targetKeptSeconds`**。本任务新增物理交付口径并与声明口径并列，旧报告字节不动。

## Plan

1. 红先行 `test/cascade-recall-physical.test.ts`，四个具名子测：物理口径"非零即交付"（正臂）、"精确零即丢失"（负臂）、记录自带数字静音（构造 1 s 前导零）不得被误计为丢失、半开区间与 1 样本边界。
2. 新增只读模块，从 canonical WAV + GT placement 标签计算 `targetDeliveredSeconds`（物理）、`targetRoutedSeconds`（沿用现口径作为并列列）、以及两者之差 `scoringGapSeconds`。
3. 产出**新文件** `evidence/cascade/recall-physical-delivery.json`；`real-cascade-evaluation.json` 与 `cascade-v2-evaluation.json` 逐字节不动。
4. 新增 checker `check-recall-physical-delivery.mjs`：断言两口径并列、`scoringGapSeconds` 显式、无干扰/无重叠记录按既有 unavailable 规则为 null 并带 reason。
5. `docs/experiments/cascade-recall-physical.md` 写清不可比点与"后续臂对比必须用哪个口径"。
6. ⚠️ **不得修改任何钉住文件**：`cascade-v2.mjs:187` 的 `codeBindings()` 钉 18 文件、`activity-root-reader-derivation.json` 的 reader map 钉 20 文件。实现全部落在新增文件（与 `gap-cascade-metric-corrections` 相同的零钉做法）。
7. **钉住文件被改动时的处置（owner 裁定，2027-01-01）**：若某功能非改 `real-detectors.mjs` / `run-real-cascade.mjs` / `continuous/metrics.mjs` 等钉住文件不可 —— 停止并报告，**等 owner 批准一次显式迁移**；不得自行改钉，不得另造第二份 reader/receipt 迁移。允许把需要的纯函数复制进新模块（只读复算，被钉的是产出物而非实现复用）。未获批准前只做离线仿真。

## Acceptance Criteria

- [ ] `node --import tsx --test test/cascade-recall-physical.test.ts` 退出 0，四个具名子测实际执行、0 skip。
- [ ] 生成命令退出 0 并写出 `evidence/cascade/recall-physical-delivery.json`；同一次运行断言 `evidence/cascade/real-cascade-evaluation.json` 与 `evidence/cascade/cascade-v2-evaluation.json` 的字节 SHA-256 前后完全一致。
- [ ] 新报告复现上表六个读数（容差 ±0.02 s）：B0 在四条记录上报告口径 54.5%/66.1%/73.0%/82.6%、物理 100%；B2 两口径之差 ≤1 个百分点。每行给出 `scoringGapSeconds`。
- [ ] `node tools/experiments/cascade/check-recall-physical-delivery.mjs --report evidence/cascade/recall-physical-delivery.json` 退出 0；把 B0 物理值篡改成与报告值一致（即抹掉差距）的 fixture 必须非零拒绝。
- [ ] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-recall-physical.test.ts` 退出 0，确认仓内无音频/嵌入/逐帧分数。

## DoD

物理口径实际被后续臂对比消费：新报告与文档合入 develop，旧报告字节不变；`gap-cascade-b2prime-low-margin-route-to-separation` 的验收引用本报告口径而不是旧的 `targetKeptSeconds`。只交指标不接下游不算落地。

## Touches

- `tools/experiments/cascade/recall-physical.mjs` (new)
- `tools/experiments/cascade/check-recall-physical-delivery.mjs` (new)
- `test/cascade-recall-physical.test.ts` (new)
- `docs/experiments/cascade-recall-physical.md` (new)
- `evidence/cascade/recall-physical-delivery.json` (new)
- `tasks/gap-cascade-recall-physical-delivery.md`

## Owner constraint — 零钉方案（2027-01-01）

人 yale 明确：本任务按**新文件方案**实现，不碰钉住文件（`codeBindings()` 的 18 文件 + `activity-root-reader-derivation.json` reader map 的 20 文件）。若确实必须改钉住文件，**停下报告，等 owner 批准一次显式迁移**，不许自造第二份迁移。此约束优先于 Plan 中任何与之冲突的表述。
