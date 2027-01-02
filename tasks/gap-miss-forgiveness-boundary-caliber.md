---
id: gap-miss-forgiveness-boundary-caliber
title: 主判据宽恕集合口径修正：区分「首尾宽恕」与「段内漏听」，双口径并列（零新推理）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

### 发现：主判据口径与 owner 原话不一致（位置约束在转写时丢失）

已落地任务 `gap-target-miss-priority-metric`（done，11/11）的主判据 `missedTargetSeconds` 按「整段合计最多宽恕 1 s、**位置无关**」实现。owner 的原话是「接受连续语音**首尾**不到 1 s 的损失」「边界容忍按整段合计最多丢 1 s」——宽恕集合本应只覆盖连续段的首尾。本任务的 AC 文本把它转写成「整段合计最多 1 s 宽恕」，`首尾`二字丢失。**这是作者转写错误，不是实现违背 AC**：实现 ⟷ 文档 ⟷ AC 三处完全一致。

三处一致读数的原文位置：

- 代码 `tools/experiments/cascade/turn-taking-wrong-person.mjs:167-173`：`const forgivenSamples = Math.min(missedSamples, RATE);`，其中 `missedSamples` 为该连续段**全部**漏样本（含内部洞），`RATE = 16000`。
- 文档 `docs/experiments/turn-taking-wrong-person.md:79-81`：「count *all* missing target samples, **including interior holes**, then forgive min(missing,16000) samples **once for the whole run**」。
- 契约 `longPool.contract`：`allowanceSamplesPerRun: 16000`。

### 影响（已实测量化，非估计）

长目标池 `evidence/cascade/turn-taking-wrong-person.json` 的 `longPool`：586.02 s、16 文件、每臂 **146** 个目标连续段。

| 臂 | 完全未漏 | 有漏但 ≤1 s（现口径记 0） | >1 s | counted | forgiven |
|---|---|---|---|---|---|
| B0 | 31 | **89** | 26 | 21.82 s | 49.82 s |
| B2 | 60 | **72** | 14 | 17.44 s | 24.86 s |

即 B0 有 61%（89/146）、B2 有 49%（72/146）的连续段属于「有漏但被判 0」。**这不证明这些漏都在段中部**——段级聚合不含洞的位置；0.52 s 的洞可能在首尾（按 owner 原话应当宽恕），也可能在中部（不应当宽恕）。本任务就是把这件事测出来，而不是先断言。

### 本任务做什么

复用已 hash 校验的 306 个 model-block + 32 个完整输出 WAV（**零新推理**），对每个目标连续段重算两套口径并并列给出：

- `wholeRunForgiveness`（现行）：`min(missTotal, 1 s)`，位置无关。
- `boundaryOnlyForgiveness`（owner 原话）：只宽恕「距该段 target-active 支撑的首端或尾端 1 s 内」的漏，且每段宽恕总量仍以 1 s 封顶；余下计入 `interiorMissSeconds`。

**预注册的单调性（单边，不强于事实）**：`newCountedMiss ≥ oldCountedMiss` 必须成立；**两者可以相等**。不得把「必然上升」写成结论，也不得在两者相等时声称口径修正带来了收益。

### 预注册定义（看结果前冻结）

1. 时间轴单位：目标连续段内 **target-active 支撑**的样本序（不是墙钟）。段内 ≤0.5 s 停顿既不计交付也不计漏，沿用 `longPool.contract.run` 的既有约定。
2. 首端宽恕集合 = 从该段第一个 target-active 样本起、向后 1 s 内的漏样本；尾端同理向前 1 s。
3. 每段宽恕上限 = `min(首端宽恕 + 尾端宽恕, 1 s)`；超出部分计入 `interiorMissSeconds`。
4. `interiorMissSeconds + boundaryMissSeconds` 必须穷尽 `missedTargetSeconds`（和相等，样本级误差为 0）。

### 复用与不改动

- **不修改** `tools/experiments/cascade/turn-taking-wrong-person.mjs`、`evidence/cascade/turn-taking-wrong-person.json`、`docs/experiments/turn-taking-wrong-person.md` 的任何一个字节；本任务产出**新**报告，双口径并列，旧报告原样保留。
- 新模块重新提取连续段，但必须与已落地报告的 `longPool.records[].targetRuns[]` **292 段逐段逐字段精确相等**（`startSample`/`endSample`/`targetSamples`/`missedSamples`/`forgivenSamples` 全部相等）。任一不等即 fail——这是防止「另写一套定义偷换口径」的硬约束。

