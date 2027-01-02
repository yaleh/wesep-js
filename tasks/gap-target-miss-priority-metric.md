---
id: gap-target-miss-priority-metric
title: 目标漏听为主判据（整段合计 1 s 宽恕 + 增益归一化），泄漏为次预算；含长目标池 338 block 零推理复算
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

owner 给定产品优先序（2027-01-02）：

1. **主：尽可能不漏目标人的语音**——接受**每段合计最多 1 s** 的边界损失；
2. **次：尽量滤掉他人语音与噪声**——"偶尔错放一两秒可以接受"，故为**单次 ≤2 s 且总泄漏 ≤10 s / 10 分钟音频**的预算。

本任务据此**重立判据**，并用零推理回评现有三臂。

**与 `gap-turn-taking-wrong-person-primary-metric`（done, 7/7）的关系**：该任务在其自身契约下已完成并落地（`evidence/cascade/turn-taking-wrong-person.json`），交付了**错人秒数的三口径测量**——那部分**继续有效**，在本任务中作为**次判据的数据来源**被引用，不重算、不改写。该任务把"错人"设为主判据的**优先级排序**与 owner 2027-01-02 的明示优先序相反，本任务负责把顺序纠正过来，**不回溯修改已完成任务**。

### 主判据 `missedTargetSeconds`（增益归一化 + 整段合计 1 s 宽恕 + 段内计罚）

对每条 GT 目标连续段 `[a,b]`（placement 合并后）：

- `miss_run = |[a,b] 中未被交付的样本| / sr`，其中"交付"定义为 **`outputRms_i / g_arm ≥ 0.01`**；`g_arm` 为该臂在目标段的实测中位增益（复用 `metric-corrections` 的口径，B0≈0.18、B2≈1.0）。**必须归一化**，否则 B0 的 −20 dB 输出会被误判成"全丢"。
- `forgiven_run = min(miss_run, 1.0)`；`counted_run = miss_run − forgiven_run`。
- `missedTargetSeconds = Σ counted_run`；并列报 `forgivenTotalSeconds` 与"miss>1 s 的段数"。
- **明确：宽恕按整段合计 1 s，不是两端各 1 s**；段内部漏掉的照罚。

### 次判据 `leak`（单次 ≤2 s + 总预算 ≤10 s/10 分钟）

- `leakEvent`：`nonTarget − target`（独占非目标）上，经同一增益归一化后能量达阈的连续区间，按 0.2 s 间隙合并。
- **单次上限 2 s**：超过 2 s 的事件单独列出并计违约。
- **总预算**：`leakSeconds / listeningSeconds ≤ 1/60`（=10 s / 10 min），逐评测集归一。
- 报告须给：事件数、总泄漏秒、超 2 s 事件清单、预算达成与否。

### 验收裁决顺序

**主判据优先**：先看 `missedTargetSeconds`，再看 `leak`。次判据不得用来掩盖主判据的恶化，反之亦然。

## Plan

1. 红先行 `test/turn-taking-metric.test.ts`（在原 5 个具名子测上扩展到 8 个）：(a) 常数增益不变（整条输出乘任意正标量，两指标均不变）；(b) 段内漏听按比例计罚；(c) **整段 1 s 宽恕**：漏 0.9 s 计 0、漏 1.5 s 计 0.5 s（边界用例）；(d) 两端各漏 0.6 s（合计 1.2 s）应计 0.2 s，验证不是"两端各宽恕 1 s"；(e) 泄漏单次 >2 s 必须被单列；(f) 泄漏总预算按听时长归一；(g) 目标段能量不得计入泄漏（负控）；(h) 绝对能量口径读数仍可复现旧值（向后兼容）。
2. 新增只读模块 + runner：对 **pilot 13 条 heldout**（canonical WAV + placement 标签）算 B0/B1/B2 的两项指标。
3. **长目标池离线复算**：用 `.quay/long-target-outputs/` 的 **338 个 block WAV** 与 `.quay/long-target-pool/` 的 **16 条输入**重建每条文件的完整输出，按**同一口径**算 B0/B2 的主/次判据。
   - 重建必须**自检**：与 `evidence/cascade/long-target-probe.json` 里逐记录的 `outputSha256` 比对；不一致即 fail（说明拼接/补零处理错），不得用近似重建出数。
   - 零推理：`newInferenceCalls` 必须为 0。
