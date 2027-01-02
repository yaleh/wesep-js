---
id: gap-target-decision-per-window-self-enrollment
title: P0-1+P0-3：目标判决改逐窗打分 + 录音内自注册（零推理，用缓存嵌入）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

B2 的目标判决是「匿名聚类 → **簇级** targetScore → 全局阈值 0.3」。实测失败形态（`long-target-overlay-probe`）：重叠段内 `score < 0.3` ⇒ `keep=false` ⇒ **样本被静音**，12 条 zh 记录里 3 条 `modelCalls=0`（分离器一次没被调用），重叠内交付仅 48%；同批 B0 交付 97%。

文献侧对应两条独立修正（**本任务只做零推理验证**）：

- **P0-1 去掉簇级放大**：窗口分数改用**该窗自身嵌入与目标嵌入的余弦**，再做时间中值滤波；不再用"所属簇质心"的分数。依据：TS-VAD 明确指出聚类在重叠上失效（arXiv:2005.07272、2210.16127）。
- **P0-3 录音内自注册**：先粗聚类，选与外部注册最一致的簇作为"录音内目标嵌入"，再用它打分（等价 Online TS-VAD 的一次迭代，arXiv:2207.05920；PET-TSVAD 2309.12521 针对 profile 误差）。依据：我们的 oracle 实测同录音注册 +9.96 dB vs 外部中文 +8.36/+9.78 dB vs 英文档案 −4.85 dB。

**本任务零推理**：全部用已缓存窗口嵌入离线复算。

素材（已核实存在且含 `embedding` 字段）：

- `/home/yale/.local/share/wesep-continuous-private/activity-gate-rejection-20270101-run1/calibration-inference.json` —— 7 条记录，含 4 条 `overlap-snr-*`（calibration 版）与 `p0-target-montage`、`p1-nontarget-montage`
- `/home/yale/.local/share/wesep-continuous-private/activity-gate-three-arm-20261231-44f4d19/heldout-inference.json` —— 13 条记录，含 4 条 `overlap-snr-*`（heldout 版）

**边界**：长目标池（`/.quay/long-target-pool/` 的 16 条）**不在本任务范围**——探针未保存窗口嵌入，纳入它会引入推理；那部分由 `gap-target-decision-output-domain-separation` 覆盖。

## Plan

1. 红先行 `test/target-decision-offline.test.ts`，六个具名子测：(a) 逐窗余弦 + 中值滤波在构造 fixture 上可复现；(b) 自注册选择器在"目标簇 + 干扰簇"合成嵌入上选对簇；(c) **基线复现**：用现有簇级 + 0.3 阈值重算，必须与既有记录中的 keep 判定逐样本一致；(d) 缺嵌入的记录必须 fail-closed 并命名；(e) 中值滤波对单窗尖峰不敏感、对持续低分敏感；(f) 任何模型输出都不得进入标签（负控）。
2. 新增只读模块，对上述 11 条记录（两批）的每个窗口计算三种打分：
   - `baseline`：簇级 targetScore + 0.3（必须复现现状）
   - `perWindow`：逐窗余弦 + 中值滤波
   - `selfEnroll`：录音内自注册嵌入 + 逐窗余弦
3. 指标（GT 重叠区间内为主）：`overlapTargetRecall`（重叠内目标样本被判为目标的比例）、`overlapFalseReject`、`soloTargetFalseReject`（非重叠目标段被误拒）、以及目标窗 vs 干扰窗的 AUC。
4. 产出 `evidence/cascade/target-decision-offline.json` + `docs/experiments/target-decision-offline.md`，逐记录列出三种打分的读数与判定差异。
5. ⚠️ 不得修改任何钉住文件（`codeBindings()` 18 文件 + reader map 20 文件），不得改写既有报告字节；实现全部落新增文件。

## Acceptance Criteria

