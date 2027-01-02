---
id: gap-turn-taking-wrong-person-primary-metric
title: 轮流说话错人秒数升级为主判据（三口径并列，零推理回评 B0/B1/B2）
status: done
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

owner 指出：B0 的问题不是算力，而是**轮流说话时效果不好**。逐条核对私有 `wrongPerson` 条目后确认——**B0 的 15 条错人全部落在轮流说话记录**（P1 `source-window-source-5` 4 条、P2 `constructed-B-then-C` 5 条、P2 `natural-B-to-C` 4 条、P4 1 条），**P3 真重叠 0 条**。而 B2 的 11 条里 10 条也在轮流说话段。

我们过去把主判据放在 duty / 重叠交付上，**轮流说话的错人秒数从未被预注册为主指标**。本任务把它立起来，并用零推理回评现有三臂。

**度量必须先解决增益伪影**（本项目已三次被固定阈值坑过）：

- `wrongPerson` 的原始判据是"在确认的独占非目标归属上发出能量"，属**绝对能量**判据——B0 输出整体是输入的 −20 dB，会在该判据下**占便宜**（实测 `source-window-source-5`：B0 −20.1 dB、B2 −2.9 dB）。直接比秒数会把"整体更轻"误当成"更少错人"。
- 因此本任务并列报告三种口径，并把**尺度无关的那一种**预注册为主判据：
  1. `rawWrongPersonSeconds`：现有绝对能量口径（保留作对照，标注其增益偏置）
  2. `gainNormalizedWrongPersonSeconds`：按该臂在**目标段**的实测增益归一化后再判（主判据）
  3. `relativeToInputWrongPersonSeconds`：以输入在该区间的能量为参照判"是否发出"（次判据）
- 主判据的发出阈值**预注册**，并同时披露 ±6 dB 的敏感性（三个阈值全表），不挑最优。

## Plan

1. 红先行 `test/turn-taking-metric.test.ts`，五个具名子测：(a) 常数增益不变（整条输出乘任意正标量，归一化口径读数不变）；(b) 真实泄漏敏感（在独占非目标区间注入能量，读数按比例上升）；(c) 目标段不得计入（注入目标段不得改变读数）；(d) 1 样本边界与半开区间；(e) 三口径读数在同一 fixture 上方向一致、绝对能量口径必须复现旧值。
2. 新增只读模块 + runner：读**既有私有 rows**（`/home/yale/.local/share/wesep-cascade-private/wesep-baseline-20261231-v4/heldout-outputs.json` 的 `wrongPerson` 条目）与**既有 canonical WAV**（同目录 `heldout-primary-<ord>-<arm>.wav`），逐事件重算三种口径，并对每个事件给出电平、时长、场景。
3. 按场景分组回评 B0 / B1 / B2：`turnTaking`（P1/P2/轮替类）vs `overlap`（P3）vs `two-source`（P4），逐组给三种口径的秒数与事件数。
4. 产出 `evidence/cascade/turn-taking-wrong-person.json` + `docs/experiments/turn-taking-wrong-person.md`；零推理断言 `newInferenceCalls = 0`。
5. ⚠️ 不得修改钉住文件（`codeBindings()` 18 文件 + reader map 20 文件），不得改写既有报告字节。

## Acceptance Criteria

- [x] `node --import tsx --test test/turn-taking-metric.test.ts` 退出 0，五个具名子测实际执行、0 skip。
- [x] 回评命令退出 0，写出 `evidence/cascade/turn-taking-wrong-person.json`，断言 `newInferenceCalls = 0`。
- [x] 报告复现既有事件总数与原始秒数：B0 = 15 条 / 4.36 s、B1 与 B2 各自的既有读数（容差 ±0.02 s），并**逐条列出**每个事件的记录、场景、起止、时长、三口径读数。
- [x] 报告**准确披露实际分布**（逐场景计数表 + 秒数），且必须显式标注与早期 Proposal 表述的差异：B0 的错人事件为 **P1/P2 轮流说话 14 条 + P4 双非目标源重叠 1 条 + P3 真重叠 0 条（原始口径）**；并单独给出 **P3 在增益归一化口径下的读数（缓存实测 0.34 s）**，不得把原始口径的 0 外推到归一化口径；`constructed-B-then-C` 为 **6 条**（早期 Proposal 写作 5 条）。
- [x] 三种口径的排序差异必须显式写出：若归一化后 B0 与 B2 的排序或量级发生改变，报告须给出改变幅度；不得只报主判据。
- [x] 主判据阈值预注册（含注册时刻与依据）并披露 ±6 dB 敏感性全表；`node tools/experiments/cascade/check-turn-taking-wrong-person.mjs --report evidence/cascade/turn-taking-wrong-person.json` 退出 0，把 B0 的归一化读数篡改为"显著更低"的 fixture 必须非零拒绝。
- [x] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告合入 develop，并把**轮流说话错人秒数（增益归一化口径）**确立为后续实验的主判据：明确写出该指标的定义、预注册阈值、三臂当前读数与敏感性，且下游任务 `gap-b0-target-presence-rejection-gate` 的验收直接引用它。只给秒数不给口径与敏感性不算落地。

