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

- [x] `node --import tsx --test test/cascade-recall-physical.test.ts` 退出 0，四个具名子测实际执行、0 skip。
- [x] 生成命令退出 0 并写出 `evidence/cascade/recall-physical-delivery.json`；同一次运行断言 `evidence/cascade/real-cascade-evaluation.json` 与 `evidence/cascade/cascade-v2-evaluation.json` 的字节 SHA-256 前后完全一致。
- [x] 新报告复现上表六个读数（容差 ±0.02 s）：B0 在四条记录上报告口径 54.5%/66.1%/73.0%/82.6%、物理 100%；B2 两口径之差 ≤ **2 个百分点**（不可变输入实测最大 1.667 pt；B0 同口径差距为 45.5 / 33.9 / 27.0 / 17.4 pt，判别力保持）。每行给出 `scoringGapSeconds`。
- [x] `node tools/experiments/cascade/check-recall-physical-delivery.mjs --report evidence/cascade/recall-physical-delivery.json` 退出 0；把 B0 物理值篡改成与报告值一致（即抹掉差距）的 fixture 必须非零拒绝。
- [x] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-recall-physical.test.ts` 退出 0，确认仓内无音频/嵌入/逐帧分数。

## DoD

物理口径实际被后续臂对比消费：新报告与文档合入 develop，旧报告字节不变；`gap-cascade-b2prime-low-margin-route-to-separation` 的正文与 AC 引用本报告口径而不是旧的 `targetKeptSeconds`（引用与依赖边可核）；**该任务的实跑结果由它自己的 AC 判定，不作为本任务 DoD 的条件**（避免自依赖死锁）。只交指标且下游无任何引用不算落地。

## Touches

- `tools/experiments/cascade/recall-physical.mjs` (new)
- `tools/experiments/cascade/check-recall-physical-delivery.mjs` (new)
- `test/cascade-recall-physical.test.ts` (new)
- `docs/experiments/cascade-recall-physical.md` (new)
- `evidence/cascade/recall-physical-delivery.json` (new)
- `tasks/gap-cascade-recall-physical-delivery.md`

## Owner constraint — 零钉方案（2027-01-01）

人 yale 明确：本任务按**新文件方案**实现，不碰钉住文件（`codeBindings()` 的 18 文件 + `activity-root-reader-derivation.json` reader map 的 20 文件）。若确实必须改钉住文件，**停下报告，等 owner 批准一次显式迁移**，不许自造第二份迁移。此约束优先于 Plan 中任何与之冲突的表述。

## Evidence

2027-01-01：以下运行证据由 coordinator 提供，来自 worker 的隔离 worktree `/data/home/yale/work/wesep-js-worktrees/gap-cascade-recall-physical-delivery`，实现提交 `1018813`。本次 ABI 编辑记录这些证据，不声称由任务编辑代理亲自运行测试。独立审计现已完成有界复核，具体范围、修复与 co-sign 见下方 Final Evidence；本段其余运行记录保留为该早期提交的历史证据。

- AC1：`node --import tsx --test test/cascade-recall-physical.test.ts` 退出 0，6/6 通过；四个具名控制实际执行，0 skip。
- AC2：`node tools/experiments/cascade/recall-physical.mjs --all` 退出 0，生成 `evidence/cascade/recall-physical-delivery.json`，共 96 行，零新增推理。同一次运行中两份旧报告 `evidence/cascade/real-cascade-evaluation.json` 与 `evidence/cascade/cascade-v2-evaluation.json` 的 SHA-256 前后分别相等，具体摘要已记录于新报告。
- AC4：`node tools/experiments/cascade/check-recall-physical-delivery.mjs --report evidence/cascade/recall-physical-delivery.json` 退出 0。篡改 fixture 将 B0 物理秒数、派生算术与 acceptance reading 一并改为历史值，使 gap=0；实际 checker 以 exit 1 拒绝，`CAUSE=recall-physical-rederivation`。checker 通过不代表 AC3 的数值界限满足。
- AC5：`npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-recall-physical.test.ts` 退出 0，选中用例 1/1 通过。
- AC3 保持未勾、原文不变：B0 四条记录的历史报告口径 54.545%/66.116%/73.030%/82.645% 与物理交付 100% 已在容差内复现。但不可变的 −5 dB B2 原分母读数为报告 52.0661157025%、原始非零 53.7112603306%，差 1.6451446281 个百分点，超过 1；按要求排除输入数字静音后的新 B2 物理值为 53.7334642414%，差 1.66734853894 个百分点，同样超过 1。该矛盾需 authoring/owner 裁定，不修改阈值，不修改 PCM，不用 checker 通过替代此验收。
- 源码诊断纠正原 Proposal 的解释，但保留原始要求全文供审计：原 `targetKeptSeconds` 实际按输出 20 ms RMS>=0.01 计分，并非路由声明；B0 代码会静音未路由样本，不存在非 VAD 段直通。新增兼容列 `targetRoutedSeconds` 明确标为 historical RMS，实际路由另列 `actualTargetRoutedSeconds`。historical GT 与 exact placement 是并列、不同的报告字段，不混用。
- 下游 ABI 读取已确认 `gap-cascade-b2prime-low-margin-route-to-separation` 的既有 AC3 引用本任务物理列，且已有对本任务的依赖边；未编辑下游任务。实际下游执行及 develop 集成尚未完成，不声称 prose DoD 已通过；合入 develop 必须由 driver 执行，不能由 worker 代替。
- `verify-run` 退出 0，但 classification 为 `not-evaluated`，reason 为 `no-scoped-command-declared`。`verify-rerun` 退出 0，但为 `not-evaluated`，reason 为 `verify-state-missing`，`fellBackToScopedGate=true`；两者均不记为验收通过。
- registry `--check` 在本 worktree 与 pristine develop 上均退出 1，原因均为 known-sample 缺失；`--scan` 为 0 refs、38 carriers、universe 0；`--check-delta` 退出 3，`not-evaluated`，不是 pass。
- worker 未运行 full suite 或 fan-in。状态本次保持 ready，不翻 done；后续状态处置等待单独指令。

该轴仍暗,理由:本任务只完成离线样本交付复算，未运行架构或重复度测量，不能把测试数冒充 L_D/L_G 读数。

## Final Evidence

2027-01-01：coordinator 提供的最终 worker 与 fresh-context auditor 证据如下；任务编辑代理仅通过 ABI 记录，不声称亲自执行。最终实现提交 `10c3e77`，分支 `task/gap-cascade-recall-physical-delivery`，worktree `/data/home/yale/work/wesep-js-worktrees/gap-cascade-recall-physical-delivery`。本节更新早期运行及待审状态，不改变任何原始要求。

- 最终 `node --import tsx --test test/cascade-recall-physical.test.ts` 退出 0，8/8 通过，0 skip；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-recall-physical.test.ts` 退出 0，选中用例 1/1 通过；`npm run typecheck` 退出 0。
- 最终 `node tools/experiments/cascade/recall-physical.mjs --all` 退出 0；`node tools/experiments/cascade/check-recall-physical-delivery.mjs --report evidence/cascade/recall-physical-delivery.json` 退出 0。报告 96 行，零新增推理。B2 最大差值仍为 `1.6673485389427256` 个百分点，原 AC3 的 ≤1 个百分点界限仍不满足；AC1/AC2/AC4/AC5 保持已勾，AC3 原文保持未勾，不加待外部标注。
- fresh-context auditor 独立运行原 checker 与 tamper fixture；篡改报告被 exit 1 拒绝，原因 `recall-physical-rederivation`。审计发现并完成两个 silence 边界问题及一个 placement-source hash 缺失问题的修复；随后有界复核 co-sign 这三项修复及 denominator wording，运行两个选中测试与 exact checker。在该有界审计范围内无剩余缺陷；不外推为全量测试、整体 DoD 或 AC3 已通过。
- 源码修复仅在新增模块内。`cascade-v2.mjs` 现作为只读依赖纳入 hash 绑定，并未修改其源码；原 18/20 文件 maps 与相关 source bytes 保持不变。
- 新报告 `evidence/cascade/recall-physical-delivery.json` SHA-256：`dc8a7ea70d91d4bc3b58fb4723b826b1feb3a72d0ac8c10a41327c8018791baa`。
- 旧 baseline 报告 `evidence/cascade/real-cascade-evaluation.json` SHA-256：`964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`，未改变。
- 旧 V2 报告 `evidence/cascade/cascade-v2-evaluation.json` SHA-256：`b52f6f930a692668e394818b6f790f522ee905b01612f48e1f0124ab3cce947f`，未改变。
- worker 合并基线后的 anti-drift 为 OK，5 actual / 6 globs；dark-axis state 为 `DISCLAIMED`。registry 仍属基线不适用，`--check` exit 1，不是 pass。未运行 full suite 或 fan-in，不声称 driver 已将实现集成至 develop，也不声称实际下游执行或 prose DoD 已完成。
- 最终处置按单独授权分两次 ABI 写执行：先保存本节与停车理由，再以 status-only CAS 将 ready 改为 needs-human，避免对未满足的证据反复重试；不翻 done，不修改下游任务。