- [x] `node --import tsx --test test/target-decision-offline.test.ts` 退出 0，六个具名子测实际执行、0 skip。
- [x] 复算命令退出 0，写出 `evidence/cascade/target-decision-offline.json`，并断言 `newInferenceCalls = 0`。
- [x] **基线复现（按记录分两种模式，报告须逐条标明）**：
  - **heldout 4 条 `overlap-snr-*`**：`baseline` 判定必须与**历史保存的** `kept` / `unknown` 区间逐样本一致。权威载体内已核实存在 —— `/home/yale/.local/share/wesep-continuous-private/activity-gate-three-arm-20261231-44f4d19/heldout-scores.json` 的 `primary[]`，每条的 `arms.diarization.kept` 与 `.unknown`（例：`overlap-snr--5` → `kept [[2.1, 3.4]]`）。必须记录该文件的 SHA-256 与该条记录的 `clustering` 字段指纹；不一致即 fail，不允许"近似"。
  - **calibration 4 条 `overlap-snr-*`**：已核实**不存在**保存的历史判定（`activity-gate-rejection-20270101-run1/` 只有 `calibration-inference.json` 与 `invocation.json`）。这 4 条允许用作基线的是**冻结参考实现复算**（frozen-reference recompute），但必须：① 记录所用实现字节的 SHA-256 与 `policy-lock`/`invocation` 的 SHA；② 在报告中逐条标为 `frozen-recompute`，**不得**表述为历史证据；③ checker 必须从同一批嵌入与该实现独立重算并逐样本比对。
- [x] 报告对 8 条 `overlap-snr-*`（calibration + heldout）逐条给出三种打分的 `overlapTargetRecall`、`soloTargetFalseReject`、AUC；并给出总体对照表。
- [x] 报告显式结论：`perWindow` 与 `selfEnroll` 是否在**不增加 soloTargetFalseReject**（容差 ≤2 个百分点）的前提下提高 `overlapTargetRecall`；不满足就写 `no_go`，并明确"不进入 P0-2"。
- [x] `node tools/experiments/cascade/check-target-decision-offline.mjs --report evidence/cascade/target-decision-offline.json` 退出 0；把 baseline 读数篡改成"已经有效"的 fixture 必须非零拒绝。
- [x] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告合入 develop，并给出**可执行的下一步判定**：若两种新打分任一显著优于基线且不伤单人段，则明确写出进入 P0-2 的触发条件与推荐打分；若否，写 `no_go` 并说明"B2 的判决单元需要换成训练过的 personal VAD/TS-VAD，而不是改打分方式"。两种结果都必须保留全部逐记录读数。

## Touches

- `tools/experiments/cascade/target-decision-offline.mjs` (new)
- `tools/experiments/cascade/run-target-decision-offline.mjs` (new)
- `tools/experiments/cascade/check-target-decision-offline.mjs` (new)
- `test/target-decision-offline.test.ts` (new)
- `docs/experiments/target-decision-offline.md` (new)
- `evidence/cascade/target-decision-offline.json` (new)
- `tasks/gap-target-decision-per-window-self-enrollment.md`

## Verification

以下执行证据由 implementation coordinator 提供；本次 Provider ABI 更新未重跑测试、复算或推理。已只读核对任务 worktree 的实验报告与其历史证据边界及 no_go 结论一致。

