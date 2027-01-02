---
id: gap-metric-caliber-alignment
title: 指标口径对齐：pilot-metrics@1 与 priority 契约在 13 条记录上逐条对账，定 priority 为唯一权威
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

### 发现：两套指标族在同一批记录上互相矛盾

同一批 **13 条 pilot primary 记录**（121.20 s 听 / 36.74 s 目标 = 587840 样本 / 16.14 s 独占非目标 = 258240 样本），两套已落地的指标族对同一个问题给出相反答案——**B0 到底有没有丢目标语音**：

| | `priority` 契约 | `pilot-metrics@1` 的 `support` |
|---|---|---|
| 度量字段 | `missedTargetSeconds` / `leakSeconds` | `targetKeptSeconds` / `falseKeepSeconds` |
| B0 目标漏 | raw 1.24 s → 宽恕后 **0** | saved 26.54/36.74 → 漏 **10.20 s** |
| B1 目标漏 | raw 2.08 s → 宽恕后 0 | 26.36/36.74 → 漏 10.38 s |
| B2 目标漏 | raw 3.10 s → 宽恕后 **0.1 s** | 33.64/36.74 → 漏 **3.10 s** |
| B0 泄漏 | **9.0 s** | 3.40 s |
| B1 泄漏 | **6.3 s** | 2.26 s |
| B2 泄漏 | **7.0 s** | 5.24 s |
| 泄漏排序 | B1 < B2 < B0 | B1 < B0 < B2 |

**关键观察**：B2 的目标漏两族一致（3.10 s），**分歧全在 B0 与 B1**（约 1.2 s vs 10.2 s）。所以这不是系统性偏移，而是两族对「什么算交付」的判定在 B0/B1 上分道——而 B0 恰是基线臂。

**后果**：「B2 是否比 B0 好」这个结论目前**随口径翻转**。任选一套都能自洽，混用就会得出矛盾结论（作者本人上一轮汇报里已经因此给出过一次错误对比）。

### 本任务做什么

在同一批 13 条 primary 记录上，逐记录、逐臂、逐样本对账两族，定出**唯一权威口径**。

### 权威口径的预注册选择（owner 已表态：倾向 priority）

- **权威 = `priority` 契约**（`missedTargetSeconds` / `leakSeconds`）。理由：它是从 owner 原话（首尾 ≤1 s、泄漏单次 ≤2 s / 总 ≤10 s per 10 min）直接映射出来的，长目标池的已落地读数也用它。
- **`pilot-metrics@1` 降级为诊断列**，保留其数值但**不得单独用于臂间比较或裁决**。
- 本选择在看对账结果之前确定；**不得**因"某族结论更合预期"而改选。

### 必须产出的不是"对齐说明"，而是"哪些结论变了"

对账的目的不是写一份解释文档，而是给出**在权威口径下，此前哪些已落地陈述需要修正或撤回**。报告必须逐条列出：

- `gap-miss-first-operating-point` 的 `pilotLeakage` 行（B0 9.0 / B1 6.3 / B2 7.0）在权威口径下是否仍成立；
- 任何文档里基于 `targetKeptSeconds` / `falseKeepSeconds` 作出的臂间比较；
- 若某条陈述在权威口径下翻转，具名写出「原陈述 → 新读数」。

### 两族分歧的归因要求

不得只报差异数值，必须给出**哪条判定规则导致分歧**：对每条记录、每臂，输出 `priority` 隐含的交付样本集合（`targetSamples − missedSamples`）与 `pilot-metrics@1` 的 `targetKeptSeconds` 所依据的规则，逐样本比对，指出分歧来源（交付判定不同 / 增益归一不同 / 段宽恕不同 / 支撑集不同）。若某条分歧**无法**从缓存数据判定来源，如实标 `unattributed`，不得猜测。

### 零新推理

两族都是已落地的读数，对账只用：`evidence/cascade/turn-taking-wrong-person.json` 的 `priority` 块、`/home/yale/.local/share/wesep-cascade-private/wesep-baseline-20261231-v4/heldout-outputs.json` 的 `rows[].metrics.support`、以及两族的实现源码（`tools/experiments/continuous/pilot-metrics.mjs`、`tools/experiments/cascade/turn-taking-wrong-person.mjs`）。断言 `newInferenceCalls = 0`。

