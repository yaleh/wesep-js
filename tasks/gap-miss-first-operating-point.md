---
id: gap-miss-first-operating-point
title: miss-first 主判据前沿：段内漏能否压到 0（扫 B1/B2 阈值，零新推理）+ 显式声明工作点不可选
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

### 问题

`gap-miss-forgiveness-boundary-caliber`（done）给出**单一现成阈值**下的段内漏：B2 **21.22 s** / B0 **29.66 s**（586.02 s 池）。缺口是：**把决策阈值扫开，段内漏能不能被压到 0。**

这不是 AUROC 能回答的，必须在工作点上量。

### 本任务能算的与不能算的（按实际数据资产核定，2027-01-02 实测）

**能算**：长目标池（16 文件 / 586.02 s / 146 个连续段）上，把 B1 / B2 的决策参数扫开，得到 `(interiorMiss, boundaryMiss, duty, modelCalls)` 的曲线；B0 无旋钮，作固定参照行。

**不能算（四条硬约束，均已核实，不得假设它们成立）**：

1. **B2′ 无法参与 τ 扫描**：`tools/experiments/cascade/b2prime-routing.mjs` / `run-b2prime.mjs` / `evidence/cascade/b2prime-routing.json` 在 develop 与任何分支都不存在（任务在落地前被 superseded）。`long-target-overlay.mjs` 里确有一条固定 B2′ 诊断 `primeRoutes`（`margin < 2`），但它**不可参数化**，且完整臂还需要分离输出的 CAM++ 回验，而指定缓存里没有对应的 output embedding。因此它不构成可扫实现。**不得**把 B2′ 降级成简单的 targetScore 距离门，本任务不实现它。
2. **泄漏在 calibration 上不可评**：`wesep-baseline-20261231-v4/calibration-outputs.json` 的 18 行全是 P0×6 / silence×6 / return×6；P0 行 `metrics.support.nonTargetActiveSeconds = 0`、`denominators.falseKeepNonTargetActiveMinutes = 0`、`falseKeepSecondsPerNonTargetActiveMinute = null`。有他人说话的场景（P1/P2/P3/P4）全部在 **heldout**。rejection 那批新 calibration 的 316 个活跃 2 s 上下文与 long/pilot 的 B0 精确输入**0 匹配**，不能拿相似 ID 拼输出充当同身份负类。
3. **长目标池没有划分**：`long-target-probe.json` 的 `selection` 只有 `files`(16) / `totalSeconds`(586.02) / `records`，无 split 字段；16 个文件全部是 owner 假定的 long-target。

### 因此本任务**不做选点**

- 曲线照报，但**不输出"选定工作点"**。在已暴露的池上挑最优点就是 eval 调参。
- 唯一可判的裁决：**主判据 `interiorMissSeconds` 能不能被压到 0**。
- 泄漏只在 pilot 的 **heldout** 场景上作**描述性**单行读数（现成生产输出，不扫描），标注「不参与裁决、calibration 无支持」。
- 报告必须显式给出 **`operatingPointNotSelectable`**，具名原因（calibration 无泄漏支持；长池无 heldout 划分）与补齐所需资产。

### 判据（预注册，看结果前冻结）

- **主判据** `interiorMissSeconds`（仅首尾宽恕口径，沿用 `gap-miss-forgiveness-boundary-caliber` 的已落地定义，不重新发明）。要求 **= 0**。
- **裁决集合**：`requirement_unreachable`（任何点都 > 0）／`primary_reachable`（存在点为 0，报出所需最低 duty 与 modelCalls，但**不称其为"选定点"**）／`not_computable`（该臂缺逐窗决策输入，或该点覆盖率不达底线；具名原因，**不重跑推理**）。
- 阈值网格、1 s 宽恕、2 s / 10 s per 10 min、**10% 覆盖底线**四个常数在看结果前冻结，不得事后调。

### 零新推理与覆盖边界（**不得用"子集"论证**）

回放只用：长目标池 306 个 model-block 输出（hash 已校验）、`long-target-outputs/detectors.json` 与 `cached-report.json` 里的逐窗决策输入、pilot 的现有 canonical 输出。断言 `newInferenceCalls = 0`。

**关键修正**：B0 路由「全部 VAD 语音」，但其它臂的 **hangover 可以延伸到 VAD-false 区间**，所以「某臂在任一阈值下的路由集合 ⊆ B0 缓存块集合」**不成立**。因此覆盖必须**逐臂、逐点**核算，不得假设完整：

- `ownOutputWindows`：该臂在该点路由、且有该臂自己缓存输出的窗口数
- `substitutedB0Windows`：该臂路由、无自身输出、但同 offset 有 B0 块且**输入身份相符**（mixture/context 哈希一致）的窗口数
- `excludedWindows`：该臂路由但两者都没有、或身份不符的窗口数

**预注册覆盖底线**：某点若 `excludedWindows / routedWindows > 10%`，该点判 `not_computable`，**不报该点的 `interiorMissSeconds`**（只报计数），不得用剩余窗口算一个偏置的曲线点。**默认点必须 `substitutedB0Windows = 0` 且 `excludedWindows = 0`**（各臂用自己的输出）。

没有身份相符缓存块的窗口一律排除并计入覆盖率，**不插值、不补跑**。

### 产出