- 实现提交：任务分支 commit `52a414d`；隔离 worktree `/data/home/yale/work/wesep-js/.claude/worktrees/gap-target-decision-per-window-self-enrollment`。报告和实现仍仅提交于任务分支，未合入 develop；不声称 DoD 的集成条件已满足。
- `node tools/experiments/cascade/run-target-decision-offline.mjs`：exit 0；11 records；写出 `evidence/cascade/target-decision-offline.json`；`newInferenceCalls=0`。
- `node --import tsx --test test/target-decision-offline.test.ts`：exit 0；tests 7 / pass 7 / skip 0，覆盖 Plan 六个具名机制及 scope-and-privacy。
- `npm run typecheck`：exit 0。
- `node tools/experiments/cascade/check-target-decision-offline.mjs --report evidence/cascade/target-decision-offline.json`：exit 0，但 `baselineHistoricalComplete=false`。此成功只证明报告忠实且可重算，不等于任务整体验收通过，也不满足 AC3。
- standalone scope-and-privacy：exit 0；tests 1 / skip 0。
- 历史 keep/unknown 逐样本比对仅覆盖 5 条 heldout 记录：478400 samples / mismatch 0。全部 11 条与参考实现重新计算的判定比对为 11830400 samples / mismatch 0；这是 reference recomputation，不是历史证据，不得替代历史判定复现。
- 六条 calibration 的历史 keep/unknown artifacts 缺失；上游 rejection run 在 0/18 feasible 后、写出 scores/lock 前停止。独立只读搜索确认没有保存的 calibration 判定。保留 AC3 原文且不勾选，不以新生成判定或参考实现复算冒充历史证据。
- 总体 `overlapTargetRecall`（baseline / perWindow / selfEnroll）：0.8515372168284789 / 0.6116504854368932 / 0.8377831715210357。
- 总体 `soloTargetFalseReject`（baseline / perWindow / selfEnroll）：0.16023552994237034 / 0.18140816837885243 / 0.2465547481834127。结论：`no_go`，不进入 P0-2；B2 的判决单元需要换成训练过的 personal VAD/TS-VAD，而不是改打分方式。报告保留全部逐记录读数。
- 两个实际 CLI 负控 fixture 为公开脱敏临时文件，仅位于任务 worktree：`coherent-baseline-effective` 同时改 counts、ratios、aggregates 并重新哈希，`assertReport` 接受，但 checker exit 1，`CAUSE=target-decision-offline-report-rederivation`；`invented-historical-parity` checker exit 1，`CAUSE=target-decision-offline-baseline-evidence`。
- 既有源码/报告哈希快照 before == after：files 170；sha256 `6f9d8c2110fc708892743f322185576972ac2300f5f01582ce146bb098733854`。
- iterative `--verify-run`：not-evaluated，reason `no-scoped-command-declared`；`--verify-rerun`：not-evaluated，reason `verify-state-missing`。两项均不计作通过的测试。
- 按 worker contract 未运行 full suite / fan-in。本次只更新指定 AC 勾选与验证记录，status 保持 ready；不完成任务，不提前停泊。
- coordinator 后续核实：`git merge --no-edit develop` 已完成，任务分支 merge commit `8decf9c`；仅合入兄弟任务元数据，实现未改变，implementation commit 仍为 `52a414d`。这是 develop 合入任务分支，不是报告或实现合入 develop。
- required registry `--check`：exit 1，known-sample `supervisor-bus-identity.sh` 缺失；wesep-js 不含 `plugin/scripts` universe。已在本任务 worktree 自有 scratch 中、由 pristine `git archive develop` 导出的副本上复现相同 exit 1，属于 baseline 工具不兼容而非本任务引入。未添加 plugin stub、未修补或豁免此工具。
- registry `--check-delta develop`：exit 3，NOT-EVALUATED，原因 no `plugin/scripts` universe；不是通过。`--scan` 原始读数：0 bare references / 42 carriers / universe 0；known-sample 0 hits，谓词无效，不能冒充有效的零引用验收。
- anti-drift（`--task gap-target-decision-per-window-self-enrollment --worktree /data/home/yale/work/wesep-js/.claude/worktrees/gap-target-decision-per-window-self-enrollment --merge-target develop`）：exit 0，ANTI-DRIFT OK；6 actual files / all 7 Touches。未运行 full suite 或 fan-in；status 仍保持 ready，等待另行请求才进行停泊状态变更。
- coordinator 最终实现跟进：commit `16ec83e`；legacy reference recompute 在 scoring 前排除非 core rows，并在调用 legacy 实现前验证每条所选记录；在既有具名测试内增加 weighted AUC tie / absent-class 断言。
- 最终复验（coordinator 提供）：专用七项测试全部执行，pass 7 / skip 0；`npm run typecheck` exit 0；runner exit 0；checker exit 0；指标保持上述原读数，历史 calibration 判定证据仍缺失，AC3 不变且未勾选。
- repeat runner 证明报告逐字节一致：`evidence/cascade/target-decision-offline.json` SHA256 `ccdf046d416f93d4d0e4e7a155786ed4ccbf20341d0a4b5bcfb0519db3718e10`。
- 前两次 ABI 写入已通过 merge commit `e014c92` 合入任务 worktree；dark-axis check exit 0，state `DISCLAIMED`，line 79；anti-drift exit 0，6 files / all Touches。以上行号为该次检查时的 worktree 快照，不冒充本次追加后的行号。
- coordinator 已另行请求最终停泊：正文验证写入并读回后，以独立 status-only CAS `expectedStatus=ready` 转为 `needs-human`，原因是 AC3 所需真实历史证据不可用、须 owner 裁定；先前保持 ready 的记录保留为事务历史。不完成任务、不豁免、不改 AC 原文，不添加 driver-owned Blocker；Needs-Human 保持末节。实现和报告尚未合入 develop，full suite / fan-in 未运行，不声称 DoD 集成通过。

