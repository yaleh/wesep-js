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

### 问题：从 AUROC 换成「在工作点上够不够」

前两条任务各自只答了一半：

- `gap-miss-forgiveness-boundary-caliber`（done）给出**单一现成阈值**下的段内漏：B2 **21.22 s** / B0 **29.66 s**（586.02 s 池）。
- `gap-output-domain-precheck-matched-negatives`（done）判 `data_insufficient`，输出域路线不可判。

所以现在缺的不是"哪个分数更可分"，而是：**在 owner 的 miss-first 优先序下，任一臂能否达到要求，代价是多少。** 这不是 AUROC 能回答的，必须在**工作点**上量。

### 判据（预注册，映射 owner 原话）

owner 原话：「尽可能不要漏目标人的语音（优先，接受连续语音首尾不到 1 s 的损失），然后尽量滤掉其它人的语音和噪声（更松，单次 ≤2 s 且总 ≤10 s / 10 分钟）」。

映射为可测量，**沿用已落地定义，不重新发明**：

- **主判据 `interiorMissSeconds`**（仅首尾宽恕口径下的段内漏）——要求 **= 0**
- **次判据 `leakSeconds`** + 单次最大事件 ≤2 s + 总 ≤10 s per 10 min
- **参考列** `boundaryMissSeconds`、`duty`、`modelCalls`

### 工作点的定义

每一臂的决策参数是可调旋钮：B1 = SV 门限；B2 = 窗口阈值 + 迟滞 + hangover；B2′ = 低边际路由 τ。扫描这些参数，得到 `(interiorMiss, leak, duty)` 的曲线。**B0 没有旋钮**（全部 VAD 语音 → TSE），作为固定参照行。

### 双池：必须分开，不得拼成综合分

| 判据 | 池 | 原因 |
|---|---|---|
| 段内漏 / 首尾漏 | 长目标池（586.02 s） | 该池 owner 假定目标 only，有 16 文件 / 146 段长连续语音 |
| **泄漏** | pilot（有他人支持） | 长目标池 `exclusiveNonTargetSamples = 0`，泄漏在那里**不可评**，不是 0 |

这个分割是结构性的，必须显式披露。**不得**把两个池的读数合成一个分数，也不得在长目标池上把不可评的泄漏写成 0。

### 零新推理（可核）

回放只用现成缓存：

- 长目标池 306 个 model-block 输出（hash 已校验）
- pilot canonical B0 输出（`/home/yale/.local/share/wesep-cascade-private/wesep-baseline-20261231-v4/`）
- 已缓存的逐窗嵌入（`/home/yale/.local/share/wesep-continuous-private/activity-gate-rejection-20270101-run1/calibration-inference.json`）

断言 `newInferenceCalls = 0`。

**覆盖边界**：B0 路由了全部 VAD 语音（296 块），所以任何臂在任一阈值下的 TSE 路由集合是 B0 集合的子集，其交付可由缓存块回放。若某个被扫描窗口在缓存中**没有身份相符的块**，必须**排除该窗口并报告覆盖率**，不得插值、不得补跑、不得把它当作已交付或未交付。

### 预注册的选择规则（看结果前冻结）

- **只在 calibration 上选点**：在满足「`interiorMissSeconds == 0` 且每段首尾漏 ≤1 s」的点里，取 `leakSeconds` 最小者。
- 若没有任何点满足 ⇒ 裁决 `requirement_unreachable`，并给出**可达前沿**：段内漏最低能压到多少、对应的泄漏与 duty 是多少、瓶颈在哪（阈值不足 vs 分离质量不足）。
- 选定点**只在 heldout 上评一次**；不得用 heldout 结果回头改选择（这会构成 eval 调参）。
- 阈值网格、1 s 宽恕、2 s / 10 s per 10 min 三个常数在看结果前冻结，**不得事后调**。

### 产出

一张表：每臂 × 每个扫描点 → `interiorMissSeconds` / `boundaryMissSeconds` / `leakSeconds` / `maxLeakEventSeconds` / `duty` / `modelCalls`；标出 calibration 选定点与 heldout 一次评估读数；给出 `reachable` / `requirement_unreachable` 裁决。

