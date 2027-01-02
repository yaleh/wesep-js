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

- [x] `node --import tsx --test test/miss-forgiveness-caliber.test.ts` 退出 0，**六个具名子测**实际执行、0 skip：(a) 段中部 0.5 s 洞 → 新口径计 0.5 s、旧口径计 0；(b) 首 0.5 s + 尾 0.5 s → 新口径计 0（合计未超 1 s 封顶）；(c) 首 0.8 s + 尾 0.8 s → 新口径计 0.6 s（封顶生效）；(d) 完全未漏 → 两口径均 0；(e) 逐段 `newCountedMiss ≥ oldCountedMiss` 单边成立（允许相等）；(f) 段内 ≤0.5 s 停顿不移动首尾宽恕集合、不计交付也不计漏。
- [x] 复算命令退出 0，写出 `evidence/cascade/miss-forgiveness-caliber.json`，断言 `newInferenceCalls = 0`，并对 306 个 block + 32 个完整输出 WAV 逐文件核 `outputSha256` 与 `evidence/cascade/long-target-probe.json` 一致（32/32 记录级一致，任一不一致即 fail）。
- [x] **段级一致性**：复算提取的目标连续段与 `evidence/cascade/turn-taking-wrong-person.json` 的 `longPool.records[].targetRuns[]` **292 段逐段逐字段相等**（startSample/endSample/targetSamples/missedSamples/forgivenSamples）；报告列出不相等条目数（必须为 0）。
- [x] 报告对 B0/B2 各给出两套口径的 `missedTargetSeconds`、`interiorMissSeconds`、`boundaryMissSeconds`，并按三档分桶（≥20 s / 8–12 s / <8 s）与总体并列；同时给出「内部漏 > 0 的连续段数」与每段内部漏秒数的分布。
- [x] 报告显式回答：新口径下 B2 是否仍优于 B0（差值及符号），并声明旧口径的 4.38 s 差值在新口径下是维持、扩大还是翻转——不得只给新数字而不给该对比。
- [x] checker `check-miss-forgiveness-caliber.mjs` 退出 0；对三类篡改非零拒绝：把新口径数值改小、把 `interiorMissSeconds` 记成 0、删掉某个 bucket 或某条 record。
- [x] **不改动断言**：`git diff --exit-code develop -- tools/experiments/cascade/turn-taking-wrong-person.mjs evidence/cascade/turn-taking-wrong-person.json docs/experiments/turn-taking-wrong-person.md` 退出 0（三个文件字节不变）。
- [x] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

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

## Implementation and Evidence

### 来源、实现版本与落地边界

以下为 parent/coordinator 提供的逐项实跑证据，ABI 记录者未自行运行代码或重放私有媒体。实现位于任务隔离 worktree，分支 `task/gap-miss-forgiveness-boundary-caliber`；最新实现提交 `564f7fc`，初始登记 `9620f86`，显式任务口径修正的预注册/control 提交 `575ed8a`。公开交付物仅为 Touches 所列的五个实现/测试/文档/报告文件，没有新增 Touches。

独立 reviewer 复跑了最终修正测试并确认审计问题已解决，但没有重放私有 canonical 媒体；私有 canonical 缓存重放由 parent 执行。下列 AC 勾选只记录各项已有验证，不宣称报告已合入 develop，不宣称 DoD 的集成条件已满足，不宣称任务 done。full suite、fan-in、done 仍由 worker-driver 负责；parent 将在任务勾选传播后再次执行最终 merge/scans。

### 逐项 AC 证据