4. 按场景分组（P1/P2 轮替、P3 重叠、P4 双非目标源）与按池分桶（`≥20 s` / `8–12 s` / `<8 s`）分别给读数。
5. 产出 `evidence/cascade/turn-taking-wrong-person.json`（沿用该文件名，schema 升版为 `target-priority-metrics@2`）+ docs；零推理断言。
6. ⚠️ 不得修改钉住文件（`codeBindings()` 18 文件 + reader map 20 文件），不得改写既有报告字节。

## Acceptance Criteria

- [x] `node --import tsx --test test/turn-taking-metric.test.ts` 退出 0，**8 个具名子测**实际执行、0 skip（含整段 1 s 宽恕的边界用例）。
- [x] 回评命令退出 0，写出 `evidence/cascade/turn-taking-wrong-person.json`，断言 `newInferenceCalls = 0`。
- [x] 报告复现既有事件总数与原始秒数：B0 = 15 条 / 4.36 s、B1/B2 各自既有读数（容差 ±0.02 s），逐条列出记录、场景、起止、三口径读数（作为次判据的对照列）。
- [x] 报告**准确披露实际分布**并标注与早期 Proposal 的差异：B0 错人为 P1/P2 **14 条** + P4 **1 条** + P3 **0 条（原始口径）**；另给 P3 的**增益归一化**读数（缓存实测 0.34 s），不得把原始口径的 0 外推；`constructed-B-then-C` 为 **6 条**。
- [x] 三种口径的排序差异显式写出（含归一化后排序/量级变化的幅度）。
- [x] 主判据阈值预注册并披露 ±6 dB 敏感性全表；checker 对篡改 fixture 非零拒绝。
- [x] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。
- [x] **主判据（新）**：报告对 pilot 三臂给出 `missedTargetSeconds`、`forgivenTotalSeconds`、`runsWithMiss>1s`，并逐记录列出；判定按"主判据优先"给出三臂排序。
- [x] **次判据（新）**：报告给出每臂的 leak 事件数、总泄漏秒、超 2 s 事件清单、以及是否满足 `≤10 s/10 min`；逐记录列出。
- [x] **长目标池复算**：**306 个 model-block WAV 全部重放** + **32 个完整输出 WAV 逐条重建**；**32/32 重建结果的 `outputSha256` 与 `evidence/cascade/long-target-probe.json` 逐记录一致**（任一不一致即 fail）。`338` 是 WAV 文件总数 = 306 block + 32 full（原表述误写为「338 个 block」，属作者计数错误）。给出 B0/B2 的 `missedTargetSeconds` 与 leak 读数，按三档分桶与总体并列。
- [x] checker 对以下三类篡改非零拒绝：把某臂 `missedTargetSeconds` 改小、把超 2 s 的泄漏事件从清单删掉、把池重建的 hash 自检跳过。

## DoD

报告合入 develop，并**按产品优先序给出可执行结论**：在主判据（漏听）上哪一臂占优、差距多少秒；在次判据（泄漏）上是否各自落在预算内、超出多少；并明确写出"下一版路由/判决改动必须以不恶化主判据为前提"。只给次判据读数或只给排序不给秒数不算落地。

## Touches

- `tools/experiments/cascade/turn-taking-wrong-person.mjs` (new)
- `tools/experiments/cascade/check-turn-taking-wrong-person.mjs` (new)
- `test/turn-taking-metric.test.ts` (new)
- `docs/experiments/turn-taking-wrong-person.md` (new)
- `evidence/cascade/turn-taking-wrong-person.json` (new)
- `tasks/gap-target-miss-priority-metric.md`