<!-- dedup-ref -->
前作 `gap-target-miss-priority-metric`（done）承载了该主判据的实现与落地，本任务只修正其宽恕集合的位置语义并双口径并列，不重做其推理回评（零新推理）、不改写其报告、不继承其勾选。

### 非目标

- 不判定任何门（输出域门、拒绝门）的收益；不改变 B0/B2 的排序结论，只报告排序在新口径下是否仍成立。
- 不改动任何已 done 任务的勾选或状态；若新口径下排序翻转，由 owner 另行裁定以哪套为准。
- 不新增推理、不上传音频、不训练。

## Acceptance Criteria

- [ ] `node --import tsx --test test/miss-forgiveness-caliber.test.ts` 退出 0，**六个具名子测**实际执行、0 skip：(a) 段中部 0.5 s 洞 → 新口径计 0.5 s、旧口径计 0；(b) 首 0.5 s + 尾 0.5 s → 新口径计 0（合计未超 1 s 封顶）；(c) 首 0.8 s + 尾 0.8 s → 新口径计 0.6 s（封顶生效）；(d) 完全未漏 → 两口径均 0；(e) 逐段 `newCountedMiss ≥ oldCountedMiss` 单边成立（允许相等）；(f) 段内 ≤0.5 s 停顿不移动首尾宽恕集合、不计交付也不计漏。
- [ ] 复算命令退出 0，写出 `evidence/cascade/miss-forgiveness-caliber.json`，断言 `newInferenceCalls = 0`，并对 306 个 block + 32 个完整输出 WAV 逐文件核 `outputSha256` 与 `evidence/cascade/long-target-probe.json` 一致（32/32 记录级一致，任一不一致即 fail）。
- [ ] **段级一致性**：复算提取的目标连续段与 `evidence/cascade/turn-taking-wrong-person.json` 的 `longPool.records[].targetRuns[]` **292 段逐段逐字段相等**（startSample/endSample/targetSamples/missedSamples/forgivenSamples）；报告列出不相等条目数（必须为 0）。
- [ ] 报告对 B0/B2 各给出两套口径的 `missedTargetSeconds`、`interiorMissSeconds`、`boundaryMissSeconds`，并按三档分桶（≥20 s / 8–12 s / <8 s）与总体并列；同时给出「内部漏 > 0 的连续段数」与每段内部漏秒数的分布。
- [ ] 报告显式回答：新口径下 B2 是否仍优于 B0（差值及符号），并声明旧口径的 4.38 s 差值在新口径下是维持、扩大还是翻转——不得只给新数字而不给该对比。
- [ ] checker `check-miss-forgiveness-caliber.mjs` 退出 0；对三类篡改非零拒绝：把新口径数值改小、把 `interiorMissSeconds` 记成 0、删掉某个 bucket 或某条 record。
- [ ] **不改动断言**：`git diff --exit-code develop -- tools/experiments/cascade/turn-taking-wrong-person.mjs evidence/cascade/turn-taking-wrong-person.json docs/experiments/turn-taking-wrong-person.md` 退出 0（三个文件字节不变）。
- [ ] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告合入 develop，读者能在同一张表里看到 **B0/B2 × 两套宽恕口径** 的 `missedTargetSeconds` / `interiorMissSeconds` / `boundaryMissSeconds`，并据此判断「此前 claimed 的低漏秒里有多少来自段中部漏听」。只给新口径数字、不给新旧对比、或缺段级一致性断言不算落地。

同时必须写明：本报告不改变已 done 任务 `gap-target-miss-priority-metric` 的任何勾选与结论；若新口径下排序翻转，由 owner 另行裁定以哪套为准，本任务不代为选择。

## Touches

- `tools/experiments/cascade/miss-forgiveness-caliber.mjs` (new)
- `tools/experiments/cascade/check-miss-forgiveness-caliber.mjs` (new)
- `test/miss-forgiveness-caliber.test.ts` (new)
- `docs/experiments/miss-forgiveness-caliber.md` (new)
- `evidence/cascade/miss-forgiveness-caliber.json` (new)
- `tasks/gap-miss-forgiveness-boundary-caliber.md`