## ADR-007

该轴仍暗,理由:本任务只做缓存嵌入打分复算，未运行 ArchGuard 的 L_D/L_G 结构测量；测试通过和模型效果读数不冒充架构轴。

## Needs-Human

- 阻碍原因：Need owner adjudication of absent calibration historical decisions required by AC3。六条 calibration 缺失真正保存的历史 keep/unknown 判定，执行者不得以冻结参考实现复算替代历史证据。
- 保留原始 AC3 原文与未勾选状态，不添加外部等待豁免，不削弱范围或验收要求。
- 可选裁定：提供真正保存的历史 artifact；或由 owner 明确重新制定契约，允许 frozen-reference recomputation。在明确重新授权之前不修改 AC。
- 本任务无需且不允许进一步推理。
- 报告与实现仍在任务分支提交，未合并；DoD 集成条件未宣称完成。当前仅记录待裁定事项，status 保持 ready；待 premerge gates 完成后，由 coordinator 另行请求独立 CAS needs-human 状态变更。

## Blocker

**2027-01-02T02:00:51.903Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 6/7，剩余未勾 1）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：4013a37a-d28e-4df9-9e67-d614e07fb379

## Author amendment — AC3 按记录拆分（任务作者，2027-01-02）

原 AC3 要求"与历史保存的 keep/unknown 逐样本一致"，但核实后发现：**heldout 4 条有历史判定，calibration 4 条没有**。原 AC 对后者不可满足，属作者缺陷。修正为两种模式并存，且必须在报告中逐条标明：

- **historical**：heldout 4 条，权威载体 `activity-gate-three-arm-20261231-44f4d19/heldout-scores.json` → `primary[<record>].arms.diarization.{kept,unknown}`，例 `overlap-snr--5` 的 `kept = [[2.1, 3.4]]`。必须绑定该文件 SHA-256 并与 `clustering` 字段交叉核对。
- **frozen-recompute**：calibration 4 条无历史判定，允许用冻结参考实现复算作基线，但须绑定实现字节 SHA-256 + `policy-lock`/`invocation` SHA，**并明确标注不是历史证据**；checker 须从同一嵌入独立重算逐样本比对。

**不变**：仍零推理、仍要求 `newInferenceCalls = 0`、仍不勾选任何 AC、不削弱"不许近似"的要求（历史模式仍逐样本严格；复算模式由 checker 独立重算校验）。**不把这 4 条 calibration 记录从比较中删除**——它们照样参与三种打分对照，只是基线来源不同且被标注。

## Evidence — 2027-01-02 revised AC3 verification

以下为 parent / implementation coordinator 本轮实际执行并提供的证据，代码已提交 `32e58d6`；本次 Provider ABI 更新仅记录这些执行结果，未自行运行代码、测试、复算或推理。写前已重读任务，确认 status 为 ready 且 AC3 为作者已修订的双模式条款；仅将 AC3 勾选，保留其他 ticks、AC 原文/范围、Touches、作者 amendment、旧 Verification、Needs-Human 及 driver-owned Blocker 原文。