## Author note — 判据按 owner 优先序重立（2027-01-02）

前身 `gap-turn-taking-wrong-person-primary-metric`（done）把"错人"设为主判据，与 owner 明示的优先序（**先不漏目标，再尽量滤他人**）相反，属作者错误。**本任务是纠正后的独立任务，不是对它的事后改写**（该任务已落地，不回溯修改）。本次判据：

- 主判据 → `missedTargetSeconds`（增益归一化、**整段合计最多 1 s** 宽恕、段内计罚）
- 次判据 → `leak`（**单次 ≤2 s** 且 **总 ≤10 s/10 分钟**）
- 新增长目标池离线复算（338 个 block WAV，零推理，hash 自检）
- 原"三口径错人"测量**保留为次判据的对照列**，不删除
- 本任务起始状态为 **0 条 AC 已勾**（不继承前身任务的勾选）
- 前身任务的报告与 7/7 勾选保持原样，仅作次判据数据源引用

## Evidence

### 来源与验证边界（2027-01-02）

本节依据 coordinator 提供的已完成执行证据及最终独立 reviewer 通知记录；本 ABI worker 负责正文写入及读回，未在本会话执行 runner、测试或独立代码审计。预注册提交 `d7770fc`，初版实现提交 `b47787d`，审计修复提交 `ccc5802`。当前 task merge commit `67130d7` 包含修复及 develop 上的任务文档提交 `757e1c4`；合并方向是 develop INTO task worktree，不是实现 INTO develop。代码未合入 develop，DoD 未满足。勾选仍仅为 AC1–9 与 AC11 的执行证据记录；AC10 原文保留且未勾，不新增豁免，不将任务标为 done。

### 命令与检查结果

- `node --import tsx --test test/turn-taking-metric.test.ts`：初版退出 0，恰好 8 个具名子测实际执行、8 pass、0 skip；含 absent-HOME 环境复跑通过。修复并将 develop 合入 task worktree 后再次 8 pass、0 skip；最终独立 reviewer 复跑也为 8 pass、0 skip。
- `scope-and-privacy` standalone 子测：实际执行 1 个、1 pass。
- `npm run typecheck`：初版及修复合并后均退出 0。
- 完整离线 runner：退出 0；canonical-cache checker：初版及修复合并后均退出 0；`newInferenceCalls = 0`。最终独立 reviewer 复跑 canonical checker 退出 0、newInferenceCalls 为 0。本交接未提供 runner/checker 调用的完整 argv，故不编造具体命令行。
- 历史完整表与 task-start `92b4251` 精确一致；其余 40 个 evidence 文件全部保护，protected map 覆盖 65 个路径。
- 合成夹具上实际 checker 正控先通过；随后分别降低 missedTargetSeconds、删除超 2 s 泄漏事件、跳过重建校验的三类篡改，实际 checker 均退出 1。
- canonical 数据上降低 long-pool missedTargetSeconds、跳过 reconstruction 的篡改，实际 checker 也分别退出 1。独立审计确认 portable mutation controls 有实际判别作用。
- 初版完整 runner 重复执行的报告 SHA-256 为 `6d0bf5d7582f2301d24a6289996ef1071a9dcc6f33203bee903ede6e3903e24b`，当时重复运行后 git diff clean；该 SHA 现已被修复版取代，仅保留为历史 provenance，不代表当前报告。
- 当前修复版报告 SHA-256 为 `63e91a645f41b4197307c904d766332ea59f959dbdefc4db036f6db2fc22d140`。
- anti-drift：初版 5 个实现文件通过；修复合并后 5 个 code/doc/evidence 文件通过。ADR checker 判定为 `DISCLAIMED`。
- `verify-run`：NOT-EVALUATED，`no-scoped-command-declared`；`verify-rerun`：NOT-EVALUATED，`verify-state-missing`。两者均不记为通过。
- registry `--check`：退出 1，与 pristine develop 的 self-canary failure 相同，不记为 green；`--scan`：universe 0，not applicable，不冒充适用范围内通过。
- full suite：NOT RUN。未声称 full suite 通过。develop 仅合入 task worktree，代码未合入 develop，DoD 未满足。