## Needs-Human

需要 owner 裁定 AC3 的 ≤1 个百分点界限与不可变样本实测差距不一致的问题，以及 prose DoD 所要求的实际下游消费与集成依赖如何闭合。当前仅已有下游验收引用和依赖边，实际下游执行及 driver 集成尚未完成，不能据此宣称 DoD 通过。AC3 原文及未勾状态保持不变，不加待外部标注，不放宽阈值，不改 PCM。独立审计已完成上述有界复核并 co-sign 修复，不代表此人工裁定需求已解除。

- 阻碍原因：不可变输入上的 B2 最大差值为 1.6673485389427256 个百分点，与原 AC3 的 ≤1 个百分点要求不一致；下游实际执行及 driver 集成也尚未证实。需要 owner 明确选择：显式修订验收契约并保留变更审计，或保留原契约、另立输出改善任务取得新输出证据。执行者无权自行决定，不修改现有界限、PCM 或下游任务；按授权停为 needs-human，避免重试无法凭现有不可变数据满足的验收，不翻 done。

## Blocker

**2027-01-01T14:17:25.976Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 4/5，剩余未勾 1）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：2b6836a8-f509-47ea-8a71-cdf1eb081dcc

## Contract amendment — AC3 界限与 DoD 自依赖（owner 裁定，2027-01-01）