每臂（B0 参照 / B1 / B2）× 每个扫描点 → `interiorMissSeconds` / `boundaryMissSeconds` / `duty` / `modelCalls` / 三列窗口计数 / 覆盖是否达底线；泄漏单列（heldout 描述性）；主判据裁决；`operatingPointNotSelectable` 声明与缺口清单。

### 非目标

- 不实现 B2′，不改任何臂的实现，不新增门，不改路由策略。
- 不创建 split、不挑选工作点、不用 heldout 做任何选择。
- 不训练、不采新数据、不上传、不付费。
- 不回答「输出域是否有增量」（预检已判 `data_insufficient`）。

<!-- dedup-ref -->
`gap-cascade-b2prime-low-margin-route-to-separation`（superseded，无实现产物）与 `gap-overlap-routing-decision-uncertainty`（superseded）扫过单臂的 τ，量的是 duty / modelCalls / wrongPerson / overlap Δ，不是修正宽恕口径下的段内漏，也不做多臂前沿。本任务不重做它们的实现。

### 作者修订记录（立案后、worker 尚未扫描）

1. 初版把 B2′ 列为可扫臂、把「calibration 选点 / heldout 只评一次」写成预注册规则、并假设长池有划分。经核实三点全部不成立 → 删 B2′、删选点、泄漏降为描述性、新增 `operatingPointNotSelectable`。
2. 第二版拿「某臂路由集合 ⊆ B0 缓存块集合」当零新推理的论证基础。**该前提错误**：其它臂的 hangover 可延伸到 VAD-false 区间。→ 改为逐臂逐点核算三列覆盖，并预注册 **10% 覆盖底线**，不达则该点判 `not_computable`、不报该点数值。

## Acceptance Criteria

- [ ] `node --import tsx --test test/miss-first-operating-point.test.ts` 退出 0，**七个具名子测**实际执行、0 skip：(a) 段内漏口径与已落地定义一致（同一段同一输入给出相同值）；(b) 首尾宽恕、段内不宽恕；(c) 长目标池的泄漏判 `not-evaluable` 而**不是** 0；(d) calibration 的泄漏同样判 `not-evaluable`，报告不得出现"已校准的泄漏"；(e) 某臂缺逐窗决策缓存时判 `not_computable` 并具名缺失工件，不重跑；(f) `newInferenceCalls == 0`；(g) **某点 `excludedWindows / routedWindows > 10%` 时该点判 `not_computable` 且不输出 `interiorMissSeconds`**（不得用剩余窗口算偏置点）。
- [ ] 回放命令退出 0，写出 `evidence/cascade/miss-first-operating-point.json`；断言 `newInferenceCalls = 0`；对 306 个 block 输出逐文件核 hash；每个点报三列窗口计数与覆盖率；**默认点 `substitutedB0Windows = 0` 且 `excludedWindows = 0`**。
- [ ] **对账断言**：默认参数点上，回放算出的 B0/B2 `interiorMissSeconds` 必须等于 `evidence/cascade/miss-forgiveness-caliber.json` 的 `boundaryOnlyForgiveness.missedTargetSeconds`（B0 29.66 / B2 21.22，容差 ±0.02 s）；不等即 fail。
- [ ] 报告给出每臂 × 每点的表（`interiorMissSeconds` / `boundaryMissSeconds` / `duty` / `modelCalls` / 三列计数 / 覆盖达标与否），并对主判据给出 `requirement_unreachable` / `primary_reachable` / `not_computable` 之一。若 `primary_reachable`，给出所需最低 `duty` 与 `modelCalls`，且**不得**写成"选定工作点"。
- [ ] 报告显式给出 `operatingPointNotSelectable`，具名原因（calibration 无泄漏支持；长池无 heldout 划分）与补齐所需资产；泄漏只作 heldout 描述性单行读数并标"不参与裁决"。
- [ ] checker `check-miss-first-operating-point.mjs` 退出 0；对五类篡改非零拒绝：把某点 `interiorMissSeconds` 改小、把 `not-evaluable` 的泄漏写成 0、声称存在选定的工作点、声称泄漏已在 calibration 上校准、覆盖率不达底线仍报该点数值。
- [ ] **不改动断言**：`git diff --exit-code develop -- evidence/cascade/turn-taking-wrong-person.json evidence/cascade/miss-forgiveness-caliber.json evidence/cascade/output-domain-precheck-matched-negatives.json` 退出 0（三份前作报告字节不变）。
- [ ] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告合入 develop，给出**主判据的明确裁决**：在覆盖达标的点上，段内漏能否被压到 0；能，则所需最低 duty / modelCalls 是多少；不能，则最低能到多少、瓶颈在阈值还是分离质量。

同时必须给出 `operatingPointNotSelectable` 的显式声明与缺口清单——**不得**因为"扫描出了曲线"就宣称存在可用工作点。只给曲线不给裁判决不算落地；泄漏被当作裁决依据也不算落地；覆盖率不达底线的点混进曲线同样不算落地。

## Touches

- `tools/experiments/cascade/miss-first-operating-point.mjs` (new)
- `tools/experiments/cascade/check-miss-first-operating-point.mjs` (new)
- `test/miss-first-operating-point.test.ts` (new)
- `docs/experiments/miss-first-operating-point.md` (new)
- `evidence/cascade/miss-first-operating-point.json` (new)
- `tasks/gap-miss-first-operating-point.md`