### 独立审计发现、修复与最终复核

- 首次独立审计发现两个必须修复的 guarding defects：显式相邻 targetRuns 可拆分连续段而额外获得 1 s 宽恕；继承的 long-probe source hashes 未强制校验。初次审计不质疑当前 canonical scores，但不能因此忽略守护缺陷。
- 两项均已在 `ccc5802` 修复：防止显式相邻 targetRuns 分拆宽恕额度，并强制继承的 long-probe 源哈希绑定。新增覆盖包含这两项，以及 median 与 paused-target 情形；仍为 8 个具名测试，未通过增添跳过项获得通过。
- 修复后将 develop 合入 task worktree（`67130d7`）并执行上述复验；最终独立 reviewer 通知确认两项 findings 均在 `ccc5802` CLOSED。该结论仅指这两项发现的复核关闭，不冒充全量 suite 或整体 DoD 已通过。
- 独立 reviewer 比较 `b47787d`：priority 完全不变；longPool 除新增 inherited bindings 外完全不变。canonical metrics 保持下列原读数。

### 历史三口径对照

- 原始事件总数 / 原始秒数：B0 = 15 / 4.36 s；B1 = 11 / 2.54 s；B2 = 11 / 6.4 s。
- 保留逐记录、场景、起止及三口径完整历史表，并明确三种口径的排序与量级差异。
- B0 原始口径分布：P1/P2 = 14 条，P4 = 1 条，P3 = 0 条；原始口径的 P3 零值不外推为无泄漏。
- 旧 P3 B0 增益归一化读数 = 0.34 s；`constructed-B-then-C` = 6 条。

### 新主次判据读数

以下 pilot 读数采用新目标段实测中位增益口径，单位均为秒，B0/B1/B2 顺序一致：

| pilot 指标 | B0 | B1 | B2 |
| --- | ---: | ---: | ---: |
| missedTargetSeconds | 0 | 0 | 0.10 |
| forgivenTotalSeconds | 1.24 | 2.08 | 3 |
| leakSeconds | 9 | 6.3 | 7 |

- 报告包含逐记录主判据、`runsWithMiss>1s`、leak 事件数及事件清单；本节不另行杜撰交接未列出的计数。
- pilot 三臂均无单次 >2 s 泄漏事件，但都超过本 pilot 听时长对应的总泄漏预算 2.02 s；超过量分别为 B0 6.98 s、B1 4.28 s、B2 4.98 s。无单次违约不等于总预算达成。
- pilot 主判据 B0 与 B1 并列 0 s，均比 B2 少漏 0.10 s；主判据并列时按次判据 B1 优于 B0，因此主判据优先的 pilot 顺序为 B1、B0、B2。不得用次判据掩盖主判据恶化。
- 长目标池主判据：B0 missedTargetSeconds = 21.82 s；B2 = 17.44 s；该口径下 B2 比 B0 少漏 4.38 s。报告提供分桶与总体读数，并披露 ±6 dB 阈值敏感性全表及排序反转，不宣称阈值稳健的全面优势。
- 长目标池独占非目标标签支持为零；不据此声称拒绝能力已获验证，不把无标签支持当作通过泄漏能力验证。
- 下一版路由/判决改动必须以不恶化主判据为前提。

### 长目标池缓存清点与重建

