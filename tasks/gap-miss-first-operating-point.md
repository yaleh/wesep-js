---
id: gap-miss-first-operating-point
title: miss-first 工作点扫描：段内漏 / 泄漏 / duty 的 Pareto 前沿 + calibration 选点、heldout
  只评一次（零新推理）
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

`gap-miss-forgiveness-boundary-caliber`（done）给出**单一现成阈值**下的段内漏：B2 **21.22 s** / B0 **29.66 s**（586.02 s 池）。缺口是：**把决策阈值扫开，段内漏能不能被压到 0，代价是什么。**

这不是 AUROC 能回答的，必须在工作点上量。

### 本任务能算的与不能算的（按实际数据资产核定，2027-01-02 实测）

**能算**：长目标池（16 文件 / 586.02 s / 146 个连续段）上，把 B1 / B2 的决策参数扫开，得到 `(interiorMiss, boundaryMiss, duty, modelCalls)` 的曲线；B0 无旋钮，作固定参照行。

**不能算（三条硬约束，均已核实，不得假设它们成立）**：

1. **B2′ 无法参与**：develop 与任何分支都没有 B2′ 的实现（只有 superseded 的任务记录），`tools/experiments/cascade/b2prime-routing.mjs` / `run-b2prime.mjs` / `evidence/cascade/b2prime-routing.json` 均不存在。**不得**把它降级成简单的 targetScore 距离门。本任务不实现它。
2. **泄漏在 calibration 上不可评**：`wesep-baseline-20261231-v4/calibration-outputs.json` 的 18 行全是 P0×6 / silence×6 / return×6；P0 行 `metrics.support.nonTargetActiveSeconds = 0`、`denominators.falseKeepNonTargetActiveMinutes = 0`、`falseKeepSecondsPerNonTargetActiveMinute = null`。有他人说话的场景（P1/P2/P3/P4）**全部在 heldout**。所以「在 calibration 上取泄漏最小的可行点」这条规则**不可执行**。
3. **长目标池没有划分**：`long-target-probe.json` 的 `selection` 只有 `files`(16) / `totalSeconds`(586.02) / `records`，**无 split 字段**；16 个文件全部是 owner 假定的 long-target。所以「calibration 选点、heldout 只评一次」在段内漏上**也无处落地**。

### 因此本任务**不做选点**

- 曲线照报，但**不输出"选定工作点"**。在已暴露的池上挑最优点就是 eval 调参，本任务明确不做。
- 判据只有一条可判的：**主判据 `interiorMissSeconds` 能不能被压到 0**（在扫描范围内，取最宽松点）。
- 泄漏只在 pilot 的 **heldout** 场景上作**描述性**单行读数（用现成生产输出，不扫描），标注「不参与裁决、calibration 无支持」。
- 报告必须显式给出判据：**`operatingPointNotSelectable`**，并具名两条原因（calibration 无泄漏支持；长池无 heldout 划分），以及需要补什么资产才能让选点成为可能（例如：pilot 的 calibration 场景加入专属非目标支持；或长池按录音预注册 split）。

### 判据（预注册，看结果前冻结）

- **主判据** `interiorMissSeconds`（仅首尾宽恕口径，沿用 `gap-miss-forgiveness-boundary-caliber` 的已落地定义，不重新发明）。要求 **= 0**。
- **裁决集合**：
  - `requirement_unreachable`：扫描范围内任何点的 `interiorMissSeconds` 都 > 0。
  - `primary_reachable`：存在点使 `interiorMissSeconds == 0`；此时报出该点所需的最低 `duty` / `modelCalls`，**但不称其为"选定点"**。
  - `not_computable`：某臂的逐窗决策输入不在缓存里（例如缺 `detectors.json` / 逐窗分数），该臂按此裁决并具名缺失工件；**不得重跑推理**。
- 阈值网格、1 s 宽恕、2 s / 10 s per 10 min 三个常数在看结果前冻结，**不得事后调**。

### 零新推理与覆盖边界

回放只用：长目标池 306 个 model-block 输出（hash 已校验）、`long-target-outputs/detectors.json` 与 `cached-report.json` 里的逐窗决策输入、pilot 的现有 canonical 输出。断言 `newInferenceCalls = 0`。

**默认点用各臂自己的输出**（B0 296 块 / B2 10 块 + 直通），这是 AC3 对账的基准；**扫描点**上某臂没路由过的窗口只能用 B0 同 offset 的块**替代**，该假设（"TSE 输出是窗口的函数、与臂无关"）必须写进 limitations，并在每个点报三列计数：`ownOutputWindows` / `substitutedB0Windows` / `excludedWindows`。默认点上 `substitutedB0Windows` 必须为 0。没有身份相符缓存块的窗口一律排除并计入覆盖率，**不插值、不补跑**。

### 产出