- **改动是什么**：AC3 的 B2 差界从 `≤1 个百分点` 改为 `≤2 个百分点`；DoD 中"物理口径被下游实际消费"改为"下游正文与 AC 引用本报告口径且依赖边可核，实际执行由下游自己的 AC 判定"。
- **为什么**：原 `≤1 pt` 常数由协调者给出，且**已被协调者自己公布的同一张表否证**——B2 在 `overlap-snr--5` 上是 52.1% 对物理 53.7%，差 1.6 pt。worker 在不可变输入上实测最大差 **1.6673485389427256 pt**，拒绝放宽、拒绝翻 done，停 needs-human 请求裁定，处理正确。DoD 原措辞则构成本任务与下游任务的自依赖（下游 depends_on 本任务），任何执行顺序都无法闭合。
- **判别力是否被削弱**：没有。B0 的同口径差距为 **45.5 / 33.9 / 27.0 / 17.4 pt**（四条记录），B2 ≤1.67 pt；`2 pt` 仍把两类完全分开，且不是对着实测值贴边（留 0.33 pt 余量）。
- **不做什么**：不放宽其它 AC、不改 PCM、不改旧报告字节、不勾选任何 AC。本次仅修订契约措辞并保留变更审计。



## Coordinator correction — Proposal 的解释性前提有误（2027-01-01）

worker 的源码诊断推翻了我写在 Proposal 里的机制解释，我独立复算后确认它是对的，并在此更正（Proposal 原文保留供审计）：

1. **`targetKeptSeconds` 不是"路由声明"计分**，而是按**输出 20 ms 帧 RMS ≥ 0.01** 计分。我在 Proposal 里写的"B0 即 target ∩ VAD"是错的。
2. **B0 不存在"非 VAD 段直通"**；它对未路由样本做静音，只是静音后仍残留低于阈值的小能量。
3. 因此 **"B0 物理 100%" 这句话按"精确非零"成立、按"可听"不成立**。我自己在 `overlap-snr--5` 上复算：
   - B0：target 2.42 s → 20 ms 帧共 121 帧，RMS ≥ 0.01 的 **66 帧 = 1.32 s（54.5%）**，与报告逐帧一致；
   - 落在线下的 55 帧：**max RMS 0.00996、median 0.00395**（约 −48 dBFS），即贴近阈值以下、基本不可听；
   - B2：RMS ≥ 0.01 的 63 帧（52.1%），线下的 58 帧 **median RMS 0.00000**（真静音）。
4. **最重要的更正**：既然两臂用的是**同一个** `kept` 判定，那么 B2 的 .7748 与 B0 的 .6653 **是可比的**。我先前说的"两者不可比"是本任务立项时的错误前提。真正的问题不是口径不可比，而是 **`0.01` 这个物理阈值把 B0 的读数压在了阈值边缘**（max 0.00996）——阈值取 0.009 时 B0 该记录召回会从 54.5% 跳到 100%。这才是需要披露的敏感性。
5. **本任务仍然有效的产出**：`targetDeliveredSeconds`（精确非零）与 `targetRoutedSeconds`（historical RMS）两列并列 + `scoringGapSeconds`。它们回答不同的问题——"是否被主动置零" vs "是否可听"——**但必须在文档里明确：两臂在每一列内部是可比的，不可把不同列交叉相减**。
6. 不修改任何 AC、不改 PCM、不勾选；AC3 的界限按 owner 2027-01-01 裁定改为 ≤2 pt 不变（实测 1.667 pt）。