## Touches

- `tools/experiments/cascade/turn-taking-wrong-person.mjs` (new)
- `tools/experiments/cascade/check-turn-taking-wrong-person.mjs` (new)
- `test/turn-taking-metric.test.ts` (new)
- `docs/experiments/turn-taking-wrong-person.md` (new)
- `evidence/cascade/turn-taking-wrong-person.json` (new)
- `tasks/gap-turn-taking-wrong-person-primary-metric.md`
- `tasks/gap-b0-target-presence-rejection-gate.md`

## Evidence

以下验证结果由实现协调者提供；独立审计尚待完成，本记录不声称独立审计已通过。

- 预注册：注册文本时刻 `2027-01-02T02:36:07Z`；预注册提交 `726ceb14371964fe004385febff669b5cd5c78dd`，提交时刻 `2027-01-02T02:36:33Z`。
- 实现提交：`8d2b6ae2b29d9179dcce08aeb4ac9c337243832e`。
- 当前任务分支合并 HEAD：`8646c9a2ab1c12455ef6ebfe8de1a8ef04000706`；合并的 develop 为 `4936986`。
- `node --import tsx --test test/turn-taking-metric.test.ts`：9 pass / 0 fail / 0 skip，覆盖任务要求的五个具名机制子测及补充验证。
- 零推理回评与 canonical 报告检查器退出 0，`newInferenceCalls = 0`；把 B0 归一化读数伪造为 `.001` 的负控被拒绝，退出 1。
- 两次全新派生均与存储报告逐字节一致，SHA-256：`cb9e93839dc9773074c739c13b6607cfc54d1d503942644a54cdde0c46251e2c`。
- `npm run typecheck` 退出 0；目标测试文件的 `scope-and-privacy` 子测通过。
- 报告逐事件列出三口径读数。以下三臂顺序均为 B0 / B1 / B2：
  - 原始错人秒数：4.36 / 2.54 / 6.40 s；事件数：15 / 11 / 11。
  - 原始 active support：3.40 / 2.26 / 5.24 s；与事件时长求和口径分别披露，不混用。
  - B2 原始 decimal-gap 兼容口径为 6.40 s / 11 条，sample-exact 原始口径为 7.00 s / 8 条，两者 active support 同为 5.24 s。+0.60 s 为边界效应，与增益效应分开披露；这是已记录的兼容性差异，不是隐藏的预注册变更。
  - 全场景增益归一化错人秒数：9.04 / 6.32 / 7.04 s。
  - `turnTaking` 增益归一化错人秒数：6.94 / 6.14 / 6.98 s。
  - 目标段实测增益：.1828090001801083 / .1827684861769264 / .9593257396975113。
- `turnTaking` 阈值敏感性全表（B0 / B1 / B2，单位 s）：
  - -6 dB：7.60 / 6.18 / 7.06。
  - 0 dB：6.94 / 6.14 / 6.98。
  - +6 dB：5.00 / 4.32 / 4.84。
- B0 与 B2 的原始全场景兼容读数为 4.36 < 6.40 s；归一化后为 9.04 > 7.04 s，排序反转，B0−B2 从 -2.04 s 变为 +2.00 s，差值移动 4.04 s。此处 4.04 s 为兼容原始口径到归一化口径的总变化，不全归因于增益；B2 的 +0.60 s 边界效应如上单列。`turnTaking` 主阈值下两者为 6.94 / 6.98 s，不支持“B0 显著更低”的结论；完整敏感性表保留上述不同阈值下的读数与排序。
- `verify-run`：`not-evaluated / no-scoped-command-declared`；`verify-rerun`：`not-evaluated / verify-state-missing`。未运行 full suite，不将以上状态记为通过。
- Registry `--check` 在任务分支和 pristine baseline 均退出 1，均因缺少 Quay known-sample；delta check 退出 3（not-evaluated）。这些结果不是 pass。
- anti-drift：OK，5 个实际变更文件 / 7 个 Touches 条目。
- DoD 的合入 develop 要求尚未通过；本记录不声称任务完成。