- 实际不可变缓存包含 306 个 model-block WAV + 32 个完整输出 WAV = 338 个 WAV 总文件；不是 338 个 model-block WAV。独立审计确认该 306 + 32 库存。
- 已校验 16 条输入 SHA、306 个 block SHA；重放全部 306 个模型 block，32/32 完整输出重建的 outputSha256 与绑定值一致。
- 以上是离线重算与哈希一致性的实际证据，不等于满足 AC10 的“338 个 block WAV”字面要求。AC10 保持未勾；本记录不重写 Proposal、Plan、AC 或 Author note 中的原计数要求。

该轴仍暗,理由:本任务完成离线指标复算与哈希重建校验，但未运行可解释的架构内在维度或几何漂移测量，不把功能测试计数冒充 L_D/L_G。

## Needs-Human

> 历史记录（2027-01-02，计数争议已解决）：以下三条原文保留作 provenance，不再表示当前阻碍、待裁定事项或状态变更指令。既有 `## Author correction — AC10 的库存计数（任务作者，2027-01-02）` 已将 AC10 更正为 306 个 model-block + 32 个完整输出，未放宽逐条哈希要求；独立 AC10 复核现已 PASS，见末尾 Continuation verification。前文 Evidence 中“AC10 未勾/338 个 block”的表述同属当时历史快照。当前仅补勾更正后的 AC10，任务保持 ready；full suite 与 develop 集成边界不因此改变。

- 阻碍原因：AC10 的源文件计数前提与不可变缓存实际库存不符。原文要求 338 个 model-block WAV，实际为 306 个 model-block WAV + 32 个完整输出 WAV（338 个 WAV 总文件）；306 个 block 已全部重放，32/32 完整输出重建哈希一致。这些实测事实不能替代 338 个实际模型 block 的字面要求，需要 owner 裁定，而不是继续实现即可满足。
- 待 owner 决定：是否接受“306 个 model-block + 32 个完整输出、全部绑定哈希一致”的库存及其重建证据，并另行授权相应契约处置；或者提供经授权的 338 个实际 model-block 数据集及 bindings。执行者不自行放宽或重写 AC，不添加豁免，不将 AC10 勾为通过。
- 当前边界：保持 AC1–9 与 AC11 已勾、AC10 原文未勾，共 10/11。两项审计发现经最终独立复核关闭，但 full suite 未运行，代码未合入 develop，DoD 未满足。正文刷新读回确认后按授权另以 status-only CAS 停泊 needs-human，不标记 done；本节保留为最终停车理由。

## Author correction — AC10 的库存计数（任务作者，2027-01-02）

我当初用 `ls .quay/long-target-outputs/*.wav | wc -l` 得到 **338** 就把 AC10 写成"338 个 block WAV"，但实际库存是 **306 个 model-block WAV + 32 个完整输出 WAV**（338 是 WAV **文件总数**）。执行者已把 306 个 block 全部重放、32 个完整输出逐条重建且 **32/32 哈希一致**——这正是该 AC 要证明的东西，只是我对文件的分类数错了。

据此把 AC10 改为实际库存与可核验的哈希条件；**不放宽任何实质要求**（重建必须逐条哈希一致，任一不一致即 fail）。其余 AC 1–9、11 的勾选与原文不变。

## Continuation verification — 2027-01-02

来源：以下执行与独立复核结果由 coordinator 提供；本 ABI worker 仅负责本次窄范围正文更新及 ABI 读回，未在本会话执行这些命令或独立重算。工作目录为 `/data/home/yale/work/wesep-js-worktrees/gap-target-miss-priority-metric`。develop 已合入任务 worktree，代码 HEAD `e1b02bc`；随后文档澄清提交 `dd2a877` 仅纠正 stale owner-adjudication 说明，未改指标或可执行文件。预注册 `d7770fc` 为首次实现 `b47787d` 的祖先。

### 续做命令与结果