### 非目标

- 不重算任何声学指标、不改任何一族的实现。
- 不改写已落地的报告（`miss-forgiveness-caliber.json`、`turn-taking-wrong-person.json`、`miss-first-operating-point.json` 字节不变）。
- 不重新裁决臂的优劣；只裁定口径并列出受影响的陈述。

<!-- dedup-ref -->
`gap-miss-forgiveness-boundary-caliber` 修的是**宽恕集合的位置语义**（首尾 vs 任意位置），`gap-miss-first-operating-point` 产出的是阈值前沿；本任务处理的是**两套指标族在同一批记录上的判定分歧**，机制不同、产物不同，不重复它们的工作。

## Acceptance Criteria

- [ ] `node --import tsx --test test/metric-caliber-alignment.test.ts` 退出 0，**六个具名子测**实际执行、0 skip：(a) 两族读到的分母一致（13 条记录、587840 目标样本、258240 独占非目标样本），任一不一致即 fail；(b) `priority` 隐含交付样本 = `targetSamples − missedSamples`，逐记录逐臂计算并与 `targetKeptSeconds` 比对，差异写入报告；(c) 对每条差异给出归因（交付判定 / 增益归一 / 段宽恕 / 支撑集 / `unattributed`），不得只给数值；(d) 两族一致的臂必须如实报"一致"，不得为凑分歧而制造差异；(e) 泄漏两族的归一化必须**分别标注**（`priority` 用 median output/input 增益 + 含间隙事件包络；`pilot-metrics` 用 raw `falseKeepSeconds`），不得合并成一个数；(f) 若某族数值无法从缓存派生，判 `not_computable` 并具名缺什么，不得用另一族替代。
- [ ] 对账命令退出 0，写出 `evidence/cascade/metric-caliber-alignment.json`；断言 `newInferenceCalls = 0`。
- [ ] 报告给出**权威口径裁定**：`priority` 为唯一权威、`pilot-metrics@1` 降级为诊断列；并给出「权威口径下受影响的已落地陈述」逐条清单，至少覆盖 `gap-miss-first-operating-point` 的 `pilotLeakage` 行与任何基于 `targetKeptSeconds` / `falseKeepSeconds` 的臂间比较；每条写「原陈述 → 权威口径下读数 → 是否翻转」。
- [ ] 报告给出逐记录 × 逐臂的对账表（两族数值、差值、归因），并显式声明 B0/B1 的分歧是否被证实、B2 的一致是否成立。
- [ ] checker `check-metric-caliber-alignment.mjs` 退出 0；对四类篡改非零拒绝：声称 B0 两族一致、把两族泄漏合并成一个数、漏掉某条记录、把 `unattributed` 的分歧改写成具体归因。
- [ ] **不改动断言**：`git diff --exit-code develop -- evidence/cascade/miss-forgiveness-caliber.json evidence/cascade/turn-taking-wrong-person.json evidence/cascade/miss-first-operating-point.json` 退出 0（三份报告字节不变）。
- [ ] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告合入 develop，给出**唯一权威口径**（`priority`），列出在它之下需要修正或撤回的已落地陈述（逐条：原陈述 → 新读数 → 是否翻转），并给出两族分歧的逐样本归因。

只写"两族定义不同所以数值不同"不算落地；没有列出受影响的陈述不算落地；把两族数值混成一个数不算落地。

本报告不改变任何已 done 任务的勾选；若某条已落地陈述被判定需要修正，由 owner 决定是另立任务还是在原任务上补记录，本任务只负责把它点出来。

## Touches

- `tools/experiments/cascade/metric-caliber-alignment.mjs` (new)
- `tools/experiments/cascade/check-metric-caliber-alignment.mjs` (new)
- `test/metric-caliber-alignment.test.ts` (new)
- `docs/experiments/metric-caliber-alignment.md` (new)
- `evidence/cascade/metric-caliber-alignment.json` (new)
- `tasks/gap-metric-caliber-alignment.md`