1. AC1：`node --import tsx --test test/miss-forgiveness-caliber.test.ts` exit 0，9/9 pass、0 skip；六个必需具名用例均实际执行：精确 0.5 s 段中洞、首尾各 0.5 s、首尾各 0.8 s、无漏、逐段单调性、0.4/0.5 s 停顿排除。首尾各 0.8 s 时依任务定义将封顶溢出的 0.6 s 计入 INTERIOR，boundary 为 0。独立 reviewer 在最终修正文件上重新执行，亦为 9/9、exit 0。
2. AC2：`node tools/experiments/cascade/miss-forgiveness-caliber.mjs` exit 0，写出声明的报告，`newInferenceCalls = 0`。逐文件核验 306 个缓存 block SHA、32 个缓存完整 WAV 与 32 个重建完整 WAV SHA，均与 `long-target-probe` 一致，另核验 16 个输入。canonical checker 独立重算执行相同严格缓存重放，exit 0；未使用 public-only fallback。此处私有媒体执行证据来自 parent，不归于独立 reviewer。
3. AC3：`comparedRuns = 292`、`mismatchedEntries = 0`、`sampleError = 0`；与 legacy longPool 的五个指定字段逐段精确一致。
4. AC4：arms/buckets/records 均列出 B0/B2 两套口径及全部三档 bucket，整数样本严格满足 counted `I + B = M`。契约 interior 包含封顶溢出；原始几何 interior/boundary 与 overflow 另列保留。契约 interior 非零段数 B0/B2 为 41/24，几何 interior 为 37/23，两种逐段分布均精确记录。旧 counted 总量 B0/B2 为 21.82/17.44 s，新口径为 29.66/21.22 s。
5. AC5：采用正值 B0−B2，旧差值 4.38 s（70080 samples），新差值 8.44 s（135040 samples）；总体 B2 仍优于 B0，优势扩大 4.06 s（64960 samples）。≥20 s bucket 仍有利于 B0，报告明确披露。未改变旧任务任何状态或结论；若排序翻转，口径选择仍交 owner 裁定，本次总体未翻转。
6. AC6：修正后的实际 canonical checker 正控 exit 0。四份独立变异报告分别降低 new misses、清零 interior、删除 bucket、删除 record，全部 exit 1，`CAUSE=miss-caliber-rederivation`。portable synthetic CLI 负控与正控亦通过。独立审计后增加 Git failure-injection privacy 与 tie-break 回归；reviewer 确认原三项 finding 均已解决。
7. AC7：原文指定的 `git diff --exit-code develop -- tools/experiments/cascade/turn-taking-wrong-person.mjs evidence/cascade/turn-taking-wrong-person.json docs/experiments/turn-taking-wrong-person.md` exit 0；三个文件另与任务起始 Git SHA 比较，亦受保护未变。
8. AC8：`npm run typecheck` exit 0，具名 `scope-and-privacy` 测试通过；新增文件清单检查拒绝敏感媒体和公开绝对路径，未提交新音频、embeddings、逐帧分数或私有定位信息。修正报告字节级复跑相同，SHA-256 为 `cf7f3f40da78d9b6b96d391701fbc8ff3fb4d13aac0a5f3db1d6b40d1d0f0ab2`。

### 流程读数与未满足的外层验证

- required `--verify-run` exit 0，但 `classification=not-evaluated`、`reason=no-scoped-command-declared`；`--verify-rerun` exit 0，但 `state=not-evaluated`、`reason=verify-state-missing`、`fallback=true`。这些不是绿色 scoped 验证证据。
- 任务分支已 merge develop（`4c227cf`）；这不表示任务报告已合入 develop。任务勾选前对已提交实现执行 anti-drift，通过：实际五个文件均在声明的六条 Touches 内。
- required registry `--check` exit 1，为已知样本校准失败：本仓及 develop 均无 `plugin/scripts/quay-deliver.ts`。`--scan` 读数 `universe=0 refs=0 carriers=45`；`--check-delta develop` exit 3、not-evaluated，不记为 pass。未加入无关补丁或 waiver。
- full suite、最终集成、fan-in 与 done 尚由 worker-driver 处理；本次 ABI 更新不执行生命周期操作，也不将未评估或缺失的流程证据写成通过。

### ADR-007 暗轴声明

该轴仍暗,理由:本任务只复算离线指标并核验缓存与字段守恒，未执行 L_D 文档负担或 L_G 架构结构测量，不以测试数或段数冒充暗轴读数。