### 非目标

- 不改任何臂的实现，不新增门、不改路由策略。
- 不训练、不采新数据、不上传、不付费。
- 不回答「输出域是否有增量」——预检已判 `data_insufficient`，本任务不重开。
- 不把本任务的曲线当作门的效果评估。

<!-- dedup-ref -->
`gap-cascade-b2prime-low-margin-route-to-separation`（superseded，产物不在 develop）与 `gap-overlap-routing-decision-uncertainty`（superseded）扫过单臂的 τ，但量的是 duty / modelCalls / wrongPerson / overlap Δ——**不是**修正宽恕口径下的段内漏与泄漏，也不是多臂 miss-first 选点。本任务不重做它们的实现，只复用"扫阈值"这个手法，判据与产物都是新的。

## Acceptance Criteria

- [ ] `node --import tsx --test test/miss-first-operating-point.test.ts` 退出 0，**六个具名子测**实际执行、0 skip：(a) 段内漏口径与已落地定义一致（同一段同一输入给出相同值）；(b) 首尾各 ≤1 s 宽恕、段内不宽恕；(c) 泄漏在长目标池上判 `not-evaluable` 而**不是** 0；(d) 选择只用 calibration，heldout 数据在选择阶段不可读；(e) 某窗口无身份相符的缓存块时被排除并计入覆盖率，不插值、不补跑；(f) `newInferenceCalls == 0`。
- [ ] 回放命令退出 0，写出 `evidence/cascade/miss-first-operating-point.json`；断言 `newInferenceCalls = 0`；对 306 个 block 输出逐文件核 hash；报告每个被排除窗口与总覆盖率。
- [ ] **对账断言**：在**默认参数**点上，回放算出的 B0/B2 `interiorMissSeconds` 必须等于 `evidence/cascade/miss-forgiveness-caliber.json` 中 `boundaryOnlyForgiveness.missedTargetSeconds`（容差 ±0.02 s）；不等即 fail。这是防止另写一套定义偷换口径的硬约束。
- [ ] 报告给出每臂 × 每扫描点的完整表（六个字段），标出 calibration 选定点与 heldout 一次评估读数，并给出 `reachable` / `requirement_unreachable` 之一；若不可达，给出可达前沿（段内漏最低值、对应泄漏与 duty）与瓶颈归因。
- [ ] 报告对长目标池的泄漏显式标 `not-evaluable`；若把该池的泄漏写成 0 并当作读数使用，checker 非零拒绝。
- [ ] checker `check-miss-first-operating-point.mjs` 退出 0；对三类篡改非零拒绝：把某点 `interiorMissSeconds` 改小、用 heldout 结果回改选择、把 `not-evaluable` 的泄漏写成 0。
- [ ] **不改动断言**：`git diff --exit-code develop -- evidence/cascade/turn-taking-wrong-person.json evidence/cascade/miss-forgiveness-caliber.json evidence/cascade/output-domain-precheck-matched-negatives.json` 退出 0（三份前作报告字节不变）。
- [ ] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告合入 develop，给出**明确裁决**：任一臂能否在 calibration 上达到「段内漏 = 0 且每段首尾漏 ≤1 s」，达到时的泄漏 / duty / modelCalls 代价是多少；heldout 一次评估读数；若不可达，给出可达前沿与瓶颈归因（阈值不足还是分离质量不足）。

只给曲线不给裁决、或把 heldout 用于选点、或把双池读数拼成综合分，均不算落地。本报告不改变任何已 done 任务的勾选与结论。

## Touches

- `tools/experiments/cascade/miss-first-operating-point.mjs` (new)
- `tools/experiments/cascade/check-miss-first-operating-point.mjs` (new)
- `test/miss-first-operating-point.test.ts` (new)
- `docs/experiments/miss-first-operating-point.md` (new)
- `evidence/cascade/miss-first-operating-point.json` (new)
- `tasks/gap-miss-first-operating-point.md`