- 红先行：新增 clustering 严格比对及逐记录 baselineSource 断言后，专用测试先红 2（missing expected exception 与 baselineSource.mode undefined）；修复后同一 7 个具名测试 pass 7 / fail 0 / skip 0，scope-and-privacy 实际通过。
- runner exit 0：11 records，`newInferenceCalls=0`。连续两次生成报告完整文件 SHA256 均为 `1a3a8cd9eab00683a1f88db154f11aba8513f60be7aa42b1211f22566d1371a2`。
- 修订 AC3 的 8 条 overlap 记录逐条验证：4 条 calibration 每条 `baselineSource.mode=frozen-recompute`、`isHistoricalEvidence=false`，keep/unknown 与冻结 applyPolicy 比对每条 1008000 samples / mismatch 0；4 条 heldout 每条 `baselineSource.mode=historical`，历史 keep/unknown 比对每条 80000 samples / mismatch 0，并严格比较整个 `arms.diarization.clustering`（assignments / clusters / threshold）后记录指纹。
- 冻结参考实现 `tools/experiments/continuous/activity-policy.mjs` 整文件 SHA256：`894e17f4690f677ca6f24b8c25ecc929c27b177cfa3d8db06ab4efd3d1c7111f`。
- calibration invocation SHA256：`addf0d8bde1cdf7ecb703b9dd9c2eaf83cbf58f479b25c2d3ded23d186831478`。
- heldout-scores.json SHA256：`9bcf32d824e011bf2b72e172beae71896a35dfc22f083b061c0e75e56139244e`；policy-lock SHA256：`031b940c38d302b8bafe2345f5e084cf62ae9e0ed43523c43e67ad1fc7954a90`。
- 每条 source 对应绑定均存于公共 JSON；calibration 无锁时使用 invocation，`lock=null`，不伪造锁。`baselineHistoricalComplete=false` 仍保留，仅表示 6 条 calibration 无历史判定，不再表示修订 AC3 失败；frozen-recompute 明确不是历史证据。
- 全 11 条 reference compare：11830400 samples / mismatch 0；5 条 heldout 历史 compare：478400 samples / mismatch 0。
- `preservedBefore=preservedAfter`，files 170，SHA256 `6f9d8c2110fc708892743f322185576972ac2300f5f01582ce146bb098733854`；未修改任何旧源码/报告。
- checker 真实 CLI exit 0；`npm run typecheck` exit 0。既有 6 项 AC 已由 parent 逐项复跑/核对。
- 4 个临时公开脱敏 fixture：`historical-clustering-fingerprint`、`coherent-frozen-implementation-binding`、`coherent-historical-file-binding`、`coherent-baseline-effective`；均在自有 worktree 的 `.quay` 下创建并在用毕删除。每个 fixture 都连同 selfhash 重算，`assertReport` 接受，但 CLI checker 均 exit 1，`CAUSE=target-decision-offline-report-rederivation`；不是仅测试自哈希。
- 作者 amendment 与上述双模式实证已解除旧 Verification / Needs-Human 中针对原 AC3「calibration 缺失历史判定，因此不可勾选」的阻碍；旧段落和 driver-owned Blocker 保留作历史，不删除或自行改写。没有把 calibration 复算冒充历史证据，也没有更改本轮执行时的 AC 原文或范围。
- 实验指标不变，仍为 `no_go`、不进入 P0-2；AC 验证通过不等于模型效果改善。
- iterative verify-run：not-evaluated / `no-scoped-command-declared`；verify-rerun：not-evaluated / `verify-state-missing`；均不计作通过。
- registry `--check`：exit 1，known-sample 缺失；develop 也无 `plugin/scripts/quay-deliver.ts`，既有记录已在 pristine develop archive 复现，属非 quay 仓工具不适用，不计通过、不补 stub。anti-drift：exit 0，6 actual files / all 7 Touches；dark-axis checker：exit 0 / `DISCLAIMED`，原 ADR-007 行首声明保持不变。
- 独立 fresh-context 审计仍在运行，本次不宣称其通过；parent 收齐结果后才退出交 driver。完整 suite / fan-in / DoD 集成留给 driver，不声称实现或报告已合入 develop，不声称 DoD 集成已通过。本次为 body-only 更新，status 保持 ready，不完成、不停泊任务。
- 后续独立 fresh-context 审计完成（coordinator 提供）：对 clean HEAD `32e58d6` 作 bounded audit，未发现 actionable correctness defects；独立逐样本读数为 heldout 4 条合计 320000 samples / mismatch 0、calibration 4 条合计 4032000 samples / mismatch 0，严格 clustering / hash 匹配；checker exit 0，7 tests / pass 7 / fail 0 / skip 0，typecheck exit 0。其内存负控 4 类在 selfhash / 结构校验后均被 checker `main()` return 1 拒绝。审计未做 full suite、推理、缓存写入或发布。本条更新前条「审计仍在运行」的时间状态；旧 Needs-Human 已由作者契约修订与实证解除，仅作历史保留，不宣称 DoD 集成完成；status 仍保持 ready。