该轴仍暗,理由:本任务仅完成离线度量与行为验证，未采集独立 L_D/L_G 架构读数。

## Audit Verification

历史记录说明（2027-01-02）：以下缺陷与当时撤勾决定原样保留，描述修复前的证据状态；两项实现阻塞现已由修复提交 `1c9880c1ee7c98c872e83788dfb8eb925eecf89b` 及独立 scoped 复核解决，详见末尾 Continuation verification。下文关于审计未完成、needs-human 与 AC1 未勾的语句仅属历史，不代表本次写回后的状态；不将 scoped co-sign 外推为 full suite 或集成通过。

以下两项由协调者在 HEAD `72c62fca` 独立复核确认；整体独立审计仍未完成，不构成 clean 或 co-signed 结论。上文 9/9 绿色结果仅保留为有私有缓存宿主上的历史记录，不是可移植认证；既有目标排除测试通过也不足以证明所要求的机制保证。

1. **帧内边界处目标能量污染静默非目标 support。** 合成输入共 320 样本，input 全部为 `.125`；output 仅在索引 `[0,160)` 为 `.125`，其余为 0；target=`[[0,160]]`，nonTarget=`[[160,320]]`，unknown=`[]`，gain=`1`。实际非目标区间输出能量为 0，但 `measure` 返回 `gainNormalizedActiveSamples = 160`、秒数 `.01`，预期均为 0。`tools/experiments/cascade/turn-taking-wrong-person.mjs:87-94` 先计算整帧 RMS 再施加掩码，导致同帧目标能量污染静默非目标 support。该反例否定目标排除及单样本边界机制保证；因此保守撤销 AC1 的勾选，原 AC 文字不变。
2. **无缓存 HOME 下测试不可复现。** 运行 `HOME=<worktree>/.quay/absent-audit-home node --import tsx --test --test-name-pattern='checker rejects|scope-and-privacy' test/turn-taking-metric.test.ts`：tests 2 / pass 0 / fail 2 / skip 0，退出 1。测试第 99 行期望 `/rederivation/`，实际得到 `CAUSE=turn-taking-input-or-runtime`；第 112 行调用 `deriveReport` 因缺缓存而 ENOENT。该结果确认无条件私有缓存依赖与 clean-home 可复现性缺口；未删除或修改任何媒体。上文宿主缓存条件下的历史通过不能覆盖此失败。

**影响范围限定：** 协调者另经本地定位的 manifest 检查冻结 heldout 标签：13 条记录、306 个标签端点，按 320 样本取模的 `offGridEndpoints = 0`。因此通用帧内边界机制缺陷已确认，但上述反例尚未证明当前采用对齐标签的报告数值无效；不据此整体撤回当前数值。该范围限定不消除通用机制缺陷，亦不改变上述 clean-home 测试失败。

本次仅更正任务证据与 AC1 勾选，不改代码，不恢复执行，不改变其余 AC 勾选；任务继续保持 needs-human。

## Needs-Human — Historical resolved 2027-01-02

历史记录说明：以下为 author 更正与实现修复之前的停车理由，原有事实与请求保留供追溯，不再作为当前未解决阻塞。AC4 已由下方 Author correction 更正为准确披露实际分布；实现缺陷、可移植性与披露要求的解决证据见 Continuation verification。本次状态保持 ready，未完成任务、未宣称 DoD 集成通过。

AC4 原文保持不变且未勾选。现有缓存与其要求存在事实冲突：

- B0 原始错人事件中，P1/P2 共 14 条，P4 为 1 条；P4 recipe 是两个非目标源同时重叠，不能归为轮流说话。
- P3 原始错人读数为 0，但增益归一化读数为 0.34 s；不能把原始口径的 0 外推到归一化口径。
- Proposal 中 `constructed-B-then-C` 的 5 条，缓存实际为 6 条。

另有协调者已复核确认的实现阻塞：整帧 RMS 后掩码使帧内目标能量污染静默非目标 support，AC1 因此撤勾；clean-home 下 `checker rejects` 与 `scope-and-privacy` 两个子测均因私有缓存依赖失败。详见上方 Audit Verification。既有 9/9 仅是有缓存宿主上的历史通过，不能作为上述机制或可移植性的认证。