每臂（B0 参照 / B1 / B2）× 每个扫描点 → `interiorMissSeconds` / `boundaryMissSeconds` / `duty` / `modelCalls` / 三列窗口计数；泄漏单列（heldout 描述性，标"不参与裁决"）；主判据裁决；`operatingPointNotSelectable` 声明与缺口清单。

### 非目标

- 不实现 B2′，不改任何臂的实现，不新增门，不改路由策略。
- 不创建 split、不挑选工作点、不用 heldout 做任何选择。
- 不训练、不采新数据、不上传、不付费。
- 不回答「输出域是否有增量」（预检已判 `data_insufficient`）。

<!-- dedup-ref -->
`gap-cascade-b2prime-low-margin-route-to-separation`（superseded，无实现产物）与 `gap-overlap-routing-decision-uncertainty`（superseded）扫过单臂的 τ，量的是 duty / modelCalls / wrongPerson / overlap Δ，不是修正宽恕口径下的段内漏，也不做多臂前沿。本任务不重做它们的实现。

### 作者修订记录（立案后、worker 已开始默认点审计时）

初版把 B2′ 列为可扫臂、把「calibration 选点 / heldout 只评一次」写成预注册规则，并假设长池有划分。经核实三点全部不成立：B2′ 无实现；calibration 的 `nonTargetActiveSeconds = 0` 使泄漏不可评；长池无 split。已改为**不做选点**、只裁决「段内漏能否压到 0」，并把不可算的部分具名为 `operatingPointNotSelectable` 的缺口，而不是假设它成立。

## Acceptance Criteria

- [ ] `node --import tsx --test test/miss-first-operating-point.test.ts` 退出 0，**六个具名子测**实际执行、0 skip：(a) 段内漏口径与已落地定义一致（同一段同一输入给出相同值）；(b) 首尾宽恕、段内不宽恕；(c) 长目标池的泄漏判 `not-evaluable` 而**不是** 0；(d) calibration 的泄漏同样判 `not-evaluable`，报告不得出现"已校准的泄漏"；(e) 某臂缺逐窗决策缓存时判 `not_computable` 并具名缺失工件，不重跑；(f) `newInferenceCalls == 0`。
- [ ] 回放命令退出 0，写出 `evidence/cascade/miss-first-operating-point.json`；断言 `newInferenceCalls = 0`；对 306 个 block 输出逐文件核 hash；报告覆盖率与每个点的三列窗口计数（默认点 `substitutedB0Windows` 必须为 0）。
- [ ] **对账断言**：默认参数点上，回放算出的 B0/B2 `interiorMissSeconds` 必须等于 `evidence/cascade/miss-forgiveness-caliber.json` 的 `boundaryOnlyForgiveness.missedTargetSeconds`（B0 29.66 / B2 21.22，容差 ±0.02 s）；不等即 fail。
- [ ] 报告给出每臂 × 每扫描点的表（`interiorMissSeconds` / `boundaryMissSeconds` / `duty` / `modelCalls` / 三列计数），并对主判据给出 `requirement_unreachable` / `primary_reachable` / `not_computable` 之一。若 `primary_reachable`，同时给出所需最低 `duty` 与 `modelCalls`，且**不得**把它写成"选定工作点"。
- [ ] 报告显式给出 `operatingPointNotSelectable`，具名两条原因（calibration 无泄漏支持；长池无 heldout 划分）与补齐所需资产；泄漏只作 heldout 描述性单行读数并标"不参与裁决"。
- [ ] checker `check-miss-first-operating-point.mjs` 退出 0；对四类篡改非零拒绝：把某点 `interiorMissSeconds` 改小、把 `not-evaluable` 的泄漏写成 0、声称存在选定的工作点、声称泄漏已在 calibration 上校准。
- [ ] **不改动断言**：`git diff --exit-code develop -- evidence/cascade/turn-taking-wrong-person.json evidence/cascade/miss-forgiveness-caliber.json evidence/cascade/output-domain-precheck-matched-negatives.json` 退出 0（三份前作报告字节不变）。
- [ ] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告合入 develop，给出**主判据的明确裁决**：在扫描范围内，段内漏能否被压到 0；能，则所需最低 duty / modelCalls 是多少；不能，则最低能到多少、瓶颈在阈值还是分离质量。

同时必须给出 `operatingPointNotSelectable` 的显式声明与缺口清单——**不得**因为"扫描出了曲线"就宣称存在可用工作点。只给曲线不给裁判决不算落地；泄漏被当作裁决依据也不算落地。

## Touches

- `tools/experiments/cascade/miss-first-operating-point.mjs` (new)
- `tools/experiments/cascade/check-miss-first-operating-point.mjs` (new)
- `test/miss-first-operating-point.test.ts` (new)
- `docs/experiments/miss-first-operating-point.md` (new)
- `evidence/cascade/miss-first-operating-point.json` (new)
- `tasks/gap-miss-first-operating-point.md`
