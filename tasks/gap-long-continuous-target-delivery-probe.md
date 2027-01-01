---
id: gap-long-continuous-target-delivery-probe
title: 长连续目标交付探针：私有池 ≥20 s 素材、0.5 s 间隔分段、只答长目标交付不涉重叠
status: done
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

现有 pilot 的最大**连续**目标段只有 **2.36 s**（17 条记录逐条算过）——因为标签是 20 ms 能量归属区间，一停顿就断。而产品场景是"目标连着说几十秒"。因此现有证据回答不了长连续目标的交付质量，现有 `B2 重叠失败` 的结论也建立在 4 条合成记录 × 0.98 s = **3.92 s 人工重叠**上，与长目标场景无关。

本任务做一个**有界的长连续目标探针**，只回答一个问题：**目标连续说话 20 s 以上时，B0 / B2 各交付多少、丢多少、花多少算力。**

素材（私有池，`/home/yale/.cloudcli/voice-data/`）：**144 条 / 1743 s**，其中 **≥20 s 有 27 条、≥30 s 有 18 条、≥45 s 有 8 条、最长 59.8 s**。

连续段定义（owner 指定）：**能量间隔 > 0.5 s 视为断开**；≤0.5 s 的停顿并入同一段。能量以 20 ms 帧 RMS ≥ 0.01 判定，与既有 `kept` 口径一致。

**范围边界（硬）**：本任务只产出长目标交付读数，**不得得出或引用任何重叠/分离结论**；报告必须含显式的 scope 声明，且不出现 overlap 相关字段。

## Plan

1. 红先行 `test/long-target-probe.test.ts`，五个具名子测：(a) 0.5 s 间隔并入同一段（边界相等）；(b) 0.6 s 间隔断开；(c) 静音整段不计入目标支持；(d) 单文件内多段的最大连续段正确；(e) 交付 = 20 ms 帧 RMS≥0.01 且段内有能量（与 `recall-physical-delivery` 口径一致）。
2. 选材（2027-01-01 修正）：先**按内容 SHA-256 去重**，再按**最长连续段降序**排序（不是文件时长、不是文件 SHA 字典序），**无条件纳入所有连续段 ≥20 s 的文件**，其余按同一顺序累计到 **≤600 s** 为止；输出清单必须落盘可复核（逐条给出时长、内容 SHA-256、最长连续段）。**本任务不设清单审批门**：清单产出后即可进入推理。执行者若判断某文件含他人说话，可自行排除并在报告中写明理由；该判断不构成对 AC 的放宽。
3. 标签口径与披露：池内为 **owner 自述本人录音**；本任务以"整文件归属目标"为前提，任何文件内的他人说话会被误计为目标——该假设必须在报告 limitations 里显式披露，并且**不得用 VAD/SV/聚类输出反推标签**。
4. 新增只读探针模块 + 新 runner 入口，复用既有导出的路由/推理原语计算 B0（VAD 全送）与 B2（现有路由）两臂的：`longestTargetRunSeconds`、`targetSeconds`、`deliveredSeconds`、`droppedSeconds`、`deliveryRate`、`tseDuty`。
5. 一次新推理（本地 ONNX、CPU、单线程，不上传/不付费/不训练），写 `evidence/cascade/long-target-probe.json` + `docs/experiments/long-target-probe.md`；旧报告逐字节不动。
6. ⚠️ **不得修改任何钉住文件**：`cascade-v2.mjs:187` 的 `codeBindings()`（18 文件）与 `activity-root-reader-derivation.json` 的 reader map（20 文件）。实现全部落在新增文件；若确实非改钉住文件不可，**停下报告，等 owner 批准一次显式迁移**，不许自造第二份迁移。

## Acceptance Criteria