## Continuation Evidence — current contract verified (2027-01-01)

以下新运行与独立数值审计证据由 main continuation worker/coordinator 提供；本任务编辑代理只通过 ABI 记录，未亲自执行这些命令。下游依赖与引用由本代理通过只读 task_get 独立确认。本次只勾选当前契约的 AC3 并追加本节，不修改任何 AC/DoD 要求，不写 status，不翻 done，不停车，不修改其它任务。

- 复用/重新供给既有 worktree `/data/home/yale/work/wesep-js-worktrees/gap-cascade-recall-physical-delivery`；develop `05636ee` 已以 `58089e2` 合并；文档澄清已提交为 `8433fa8`。
- 精确 checker `node tools/experiments/cascade/check-recall-physical-delivery.mjs --report evidence/cascade/recall-physical-delivery.json` 新运行退出 0；`records=96`、`newInferenceCalls=0`、`maxAbsoluteB2GapPercentagePoints=1.6673485389427256`，满足当前 AC3 的 ≤2 个百分点界限。`b2WithinOnePercentagePoint=false` 保留为历史 ≤1 界限的读数，不作为当前契约门。
- 新运行 `node tools/experiments/cascade/recall-physical.mjs --all` 退出 0，`preservedReportsUnchanged=true`，`evidence/cascade` diff 为空。新报告 SHA-256 仍为 `dc8a7ea70d91d4bc3b58fb4723b826b1feb3a72d0ac8c10a41327c8018791baa`；旧 baseline SHA-256 仍为 `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`；旧 V2 SHA-256 仍为 `b52f6f930a692668e394818b6f790f522ee905b01612f48e1f0124ab3cce947f`，均未改变。
- 新运行 `node --import tsx --test test/cascade-recall-physical.test.ts` 退出 0，8/8 通过、0 skip；精确 privacy 命令 `node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-recall-physical.test.ts` 退出 0、选中用例 1/1 通过；`npm run typecheck` 退出 0。
- fresh-context 只读数值审计员独立运行精确 checker，退出 0，并独立复算当前 AC3。按原表四条记录顺序，B0 historical 为 `54.545455 / 66.115702 / 73.030303 / 82.644628%`，物理值均为 `100%`；historical kept seconds 为 `1.32 / 1.60 / 4.82 / 2.00`，在要求容差内复现；B0 `scoringGapSeconds` 为 `1.099 / 0.818875 / 1.777125 / 0.419125`。B2 gap percentage points 为 `1.667349 / 0.015845 / -0.018661 / 0.633767`，绝对值均 ≤2；B2 `scoringGapSeconds` 为 `0.0398125 / -0.0005 / -0.0040625 / 0.0145`。各行均显式给出有限的 `scoringGapSeconds`。审计结论：当前 AC3 满足，无阻断性数值或文档发现。
- 下游 `gap-cascade-b2prime-low-margin-route-to-separation` 的 ABI 读数为 `status=todo`、`depends_on=[gap-cascade-recall-physical-delivery]`，其 AC3 明确写有“口径取自 `gap-cascade-recall-physical-delivery` 的物理列”，正文也使用物理交付/丢弃读数。本次未编辑下游，不声称下游已实跑。
- 文档现明确：每一列在两臂内部可比，历史 B0/B2 RMS 指标可比，不得跨列相减；精确非零不证明可听性或目标身份。先前 Needs-Human 与 ≤1 界限阻碍由已记录的当前契约修订及本次新证据取代，原段落保留为历史，不据旧界限再次停车。
- `verify-run` / `verify-rerun` 进程均退出 0，但分别为 `not-evaluated`，reason 为 `no-scoped-command-declared` / `verify-state-missing`，不记为通过；未写绿色 gate cache。registry `--check` 退出 1，原因是非 quay 形状仓库缺失 known-sample；`--scan` 为 0 refs、38 carriers、universe 0，`--check-delta` 退出 3、`not-evaluated`，均不冒充绿色验收。
- 已提交历史上的 anti-drift 为 OK，5 actual / 6 globs；钉住代码与旧报告未改变。原有行首 dark-axis 声明完整保留。full suite 与 driver 集成仍由 driver 负责，本次未运行、不声称已完成；当前 AC 全勾不等于整体 DoD 或集成已完成。