| 命令 | coordinator 提供的结果 |
| --- | --- |
| `node tools/experiments/cascade/turn-taking-wrong-person.mjs` | exit 0；`newInferenceCalls = 0`；重跑前后报告逐字节一致 |
| `node tools/experiments/cascade/check-turn-taking-wrong-person.mjs --report evidence/cascade/turn-taking-wrong-person.json` | exit 0；canonical-cache-rederivation 通过；`dd2a877` 后再次 exit 0 |
| `node --import tsx --test test/turn-taking-metric.test.ts` | exit 0；8 pass / 0 fail / 0 skip |
| `node --import tsx --test --test-name-pattern='^scope-and-privacy:' test/turn-taking-metric.test.ts` | exit 0；standalone 1 pass / 0 skip |
| `npm run typecheck` | exit 0 |

报告 SHA-256 保持 `63e91a645f41b4197307c904d766332ea59f959dbdefc4db036f6db2fc22d140`。coordinator 另报 fresh assertions：AC3 历史 37 行、B0/B1/B2 原始事件数/秒为 15/4.36、11/2.54、11/6.4；AC4 为 14+1+0、P3 normalized 0.34、constructed 6；AC5 contrast 4.04；AC6 敏感性表 pilot 9 行 + long 6 行；AC8 逐记录 39 行，排序 B1、B0、B2；AC9 leak 9/6.3/7 s，总预算 2.02 s，三臂预算达成均 false。以上不改变其余 AC 勾选或要求。

### 独立 AC10 复核 — PASS

coordinator 转交的独立 reviewer 结果（代码 HEAD `e1b02bc`）：16/16 输入哈希通过，306/306 distinct model blocks 全部从缓存重放（B0 296 / B2 10）；32/32 完整输出在内存重建，同时匹配缓存完整输出及 frozen `long-target-probe.json` 按 record+arm 绑定的 `outputSha256`。磁盘覆盖恰为 338 = 306 + 32，无额外项或重复；32/32 分桶同时匹配 baseline 与独立 target-run 计算。独立中位增益为 B0 `0.17797129749134313`、B2 `1`；独立 WAV/RMS/aggregation 内存重算 PASS，独立 canonical checker exit 0，`newInferenceCalls = 0`。65 个 protected files 与 16 个历史 sections 未变。

| 长目标池分桶 | 每臂记录数 | B0 missedTargetSeconds / leakSeconds | B2 missedTargetSeconds / leakSeconds |
| --- | ---: | ---: | ---: |
| ≥20 s | 2 | 3.72 / 0 | 3.84 / 0 |
| 8–12 s | 4 | 10.62 / 0 | 6.42 / 0 |
| <8 s | 10 | 7.48 / 0 | 7.18 / 0 |
| 总体 | 16 | 21.82 / 0 | 17.44 / 0 |

长目标池无 labelled non-target，`rejectionCapabilityEvaluated = false`；零泄漏读数不代表拒绝能力验证成功。文档提交发生在独立审计开始后；coordinator 在文档提交后复跑 canonical 与 scope 检查，均 exit 0。基于该独立结果，仅将既有 author-corrected AC10 由未勾改为已勾，不改其文字、不加豁免。

### 未通过项与集成边界

- anti-drift：OK，5 files / 6 Touches；dark-axis checker 当前免责声明状态为 `DISCLAIMED`，原免责声明逐字保留。
- `verify-run`：NOT-EVALUATED，`no-scoped-command-declared`；`verify-rerun`：NOT-EVALUATED，`verify-state-missing`，均不记为通过。
- registry `--check`：worktree 与 baseline 均 exit 1，因缺少 Quay plugin known-sample，develop 无该 plugin 路径；`--scan` universe 0，not applicable，不记为 green。
- **full suite：NOT RUN。develop 集成 DoD 仍待 DRIVER 完成。** develop INTO task worktree 不等于实现 INTO develop；可执行结论文字已在报告中，不据此声称集成完成。
- 本次仅更新任务正文：补勾 AC10、标记计数争议历史已解决、移除 stale driver-owned Blocker 并追加本续做记录；保留其余要求与历史。任务保持 `ready`，不执行 done/promote/gate，不改变状态。