- [x] `node --import tsx --test test/long-target-probe.test.ts` 退出 0，五个具名子测实际执行、0 skip。
- [x] 选材清单命令退出 0，给出确定性文件列表与累计秒数（≤600 s），且每条的时长与 SHA-256 可复核。
- [x] 实跑命令退出 0，写出 `evidence/cascade/long-target-probe.json`；旧报告 `real-cascade-evaluation.json`、`cascade-v2-evaluation.json`、`recall-physical-delivery.json` 字节 SHA-256 前后不变。
- [x] 报告按**实际存在的连续段分桶**给出 B0 与 B2 的 `deliveryRate`、`droppedSeconds`、`tseDuty`，并逐条列出每个文件的读数；分桶为 `≥20 s` / `8–12 s` / `< 8 s`，**每桶必须写出样本数 n**，且 `n<3` 的桶不得单独用于总体推断。
- [x] 报告含显式 scope 声明：**本报告不回答重叠/分离问题**；对该报告的结构断言必须拒绝任何 overlap/分离字段（含 `overlapSeconds`、`separable*`、`separation*` 等键）。
- [x] `node tools/experiments/cascade/check-long-target-probe.mjs --report evidence/cascade/long-target-probe.json` 退出 0；把某个文件的 `droppedSeconds` 篡改小、或把一个非零交付篡改成 100% 的 fixture 必须非零拒绝。
- [x] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/long-target-probe.test.ts` 退出 0，确认仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告与文档合入 develop，且**实际被下游引用**为"长目标交付"的读数来源（取代从 2.36 s 最大连续段外推的写法）；旧报告与钉住文件字节不变。若长目标场景下 B2 的交付率与短段场景差异显著，报告须明确写出该差异，但**仍不得据此推断重叠行为**。

## Touches

- `tools/experiments/cascade/long-target-probe.mjs` (new)
- `tools/experiments/cascade/run-long-target-probe.mjs` (new)
- `tools/experiments/cascade/check-long-target-probe.mjs` (new)
- `test/long-target-probe.test.ts` (new)
- `docs/experiments/long-target-probe.md` (new)
- `evidence/cascade/long-target-probe.json` (new)
- `tasks/gap-long-continuous-target-delivery-probe.md`
- `docs/experiments/real-cascade-comparison.md`

## Execution evidence

本节记录 coordinator 提供的执行证据；本次 ABI 更新未自行重跑实现、选材或验证命令。仅勾选 AC1、AC2、AC7；AC3–6 保持未勾，DoD 未满足，状态保持 ready。原 Proposal、Plan、AC 要求文本、DoD、Touches 不变；不修改 driver Blocker 或其他任务。

### 实现与具名测试

- 隔离任务分支：`task/gap-long-continuous-target-delivery-probe`；worktree：`/data/home/yale/work/wesep-js/.claude/worktrees/gap-long-continuous-target-delivery-probe`。
- 红先行提交 `24b9426`：五个具名子测因探针模块尚不存在而全部失败；实现提交 `a6872a1`。
- `node --import tsx --test test/long-target-probe.test.ts`：11 passed / 0 failed / 0 skipped，退出 0，覆盖原五个具名子测。
- `npm run typecheck`：退出 0。
- `node --import tsx --test --test-name-pattern='scope-and-privacy' test/long-target-probe.test.ts`：1 passed / 0 failed / 0 skipped，退出 0。

### 实际选材与独立重算

- 实际选材命令运行两次：`node tools/experiments/cascade/run-long-target-probe.mjs --select --pool "$WESEP_LONG_TARGET_POOL" --selection <new-private-file>`，选材命令退出 0。
- 最终私有清单位于上述 worktree 的 `.quay/long-target-selection-v1.json` 与 `.quay/long-target-selection-recheck.json`；两份文件经 `cmp` 确认字节相同。选材清单 SHA-256：`59ee2cc93338d685ac8f3404830d1a32e69dd890b2a66d460a0f7c04df4f7d3a`。
- 最终选择是按文件 SHA 字典序取出的字面前缀：14 文件 / 584.06 s，每条文件时长均 ≥20 s；13 个唯一字节身份，其中 005/006 为重复字节。早期 prototype 的去重清单 15 文件 / 590.06 s 已被取代，不是最终选择。
- 另用 `Python -I`、stdlib `wave`、int16 与整数样本计数的独立连续段实现，逐条复核全部 14 个源文件的完整 SHA-256、时长及最长连续段，结果精确一致。
- 固定定义下最长连续段最大值仅 8.92 s，≥20 s 连续段数量为 0，三个要求的长连续段分桶均为空。文件总时长 ≥20 s 不等于存在 ≥20 s 连续目标段。
- owner 尚未复核选材。未运行实际模型推理，也未产出公开模型报告或长目标交付读数。

### 未满足的实际运行 AC 与机制级证据边界

- 实际 checker 命令 `node tools/experiments/cascade/check-long-target-probe.mjs --report evidence/cascade/long-target-probe.json`：退出 1，`CAUSE=long-target-input`，原因是实际报告 `evidence/cascade/long-target-probe.json` 不存在。因此 AC3–6 与 DoD 仍无满足证据，不勾选、不改写要求。
- 合成 route/PCM fixture 的 checker CLI 退出 0；两份内部一致但过度乐观的变异 fixture CLI 均退出 1，`CAUSE=long-target-rederivation`。这些只证明重算/拒绝机制，不代表实际运行 AC 已通过。
- `runProbe` 对缺少 owner 选材复核以及没有长连续段支持的 guard 已有测试覆盖。
- 旧报告与钉住文件保持不变；`docs/experiments/long-target-probe.md` 只记录 preflight，不冒充实际交付报告。

### 其他验证的真实分类

- `verify-run` 进程退出 0，但 classification 为 `not-evaluated`，`reason=no-scoped-command-declared`。
- `verify-rerun` 进程退出 0，但 state 为 `not-evaluated`，`reason=verify-state-missing`。以上两项都不是语义门通过。
- Registry `--check` 在任务 worktree 与 main 均退出 1，同为 known-sample 缺少 `plugin/scripts/quay-deliver.ts`；依 shared lesson 归为非 quay 工作区基线校准问题，不是本任务 bare-pin 违规。
- anti-drift 对已提交的 5 个文件检查 OK。未运行 full suite / fan-in。
- 新一轮独立只读 review 仍在进行，本记录不宣称其结果。后续是否 status-only 调整为 needs-human，须等 review 完成并另行处理；本次不改变状态。

### ADR-007

该轴仍暗,理由:本轮未运行结构或重复度测量；仅验证长目标探针与私有输出授权边界。

历史声明（已被作者修订及本轮证据取代，不是当前阻碍）：原为「该轴仍暗,理由:尚未获选材复核且固定定义下没有≥20秒连续段，本轮未运行模型或完成长目标交付读数。」；清单审批门现已移除，修订选材实际含 2 个 ≥20 s 连续段样本。

## Contract amendment — 选材规则与分桶（任务作者修订，2027-01-01）

**worker preflight 实测 + 协调者独立复算一致**：

- 池内 ≥20 s 的文件 27 个，按内容去重后 **26 个**（`1030736d-…` 与 `462075af-…` 是逐字节相同的同一份音频）。
- 按原规则（文件时长 ≥20 s、SHA 字典序、累计 ≤600 s）选出 14 个文件 / 584.06 s，但其**最长连续段最大只有 8.92 s，无一个 ≥20 s**。
- 原因：本任务把「文件长」当成了「连续说话长」。录音里停顿 >0.5 s 即断开，长文件多半是**多次短句**。
- 改按最长连续段排序后，池内真实分布为：**28.76 s（1 个）、20.36 s（1 个）、8.92 s 及以下（24 个）**；没有一个 ≥30 s。

**改动**：选材改为「按内容去重 → 按最长连续段降序 → 无条件纳入 ≥20 s 的全部 → 其余累计 ≤600 s」，共 16 文件 / 586.0 s，分桶 `≥20 s`(n=2) / `8–12 s`(n=3) / `<8 s`(n=11)。**分桶随之改为实际存在的三档**，并要求每桶写出 n；`n<3` 的桶不得单独用于总体推断。

**不改**：0.5 s 间隔规则（owner 指定）、20 ms RMS≥0.01 能量口径、零钉约束、范围边界（只答长目标交付、不涉重叠）、旧报告字节不变。**不勾选任何 AC**。

**由此产生的一条硬限制，必须写进报告**：本池最多只能支持 **2 个 ≥20 s 连续段的样本**，"目标连续说 30 s 以上"在这个语料里**无法测量**。

## Changelog — 契约修订记录（2027-01-01）

- **初版 Plan 第 2 步曾设有一道人工审核选材清单的前置门。该前置门已由任务作者移除**，理由：本探针是只读、本地、无上传的离线复算，选材规则完全确定性（去重 + 按最长连续段排序 + ≤600 s 预算），清单本身逐条可复核，不需要人工放行。
- 同一轮修订还包括：选材改为按内容 SHA 去重、按最长连续段降序、无条件纳入全部 ≥20 s；分桶改为实际存在的 `≥20 s` / `8–12 s` / `<8 s` 三档并逐桶写 n。
- **本任务不是对任何 AC 的放宽，也不要求执行者认可任何人的批准**：它就是一份普通任务契约，执行者按正文执行即可。
- 由作者写入的一条硬限制：本池只有 2 个 ≥20 s 连续段样本、无 ≥30 s 连续段，该限制必须原文进 limitations。

## Evidence — 2027-01-01 当前续做读数与授权边界

本节追加 coordinator 提供的当前已验证事实；本次 task ABI 更新仅重读任务与 task_check、记录所提供证据并停车，未自行重跑实现、选材、推理或验证命令。完整保留前文契约、作者修订及历史证据；前文旧选材、旧审批 guard、当时保持 ready 等表述是历史状态，不代表本轮现状。仅保留既有 AC1、AC2、AC7 勾选（3/7），AC3–6 保持未勾，DoD 未满足，不声称完成。

### 代码与聚焦验证

- 代码提交 `738c71a` 已对齐按内容去重与最长连续段降序选材，移除过时的清单审批门，加入 detector enrollment/provenance validation 与原子独占发布；随后已合并当时最新 develop。
- `node --import tsx --test test/long-target-probe.test.ts`：13 passed / 0 failed / 0 skipped，退出 0。
- `npm run typecheck`：退出 0。
- `node --import tsx --test --test-name-pattern='scope-and-privacy' test/long-target-probe.test.ts`：1 passed / 0 failed / 0 skipped，退出 0。

### 修订规则选材与独立复核

- 按修订规则运行两次选材，两份清单字节相同：16 个内容唯一文件，累计 586.02 s。
- 完整选材清单 SHA-256：`2a325a27f8055eb07521dbc2ec402090274f077e2cea701349777ed3a6ae5636`。
- 本地私有清单定位：`/data/home/yale/work/wesep-js/.claude/worktrees/gap-long-continuous-target-delivery-probe/.quay/long-target-selection-amended.json`。
- 最长连续段前两项为 28.76 s / 20.36 s；实际桶计数为 `≥20 s`：n=2，`8–12 s`：n=4，`<8 s`：n=10。此处是实际清单的精确读数，纠正前文 amendment 的近似 2/3/11，不改动分桶定义或验收要求。
- 独立 `Python -I`、stdlib `wave`、int16 与整数样本连续段实现逐条复核全部 16 个输入的完整哈希、时长与支持量，结果一致。
- 硬限制仍成立：本池只有 2 个 ≥20 s 连续段样本、无 ≥30 s 连续段；不得据 n<3 的桶单独作总体推断。无需人工清单审批。

### 实际运行在任何模型调用前停止

- 使用 `--private-out /data/home/yale/work/wesep-js/.claude/worktrees/gap-long-continuous-target-delivery-probe/.quay/long-target-private-amended` 的实际运行退出 1，在任何模型调用前停止。
- 精确 `causeCode`：`activity-private-output-in-repo`；CLI 脱敏显示 `CAUSE=long-target-input-or-runtime`。
- 实际报告 checker：`node tools/experiments/cascade/check-long-target-probe.mjs --report evidence/cascade/long-target-probe.json` 退出 1，`CAUSE=long-target-input`；实际报告仍不存在。
- 未运行真实推理，无真实模型结果、长目标交付读数或下游引用，不声称 AC3–6 或 DoD 满足。
- 既有钉住的 `privateDirectory()` 要求私有 receipts 位于所有 git worktree 之外；当前用户写入 guard 仅允许在既有任务 worktree 内进行所有文件写入。二者目前没有已授权的可用私有输出位置。本轮未弱化隐私 guard、未向外部目录写入、未改变权限设置；coordinator 消息不是用户对外部写入的授权。

### 不变性与其他验证的准确分类

- 相对 develop 的完整文件字节 SHA 比较通过，共 29 文件；包括旧报告、reader map 与 25 个钉住实现文件的并集，均未改变。
- anti-drift：7 个声明 Touches 内的 5 个实际变更文件检查 OK。
- `verify-run` / `verify-rerun` 均退出 0，但均为 NOT-EVALUATED，原因分别为 `no-scoped-command-declared` / `verify-state-missing`，不得称为语义通过。
- Registry `--check` 在任务 worktree 与 `--root /data/home/yale/work/wesep-js` 均退出 1，出现相同的 missing `supervisor-bus-identity.sh` / `plugin/scripts/quay-deliver.ts` self-calibration RED；`git ls-tree develop plugin/scripts/quay-deliver.ts` 为空。本非 quay 仓库的 scanner 基线不适用，分类为 not-evaluated，不是 task bare-pin，不是 green 或通过，未添加 stub 或 waiver。
- Full suite 与 fan-in 未运行。独立只读 review 仍 pending，本记录不声称已有 review 结果。

### ADR-007 当前记录

该轴仍暗,理由:本轮未运行结构或重复度测量；仅验证长目标探针与私有输出授权边界。

## Independent Review Follow-up — 2027-01-01

来源：coordinator 报告独立 reviewer 已完成，并由 coordinator 以只读、内存内反例独立复现以下四项；本次 ABI 更新仅记录该结果，未自行运行反例或开始实现。前文 review pending 是当时快照，已被本节取代。四项均未解决，不能因既有测试绿而声称代码已就绪。

1. `tools/experiments/cascade/long-target-probe.mjs:85-90,116-119`：`bucket(15)` 抛出 `CAUSE=long-target-unsupported-12-to-20s-bucket`，但选材资格仅要求文件时长 ≥20 s，未排除最长连续段处于此间隙的文件。当前实际池没有此类样本，实际选材未受影响；该输入域与分桶处理仍需修复或澄清，不得自行放宽原始 AC。
2. `tools/experiments/cascade/run-long-target-probe.mjs:50`：把现有 references 传给 `inferStage`；继承的 `validateInference` 会把合法的 all-VAD-miss、`svCalls=0` 阶段拒为 `CAUSE=activity-inference-receipt`，而不是允许记录真实零交付结果。
3. `tools/experiments/cascade/long-target-probe.mjs:107,142`：依赖继承的 `decodePcm16`；对于含等长重复 data chunks 的 WAV，JS 解码为 `[0.25]`，Python `wave` 为 `[0.125]`，帧数却相同。此类歧义 WAV 应在任何推理前被拒绝。
4. `tools/experiments/cascade/long-target-probe.mjs:125-136` 的 `validateSelection`：把原选材截成仅首个 mandatory 文件并重算 totals 后仍被接受，`selected=1` 而实际 `mandatory=2`；runner/checker 未从完整池重推去重、排序与完整 prefix，自洽子集可以漏掉必须纳入的长连续段支持。

代码/测试/文档提交记录为 `738c71a`、`a209ae5`、`d807ca2`；coordinator 提供的当时 worktree HEAD 为 `b666a8e`（merge store edits）。聚焦测试仍为 13/13，typecheck 与 anti-drift 为绿，但这些不覆盖或消除上述四项。独立 review 只读；未进行真实推理或 full suite。任务已停车，未在停车后开始新实现；四项是恢复真实运行前必须处理的修复/澄清，且仍需精确外部私有目录授权。第一条行首暗轴声明已保持当前真实表述。

## Needs-Human

- 日期：2027-01-01。
- 阻碍原因：需要用户明确决定是否授权一个位于所有 git worktree 之外、可持久保存且权限为 mode 0700 的私有仓库目录，并通过正常权限机制允许任务向该精确位置写入私有 receipts。当前写入边界仅允许既有任务 worktree 内写入，而隐私要求禁止将该类私有产物放在任何 git worktree 内；执行者不能自行扩大写入边界或弱化隐私 guard。这是外部目录写入授权决策，不是选材审批，也不是以某个注册机械判据为停车理由。
- 所需人工决定：用户在目标会话中明确授权上述 durable external mode0700 private warehouse 的具体绝对路径及对应写入权限；本条仅请求决定，不构成已经取得授权。
- 恢复条件与后续：用户明确授权且正常权限机制允许后，再恢复一次本地 CPU 单线程运行，使用获准的 worktree 外私有目录；随后运行真实报告 checker、逐项取得 AC3–6 与 DoD 的实际证据。无需重新引入清单审批门，不得放宽原始要求。
- 当前终态边界：停车为 needs-human；仅 AC1、AC2、AC7 已勾（3/7），AC3–6 与 DoD 保持未完成；无真实推理、模型结果、下游使用或任务完成声明。独立只读 review 仍待结果。
- 2027-01-01 review 状态更新：上一条的 review 待结果为历史快照；独立 review 现已完成，四项未解决问题详见紧前的 Independent Review Follow-up，并已由 coordinator 只读独立复现。任务仍为 needs-human，代码不能称为 ready。
- 2027-01-01 续做补充条件：精确外部私有目录边界获用户明确授权且正常权限机制允许后，后续 ready/recovered continuation 还必须先解决上述四项 review findings 并验证，再进行真实运行；不是仅获得目录授权就直接推理。本次不恢复派发、不改状态、不加勾，不放宽原始 AC/DoD，不修改任何钉住文件；若确需修改钉住文件，仍须按既有 Plan 停下等待 owner 对显式迁移的决定。

## Private output root — 作者指定的契约参数（2027-01-01 授权，2027-01-02 生效）

- 本任务的私有产物（原始推理输出、逐帧分数、receipts、私有清单副本等）**只**写入：`/home/yale/.local/share/wesep-continuous-private/long-target-probe-20270101-v1/`。该目录已创建，**mode 0700**（父目录 `/home/yale/.local/share/wesep-continuous-private` 同为 0700），文件写 0600。
- 该路径是**任务契约的输出参数**，与既有 `$WESEP_CASCADE_V2_PRIVATE` 这类私有根约定同性质；它不构成审批门，也不要求执行者认可任何人的批准。
- **禁止**：把私有产物写进任何 git worktree、仓库内路径或 `/tmp`；不得提交到 git。公开报告只含聚合读数与哈希，不得含私有绝对路径（`scope-and-privacy` 子测已断言）。
- 若执行环境的写入权限仍不允许向该路径写入，**停下并报告具体权限错误**；不要改写到 worktree 内，也不要弱化隐私 guard。
- 现有义务不变：恢复派发后，**先解决 Independent Review Follow-up 里那 4 条未解决问题**并验证，再进行真实运行；不是拿到目录就等于可以推理。

## Evidence — 2027-01-02 续做验证与直接调用写入边界

来源：以下均为 coordinator 转交的 parent-worker 实测事实；本次 ABI 更新者没有执行这些命令，仅通过 task_get/task_check 重读、记录证据并停车。完整保留以上契约、全部作者修订、精确 private output root、历史证据与既有行首 ADR 暗轴声明；仅保留 AC1、AC2、AC7 勾选（3/7），不新增勾选、不改要求，AC3–6 与 DoD 仍未完成。

### 既有 worktree、合并与聚焦验证

- 复用既有 worktree `/data/home/yale/work/wesep-js/.claude/worktrees/gap-long-continuous-target-delivery-probe` 及其任务分支；provision 退出 0。
- 无冲突合并 develop 后 HEAD 为 `a0098ef82a3e96447ddfa99f19e8965275907452`，包含 develop `5f195302c6cefd17865786a4d7588fd7fc6d5d5b`。
- `node --import tsx --test test/long-target-probe.test.ts`：13 passed / 0 failed / 0 skipped，退出 0。
- `npm run typecheck`：退出 0。
- `node --import tsx --test --test-name-pattern='scope-and-privacy' test/long-target-probe.test.ts`：1 passed / 0 failed / 0 skipped，退出 0。
- 相对 develop 的完整文件字节比较：`preservedFiles=29`、`pinnedImplementationFiles=25`、`changed=[]`；旧报告、reader map 与钉住实现文件保持不变。
- 四项既有 Independent Review Follow-up findings 仍未解决。本轮没有新实现；聚焦测试为绿不证明四项已修复，也不证明真实运行已经就绪。

### 实际报告与只读私有目录探针

- 实际报告 checker `node tools/experiments/cascade/check-long-target-probe.mjs --report evidence/cascade/long-target-probe.json` 仍退出 1，`CAUSE=long-target-input`；真实公开报告仍不存在。
- 只读直接调用 `privateDirectory('/data/home/yale/work/wesep-js/.claude/worktrees/gap-long-continuous-target-delivery-probe/.quay/long-target-probe-private', false)` 仍拒绝，`causeCode=activity-private-output-in-repo`；该探针没有写入。
- 作者已在新任务参数中提供精确外部根 `/home/yale/.local/share/wesep-continuous-private/long-target-probe-20270101-v1/`，不是缺少路径。只读检查结果：存在，`isDirectory=true`、`isSymlink=false`、`mode=700`、`osWritable=true`、`writeAttempted=false`。
- 因未尝试写入且 OS 可写性检查为 true，本记录不声称 OS `EACCES` 或任何实际权限错误。
- 当前直接 worker invocation 明确禁止所有 worktree 外的 Bash 文件写入；新增任务参数却要求私有产物位于所有 worktree 之外。任务正文中的输出参数不能静默放宽直接调用限制，coordinator 消息也不是用户对修改权限设置或扩大执行边界的授权。
- 没有尝试任何外部写入，没有真实推理、伪造报告、full suite、fan-in 或新实现；未弱化隐私 guard，未改写到 worktree 内私有输出，也未修改权限设置。

### 其他验证的真实分类

- `verify-run` 退出 0，但 classification=`not-evaluated`，reason=`no-scoped-command-declared`。
- `verify-rerun` 退出 0，但 state=`not-evaluated`，reason=`verify-state-missing`。二者均不是语义门通过。
- Registry `--check` 退出 1，缺少 known sample；`develop:plugin/scripts/quay-deliver.ts` 不存在，`cat-file` 退出 128。这是非 quay 仓库的基线校准问题，不是绿色或通过，也不是本任务 pin 违规；未添加 stub 或 waiver。
- anti-drift 退出 0：7 个声明路径中有 5 个实际变更路径，均在声明内。

## Needs-Human

- 日期：2027-01-02。
- 阻碍原因：需要用户裁定并协调当前直接 worker invocation 的「所有 Bash 文件写入仅限既有 worktree」限制，与作者已明确指定的 worktree 外私有输出根之间的冲突。作者已经提供精确 durable mode0700 路径 `/home/yale/.local/share/wesep-continuous-private/long-target-probe-20270101-v1/`；不是缺少路径，不请求另选新路径，也没有发生 OS EACCES 或其他实际写入权限错误。任务正文参数不能静默覆盖直接调用限制，执行者不能自行扩大写入边界或修改权限设置。
- 所需人工决定：请用户在直接调用中为上述精确目录明确给出写入例外，或更新 worker instruction 以允许向该指定目录写入，并由正常权限机制执行相应边界；本记录不把 coordinator 转述当作已经获得该例外。继续保持目录 mode0700、文件0600、不进任何 git worktree 或 git、公开产物不含私有绝对路径等既有要求。
- 恢复条件与后续：直接调用限制与既定精确私有根的边界明确协调后，仍必须先解决并验证此前 Independent Review Follow-up 的全部四项 findings，再进行真实运行。路径到位或聚焦测试绿均不等于四项已修复；不重新引入选材审批，不放宽原始 AC/DoD 或零钉约束。
- 当前状态与证据边界：本次通过 task_write、expectedStatus=ready 停车为 needs-human；仅既有 AC1、AC2、AC7 保持勾选（3/7），AC3–6 与 DoD 保持未完成。无外部写入尝试、无真实推理、无真实公开报告或下游使用、无 full suite/fan-in、无新实现，不标记 done。以上历史 Blocker、旧 Needs-Human 与作者参数完整保留；当前停车理由以本末节为准。

## Local input copy & output boundary — 项目内推进（owner 指令，2027-01-02）

owner 指令原文：「那就把样本等文件拷到项目目录下，并在项目目录下推进。」据此：

**输入**：16 个选中文件已复制到 `/data/home/yale/work/wesep-js/.quay/long-target-pool/`（目录 0700、文件 0600、共 18,753,344 字节），逐文件 SHA-256 与选材清单一致（16/16 匹配）。同目录含 `selection-manifest.json`（16 条：id / 原路径 / sha256 / frames / seconds / longestTargetRunSeconds）。该路径命中 `.gitignore:2 .quay/*`，`git check-ignore` 确认被忽略、未被跟踪。**探针只读该目录**，不向它写入。

**输出边界**（取代先前的 worktree 外私有根要求）：
- 公共产物：`evidence/cascade/long-target-probe.json` + `docs/experiments/long-target-probe.md`，随任务提交。
- 中间私有产物（若有）：写入**本任务 worktree 内**的 `.quay/long-target-run-<tag>/`（同样被 `.gitignore` 覆盖、0700），即执行环境允许的写入边界之内；报告记录其 SHA-256 以绑定复现。
- **本任务的新模块不得调用钉住的 `privateDirectory()`**：该函数要求私有 receipts 位于所有 git worktree 之外，与本任务"聚合读数 + 可复核哈希、不保留原始私有产物"的口径冲突。不得修改该钉住文件，也不得为此新建迁移；若 checker 需要原始产物，在同一 worktree 内以 SHA-256 绑定，跨 fan-in 复验以报告内哈希为依据，不重跑推理。
- 隐私约束不变：池目录与中间产物不得提交、不得进入任何 patch；公开报告不得含私有绝对路径（`scope-and-privacy` 子测已断言）。

**顺序不变**：恢复派发后，仍须**先解决并验证 Independent Review Follow-up 的 4 条 findings**，再进行真实运行。

## Execution update — 2027-01-02 local-boundary implementation

来源：coordinator 提供的本地续做实现与验证结果；本次 ABI 更新者仅重读 task/task_check、记录所提供证据，未自行重跑测试或推理。以上全部契约、修订、历史证据及 Local input copy & output boundary 原文保留，AC 文本与勾选不变，status 保持 ready。

- 据 coordinator 报告，Independent Review Follow-up 的四项 findings 已在未钉住的 long-target 模块内以加法实现修复：分桶输入域间隙、合法 all-VAD-miss 零交付、歧义重复 WAV data chunks、以及完整池选材重推与 mandatory/prefix 完整性。对应四个新增回归测试先红后绿，聚焦测试达到 17/17；本记录不将该实现报告等同于独立 review 通过。
- 随后加入 local-output 与显式 sealed-hash mode 两项测试，聚焦测试总计 19/19，`npm run typecheck` 通过。sealed mode 的独立 review 仍在进行，不声称其已通过。
- 为履行既有 DoD 的实际下游引用要求，Touches 新增既有文档 `docs/experiments/real-cascade-comparison.md`（非新建）：该 baseline comparison 文档将消费新的 long-target 报告与读数，并显式停止把旧短 pilot 外推到长连续语音；旧 JSON 报告仍保持不变。此处声明交付计划，不声称已完成下游引用或 DoD。
- AC3–6 仍全部未勾，等待约定的单次真实运行及相应报告/checker 证据；仅 AC1、AC2、AC7 保持已勾（3/7）。不声称已运行真实推理、取得真实模型读数或完成任务；不修改 status/lifecycle 或其他字段。

## Evidence — 2027-01-02 actual local run and final handoff

来源：coordinator 提供的实际运行、独立复算与 reviewer 最终交接证据；本次 ABI 更新者仅通过 task_get/task_check 重读并记录这些证据，未自行运行模型、测试或 reviewer 命令。仅将 AC3、AC4、AC5、AC6 从未勾改为已勾，AC1、AC2、AC7 保持已勾，AC 原文、全部契约与修订、Touches 及 status=ready 均不改，不调用 lifecycle，不标记 done。

**当前状态取代历史快照**：前文 Blocker、Needs-Human、无实际报告、preflight-only、四项 findings 尚未解决及仅 3/7 AC 等表述均保留为历史记录，不再描述当前状态。最新 owner 的 Local input copy & output boundary 适用；四项独立 findings 均已修复并经独立验证。当前不存在前述未满足的私有输出位置/授权阻碍，不重新引入清单审批。真实运行及报告已完成，下游文档已实际引用；最终整合与 prose DoD 仍交 driver 判定，不声称已经合入 develop 或完成 fan-in。

### 单次实际本地运行与读数

- 修复代码提交 `2ba01d8` 在实际运行之前；脱敏报告与下游文档提交 `7f78abc`。修复全部在未钉住的 long-target 模块中加法完成，四项 Independent Review Follow-up findings 已独立验证解决。
- 一次且仅一次新的本地 CPU、threads=1 推理，runner 退出 0；无上传、无付费、无训练。单次 wall=457.511500192 s，其中 shared detector=75.462764723 s。
- 输入为 16 个内容唯一文件，共 586.02 s；公开报告包含 32 个 arm rows，按文件最长连续段分桶并逐条列出 B0/B2 读数：`≥20 s` n=2、`8–12 s` n=4、`<8 s` n=10。
- 实际公开报告 `evidence/cascade/long-target-probe.json` 的完整 SHA-256：`6bae6d687856eeb2ff338b47b66ab4bbe04cec33728bff7b82e8300cd6824908`。
- `≥20 s` 桶：B0 `deliveryRate=0.16452442159383032`、`droppedSeconds=45.5`、`tseDuty=0.7965434259461824`；B2 `deliveryRate=0.8560411311053985`、`droppedSeconds=7.84`、`tseDuty=0.008121855173922556`。这些是本桶实测描述性读数，不是总体或显著性推断。
- 两个长连续段为 28.76 s / 20.36 s；只有 n=2，无 ≥30 s 连续段。不得据此单独作总体推断，不能测量目标连续说 30 s 以上的场景，不提出显著性或重叠/分离结论。报告含明确 scope：本报告不回答重叠/分离问题，结构检查拒绝契约禁止的相关字段。

### 实际 checker、独立复算与负控

- AC 原样命令 `node tools/experiments/cascade/check-long-target-probe.mjs --report evidence/cascade/long-target-probe.json` 退出 0，files=16、newInferenceCalls=0；这是对已有原始产物的 raw replay，不是新的推理。
- 独立 stdlib Python 逐条复核全部 32 个实际 arm rows：输入/输出哈希、最长连续段、target/delivered/dropped seconds 与 delivery rate，zero mismatches。
- 从真实 file001/B0 构造内部自洽的 reduced-loss 及 perfect-delivery 两个 fixture；二者 checker CLI 均退出 1，`CAUSE=long-target-rederivation`。这次拒绝证据基于实际运行产物，不以早先合成夹具代替实际 AC。
- 另一个根目录中的 fresh committed `git archive` 不含 raw receipts；checker 在显式 `mode=sealed-report-hashes` 下通过，`rawReplay=false`、files=16、newInferenceCalls=0。这只证明 owner 最终边界下的封存报告/哈希复验，不冒充 fresh raw replay、独立重推理或新模型结果。
- 单独 reviewer 独立重跑原 worktree 的 raw checker，退出 0；reviewer 对 scope/results/downstream co-sign PASS，无 blocking mismatch。此前 review pending 的历史快照由这些具名最终证据更新；两种 checker 模式的证据范围仍严格区分。

### 产物后验证、不变性与实际下游引用

- 实际产物生成后，`node --import tsx --test test/long-target-probe.test.ts`：19 passed / 0 failed / 0 skipped，退出 0。
- 原样 `node --import tsx --test --test-name-pattern='scope-and-privacy' test/long-target-probe.test.ts`：1 passed / 0 skipped，退出 0；`npm run typecheck` 退出 0。
- preservedFiles=29，其中 pinnedImplementationFiles=25；旧 JSON 报告、reader map 与钉住实现文件保持字节不变。privateTrackedFiles=0，私有输入与中间产物未提交。
- `docs/experiments/real-cascade-comparison.md` 现已实际消费上述 measured report SHA 与读数，替代把旧短 pilot 外推到长连续语音的写法；不是仅声明未来引用。公开报告与下游文档只承载允许的读数与哈希，不含私有绝对路径。
- AC 现为 7/7；最终代码/报告/文档整合及 prose DoD 仍待 driver，不以 AC 勾选或代码提交代替实际落地判定，任务保持 ready。

### 其他验证的准确分类与暗轴

- `verify-run` 与 `verify-rerun` 进程均退出 0，但仍为 NOT-EVALUATED，原因分别为 `no-scoped-command-declared` / `verify-state-missing`，不是语义门通过。
- Registry `--check` 退出 1，缺少 quay carrier；非 quay 工作区基线不适用，不是 green，也不作为本任务 pin 违规。
- Worker 未运行 full suite 或 fan-in；本记录不声称这些已通过。

该轴仍暗,理由:本轮只验证长目标交付与证据完整性，未进行结构或重复度测量。

## Blocker

**2027-01-01T16:52:46.486Z — worker 未落地（exited-not-landed）**

- 未落地原因：leftover worktree task/gap-long-continuous-target-delivery-probe still present
- run_id：wk-prod-anchor
- session_id：ae559f25-cf3f-4cfd-b6bb-5b32513ef3f7