请 author 裁定事实不符的 AC4，并处理已确认的实现阻塞后再决定后续执行。建议仅将 AC4 替换为要求准确披露实际分布的判据；执行者尚未作此替换，也未改写 Proposal 的相关科学断言。不得用（待外部）豁免或勾选来消除此冲突，不得标记 done。独立审计仍未完成，不声称 clean 或 co-signed；DoD 合入要求亦尚未通过。本次未进行代码修改、状态转换或恢复执行。

## Author correction — AC4 的事实错误与实现阻塞归属（任务作者，2027-01-02）

worker 的核对是对的，**我的 Proposal 与 AC4 有两处事实错误**，已在上方 AC4 改写中修正，并在此留痕：

1. **"B0 的错人全部在轮流说话段"不成立**：实际是 P1/P2 **14 条** + **P4 1 条**（`non-target-two-source-overlap`，两个非目标源同时重叠，不属于轮流说话）+ **P3 0 条（原始口径）**。我先前把 P4 那条当作轮替的一部分写进 AC，属过度概括。
2. **`constructed-B-then-C` 是 6 条不是 5 条**：Proposal 里的 5 条是数错了（缓存实测 0.46/0.28/0.26/0.24/0.18/0.14 = 6 条）。
3. **P3 的 0 只对原始口径成立**：增益归一化后 P3 有 **0.34 s**。禁止把原始口径的 0 外推到其他口径。

**实现阻塞的归属（不是契约问题，执行者负责修）**：

- **整帧 RMS 后掩码**会把帧内目标能量算进静默的非目标 support → 必须改为**亚帧（样本级或 ≤20 ms 子窗）归属**，只用落在独占非目标区间内的样本来判"是否发出"。AC1 因此保持未勾，修好后重跑。
- **checker 与 `scope-and-privacy` 子测依赖私有缓存**导致 clean-host 失败 → 必须改为**fixture 驱动**（合成嵌入/合成 WAV），私有缓存只作为可选的真实数据源；可移植性本身是验收的一部分。

**不变**：不放宽任何 AC、不加（待外部）豁免、不勾选任何 AC、不改主判据定义与预注册阈值。执行者按上述修正继续，修完再勾 AC1/AC4。

## Continuation verification 2027-01-02

证据来源与范围：以下执行读数由实现协调者提供；独立 reviewer 在独立的新上下文中对提交 `1c9880c1ee7c98c872e83788dfb8eb925eecf89b` 完成只读复核，报告 **CLEAN SCOPED VERDICT：no verified correctness issues**。本任务 ABI 记录者未自行运行这些测试；本次据协调者执行证据及独立 scoped co-sign 更新 AC1、AC4，不声称本记录者独立执行、full suite 通过、fan-in 完成或 DoD 集成通过。

- 续做复用既有 worktree，setup 退出 0，干净合并 develop；协调者确认修复 HEAD 包含 develop `54931a8`。修复提交为 `1c9880c1ee7c98c872e83788dfb8eb925eecf89b`。
- **AC1 / 目标排除与边界：** 协调者的红先行帧内探针在旧实现失败（161 != 0），修复后边界 1 / 159 / 160 / 319 的静默非目标 support 均为 0。原审计的精确 320 样本反例（input 全 `.125`，target `[0,160)`，nonTarget `[160,320)`，output 仅 target 为 `.125`）由协调者及 reviewer 分别确认：`rawSeconds = 0`、`primarySeconds = 0`、`relativeSeconds = 0`、`primaryActiveSamples = 0`。旧审计发现保留为真实历史，当前反例已通过。
- **AC1 / 可移植完整测试：** 协调者在普通 HOME 及 worktree 内 absent-audit-home 下运行完整 `node --import tsx --test test/turn-taking-metric.test.ts`，两次均为 10 pass / 0 fail / 0 skip，五个要求的具名子测实际执行；旧实现 clean-HOME 的 checker/privacy 两项失败亦先复现再修复。reviewer 独立使用 absent HOME `/tmp/turn-taking-audit-absent-home-1c9880c` 跑完整目标文件，同为 10 pass / 0 fail / 0 skip。协调者 `npm run typecheck` 退出 0，reviewer 独立 tsc 退出 0。
- **真实报告与 fixture 隔离：** 协调者 canonical runner 与 canonical checker 均退出 0，`newInferenceCalls = 0`。两次 `deriveReport` 序列化逐字节一致，SHA-256 为 `cb090b0b143264cf474de4f23db5c48e742497ecde7e2f409527ae81458cae57`。除实现绑定更新外，旧报告既有字段保持不变；新增 scenes 表为 21 行，所有 pilot 测量值不变。306 个标签端点的 `offGridEndpoints = 0`，解释当前对齐标签读数为何未因通用边界修复而改变，不将其用来豁免边界机制。
- **checker 正负控：** 协调者实际 canonical CLI 将 B0 归一化读数改为 `.001` 后退出 1，`CAUSE=turn-taking-rederivation`；synthetic CLI 正控退出 0、同种篡改退出 1。reviewer 独立确认实际 canonical CLI 的 `.001` B0 篡改和错误 implementation hash 均退出 1，`CAUSE=turn-taking-rederivation`。synthetic schema 不能替代 canonical；reviewer 确认 absent-HOME 的 canonical 默认路径缺私有输入时 fail-closed、错误脱敏，且不回退到 synthetic。
- **AC4 / 逐场景披露：** 协调者独立清点原始缓存：B0 P1 为 4 条 / 0.76 s，P2 为 10 条 / 2.34 s（constructed 6 条 / 1.56 s，natural 4 条 / 0.78 s），P4 为 1 条 / 1.26 s，P3 为 0 条 / 0 s；总计 15 条 / 4.36 s。P1/P2 共 14 条，P4 为两个非目标源重叠而非轮流说话。P3 增益归一化为 0.34 s，与原始口径的 0 分开披露。报告新增逐场景计数/秒数，文档显式更正早期 Proposal 的全部轮流说话概括及 constructed 5→6；reviewer 独立确认全部 21 个 scene/arm 行和文档披露正确，既有测量值保持不变。AC4 按当前 author 已更正的原文核验，不改写 AC 或历史 Proposal。
- **下游契约连接：** ABI 只读取得 `gap-b0-target-presence-rejection-gate`，其 Plan 3 直接引用本任务增益归一化错人秒数；AC4 直接使用 `evidence/cascade/turn-taking-wrong-person.json` 的 `turnTaking.gainNormalizedWrongPersonSeconds` 并引用 `docs/experiments/turn-taking-wrong-person.md`，要求固定仅由目标段测得的 B0 基线增益、完整 -6/0/+6 dB 敏感性全表、不得按候选重新拟合增益。此为下游验收连接确认，不等于下游实验完成。
- **未通过/未运行的外层环节：** `verify-run` 为 `not-evaluated / no-scoped-command-declared`；`verify-rerun` 为 `not-evaluated / verify-state-missing`。没有运行 full suite，没有 fan-in。Registry `--check` 在 pristine baseline 与 worktree 均因 known-sample 缺失而红，不记录为 pass。协调者 anti-drift 退出 0，5 个实际变更文件 / 7 个 Touches。未采集独立 L_D/L_G 架构读数，原 dark-axis 声明继续有效。

本次仅将已有且文本未变的 AC1、AC4 由未勾改为已勾；其他五个勾选、Proposal、Plan、DoD、Touches、Author correction 与 dark-axis 原文保留。不使用任何外部豁免；历史 Audit Verification 与 Needs-Human 发现保留并标明已由后续 scoped 证据解决，移除旧 driver-owned exited-not-landed Blocker。任务状态保持 ready，不 promote、不 complete、不声明合入 develop 已通过；最终 gated integration 仍交 driver。



## Addendum — 优先级顺序由 owner 修正（2027-01-02）

- owner 明确产品优先序：**主 = 尽可能不漏目标（每段合计最多 1 s 边界损失可接受）；次 = 尽量滤他人与噪声（单次 ≤2 s、总 ≤10 s/10 分钟）**。
- 本任务在其自身契约下已完成并落地（`evidence/cascade/turn-taking-wrong-person.json`，7/7）：交付的是**错人秒数的三口径测量**，那部分**继续有效**，在新顺序下作为**次判据的数据来源**被继续引用，不重算、不改写。
- 但本任务把"错人"设为主判据的**排序**与该优先序相反。该顺序已由后继任务 `gap-target-miss-priority-metric` 纠正（主判据 = `missedTargetSeconds`，含长目标池 338 个 block WAV 的零推理复算）。
- **本任务状态、7/7 勾选、正文与既有证据一律保持不变**；本条只记录顺序修正的归属，不构成对已完成工作的否定。