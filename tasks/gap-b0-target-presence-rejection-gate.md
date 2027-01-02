---
id: gap-b0-target-presence-rejection-gate
title: B0 + 独立目标存在拒绝门（保守非对称判据，零训练，看能否把轮流说话错人砍半且不伤重叠）
status: needs-human
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-turn-taking-wrong-person-primary-metric
---
## Proposal

owner 的结论（已被数据支持）：B0 的短板是**轮流说话时泄漏他人语音**，不是算力。实测 `source-window-source-5`（目标完全缺席、全是他人）：B0 输出是输入的 **−20.1 dB、相关系数 −0.63（反相）**，仍有 31.7% 样本非零 —— 也就是"该拒绝时没拒绝"。而 **WeSep 本身没有拒绝能力**（分离器总有输出），所以这个门必须**独立**于 WeSep。

本任务做**最小实验**：在 B0 前面加一个**保守的拒绝门**，看能否在不伤重叠的前提下把轮流说话错人压下去。**不需要训练。**

设计要点（关键是不许伤重叠）：

- 门的输入只用**与目前路由相同的 CAM++ 1.5 s 窗嵌入**与 Pyannote 七类的**概率**（不是 argmax），因此零新增模型。
- **非对称判据**：只在"**高置信是他人**"时才拒绝——同时要求
  1. `score < τ_reject`（比现行 0.3 更严的下界，因为这里要的不是"是否目标"而是"确定不是目标"），且
  2. 重叠证据弱（`p(双人) < p_small`，或 Pyannote 判为单人/静音），
  只有两条同时成立才置零；任一条不满足就**保持 B0 原样**（照常送 WeSep）。
- 这样做是为了保证"重叠段不被误拒"——重叠段恰恰是 `p(双人)` 较高或 score 偏低的位置，第二条会把它保护住。
- `τ_reject` 与 `p_small` **预注册**：由 `gap-turn-taking-wrong-person-primary-metric` 的读数选一个**不看本任务结果**的值（例如使拒绝覆盖率对应的 duty 下降 ≤5%），冻结后不许改。

评测：复用既有 pilot heldout 13 条（B0 的 canonical 输出已存在，但加门后需一次新推理，只在被拒绝的样本上置零——**注意**：置零不需要推理，只有"被门放过"的样本才走原 B0 路径，故可用既有 B0 输出与门掩码离线合成，**零新增推理**；若实现上必须重跑，则限制在 13 条 × 1 臂）。

## Plan

1. 红先行 `test/b0-reject-gate.test.ts`，六个具名子测：(a) 高置信他人 + 无重叠证据 ⇒ 置零；(b) 高置信他人 + 有重叠证据 ⇒ **不置零**（保护重叠）；(c) 低置信 ⇒ 不置零（保守）；(d) 门掩码在构造 fixture 上与预期逐样本一致；(e) 门不得看一眼 GT 标签（负控）；(f) 掩码合成后目标段样本逐样本不变（只允许在掩码内部改动）。
2. 实现：优先**离线合成**——读既有 B0 canonical 输出 + 门掩码，产出 gated 输出；`newInferenceCalls` 必须为 0。若某记录缺 B0 canonical 输出，如实在报告中列出并排除（不得补推理）。
3. 主判据取自 `gap-turn-taking-wrong-person-primary-metric` 的**增益归一化错人秒数**；并列报告重叠段交付率与 GT 重叠 SI-SDRi（口径同 `metric-corrections`）。
4. 产出 `evidence/cascade/b0-reject-gate.json` + docs；旧报告与钉住文件字节不动。
5. ⚠️ 不得修改钉住文件（`codeBindings()` 18 文件 + reader map 20 文件）；实现全部落新增文件。

## Acceptance Criteria

- [x] `node --import tsx --test test/b0-reject-gate.test.ts` 退出 0，六个具名子测实际执行、0 skip。
- [x] 门参数 `τ_reject` / `p_small` 在报告中标注为**预注册**（含注册时刻、依据、以及"该值来自主判据任务读数、与本任务结果无关"的说明）；冻结后不得更改，扫参全表披露但不挑最优。
- [x] 合成命令退出 0，写出 `evidence/cascade/b0-reject-gate.json`，断言 `newInferenceCalls = 0`；逐记录给出掩码覆盖率、命中秒数、被拒绝的独占非目标秒数。
- [ ] **主结果（主判据优先）**：按 owner 优先序，**先看漏听**——`missedTargetSeconds`（口径取自 `gap-target-miss-priority-metric`：增益归一化、整段合计最多 1 s 宽恕、段内计罚）相对 B0 基线**不增**：绝对增量 ≤ **+0.5 s**，且 `runsWithMiss>1s` 的段数不增加。**不满足即 `no_go`，无论错人降多少。**
- [ ] **次结果**：`leak` 总秒数下降 **≥30%**（目标 ≥50%，绝对值与百分比并列），且同时满足**单次 ≤2 s、总 ≤10 s / 10 分钟**；GT 重叠 SI-SDRi 变化 ≤0.5 dB 仅作诊断。次判据不得用来掩盖主判据的恶化。
- [x] 报告逐条列出被拒绝的区间与对应 WAV 时间戳，供人耳复核（私有路径只在私有产物中，公开报告只含哈希与相对时间）。
- [x] `node tools/experiments/cascade/check-b0-reject-gate.mjs --report evidence/cascade/b0-reject-gate.json` 退出 0；把"重叠段交付率下降"篡改成 ≤2 个百分点、或把错人秒数改小的 fixture 必须非零拒绝。
- [x] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告合入 develop，并明确回答：**在不动分离器、不训练的前提下，一个保守的拒绝门能否把轮流说话错人砍半而不伤重叠**。若能，写明门的参数与代价（被误拒的目标秒数），并给出"B0 + 门"相对 B2 的完整对照；若不能，写明失败落在哪一侧（拒不掉 / 伤了重叠），并说明下一步只能靠训练型目标存在判定。两种结果都保留全部逐记录读数与预注册参数。

## Touches

- `tools/experiments/cascade/b0-reject-gate.mjs` (new)
- `tools/experiments/cascade/check-b0-reject-gate.mjs` (new)
- `test/b0-reject-gate.test.ts` (new)
- `docs/experiments/b0-reject-gate.md` (new)
- `evidence/cascade/b0-reject-gate.json` (new)
- `tasks/gap-b0-target-presence-rejection-gate.md`

## Author amendment — 验收改为「漏听不增为主、错人降低为次」（任务作者，2027-01-02）

owner 明确产品优先序：**先尽可能不漏目标（每段合计最多 1 s 边界损失可接受），再尽量滤他人与噪声（单次 ≤2 s、总 ≤10 s/10 分钟）**。原 AC 把"错人降 ≥50%"当主结果，与该优先序相反，属作者错误。本次修正：

- **主结果**：`missedTargetSeconds` 相对 B0 基线不增（≤ +0.5 s 绝对增量，且 `misses>1s` 段数不增）——不满足即 `no_go`，即使错人降得再多。
- **次结果**：`leak` 降 ≥30%（目标 ≥50%），且不违反单次 ≤2 s / 总 ≤10 s per 10 min 预算；GT 重叠 SI-SDRi 变化 ≤0.5 dB 降为诊断项。
- 口径来源：`gap-target-miss-priority-metric`。若该口径尚未落地，主判据基线取 B0 在同一批记录上的 `missedTargetSeconds` 实测值并在报告中列明。
- **不变**：门的保守非对称设计、预注册参数、零新增推理（离线合成）、零钉改动、不放宽任何阈值。**worker 在 AC 行尾追加的口径引用保留**（本修订只换判定顺序，不删其内容）。

## Evidence

证据来源与范围（2027-01-02）：以下实施、命令退出码与实验读数由实现协调者提供；本次 ABI 记录者未自行运行这些实验或测试。独立代码审计仍在进行，不声称独立审计通过。本次仅据所提供的已验证基础设施/证据读数勾选 AC1、AC2、AC3、AC6、AC7、AC8；原 AC 文字与要求全部保留，AC4、AC5 保持未勾，任务状态保持 ready，不 complete、不 promote、不运行 acceptance gate。

### 实现、预注册与基础设施验证

- 实现提交：`dfe02ed`；预注册提交：`72e4d7b`（`2027-01-02T04:52:11Z`）；文档 preflight 提交：`6df4492`。
- 参数 `tauReject = .10`、`pSmall = .10` 在门结果产生前冻结。完整 3×3 敏感性表全部披露，未根据结果重调参数。保守设计余量由上游增益归一化后的低增益诊断提供动机，不声称参数经过校准，也不声称有 duty 保证。
- 离线合成退出 0，覆盖 13/13 heldout primary 记录，共 121.2 s，`newInferenceCalls = 0`；报告包含逐记录掩码覆盖、命中秒数、被拒绝独占非目标秒数以及逐区间 WAV 时间戳。公开产物仅保留哈希与相对时间，私有路径留在私有产物。
- `node --import tsx --test test/b0-reject-gate.test.ts`：11 passed / 0 failed / 0 skip；六个要求的具名子测及补充控制实际执行。
- `npm run typecheck`：退出 0。`scope-and-privacy` 子测通过；协调者确认全部基线代码、基线证据与 pinned maps 字节未改。
- `node tools/experiments/cascade/check-b0-reject-gate.mjs --report evidence/cascade/b0-reject-gate.json`：退出 0，模式 `canonical-cache-rederivation`。该退出码证明报告可重算与证据自洽，不等于实验结果满足 AC4/AC5。
- Tamper CLI：正控 fixture 先退出 0；将真实大于 2 个百分点的重叠交付损失改写为 2 个百分点，或将 B0 泄漏读数改小，两种负控均退出 1，由 rederivation 拒绝。

### 主判据 fallback 读数与未消除的口径差异

- 本实验预注册 fallback 使用 pooled frozen B0 gain、每记录最多 1 s 且仅边界损失可宽恕、按 raw miss 统计 recordings 数。新读到的上游草案则使用 placement 合并后的 GT 目标连续段，以及目标段实测中位增益。canonical 漏听指标尚未落地，不能保守地将两者等同。
- 以下仅为预注册 fallback 的 B0 / gated 读数，**不是 canonical 上游验收结论**：`missedTargetSeconds = .60 / .60 s`；raw miss `1.16 / 1.40 s`；forgiven `.56 / .80 s`；interior miss `.60 / .60 s`；raw-miss >1 s recordings `0 / 0`。
- 因上述归一化、分段单位、宽恕位置与计数口径差异尚未解决，**AC4 保持未勾，不声称 canonical 主判据通过**。

### 次判据、重叠诊断与 B2 对照：诚实 no_go

- 全场景 leak：B0 `9.04 s` → gated `8.80 s`，下降 `.24 s / 2.65487%`，**不满足 ≥30%**。
- turnTaking leak：`6.94 s` → `6.88 s`。
- 最大 leak event：`1.96 s`，满足单次 ≤2 s；但总量归一化为 `43.56436 s / 600 s`，**不满足 ≤10 s / 10 min**。
- 重叠交付率：`100%` → `93.87755%`，下降 `6.12245` 个百分点；被拒绝目标 `.24 s`，在上述 fallback 中属于被宽恕的边界损失，不将该宽恕等同于上游 canonical 口径。
- pooled overlap SI-SDRi：`4.118571` → `4.082525 dB`，变化 `-.036046 dB`，仅作诊断，不用于掩盖漏听或泄漏判据。
- B2 对照：leak `7.04 s`，fallback miss `.28 s`，raw-miss >1 s recordings `1`，overlap delivery `71.86384%`，SI-SDRi `-.601367 dB`。B2 的 miss 同样只标为本实验 fallback，不冒充 canonical 上游指标。
- 完整 9 行参数网格全部为 `no_go`，不挑最优。**AC5 已由实测证明不通过，保持未勾。** DoD 允许记录负结果，但不会使要求实际改善的 AC5 自动通过；本次不自动完成任务，不声称已满足集成或全部 DoD。

### Driver 与外层验证读数

- `verify-run`：退出 0，但 classification 为 `not-evaluated / no-scoped-command-declared`；`verify-rerun`：退出 0，但为 `not-evaluated / verify-state-missing`。两者均不记为通过。
- merge develop：already up to date；该同步读数不等于任务实现已 fan-in 或完成。
- required registry `--check`：退出 1，缺少 known-sample 校准载体 `plugin/scripts/quay-deliver.ts`，不是发现 bare pin；不记为绿色。
- registry `--check-delta`：退出 3，`not-evaluated`，无 `plugin/scripts` universe；不记为通过。
- registry `--scan`：universe 0、44 carriers、0 refs，带 warning；不声称绿色校准或通过。
- anti-drift：退出 0，5 actual files / 6 globs，读数取得于本次任务正文更新之前，不外推为更新后的重新验证。
- 未运行 full suite，未运行 fan-in；独立代码审计仍在进行。

该轴仍暗,理由:本任务验证离线信号拒绝门与实验读数，未取得适用的架构漂移或结构轴量测；不把测试计数冒充架构读数。

## Final verification

证据来源与范围（2027-01-02）：以下修复、执行与独立 reviewer follow-up 结果由协调者提供；本次 ABI 记录者仅执行任务读写与状态检查，未自行运行实现测试。此前 Evidence 保留为历史记录；本节更新独立审计进度与修复后验证，不改写原要求、不增加任何 AC 勾选。

- 修复提交 `a314842` 处理独立审计确认的两项缺陷：(1) unknown holes 先前会制造虚假的宽恕边界；(2) 过宽的 runtime freeze 先前会阻挡无关的后续源码/测试。
- 精确 unknown-hole 回归现计罚 `.8 s`，宽恕为 0；非帧对齐的 unknown 能量被排除，不污染已知归属的能量判定。
- `checkScope` 现保护历史证据与要求保护的 maps，不冻结无关源码或测试；该收窄不放宽历史证据与 required protected maps 的保护。
- worker 在修复后重跑离线合成，退出 0；`node --import tsx --test test/b0-reject-gate.test.ts` 为 13 passed / 0 failed / 0 skip；`npm run typecheck` 退出 0；canonical checker 退出 0。13 条 pilot 的全部数值读数及 `no_go` 结果不变，报告仅更新 runner implementation binding。
- 独立 reviewer 对 `a314842` 完成只读 follow-up：确认上述两项缺陷均已修复，窄 diff 内未发现新的回归；独立重跑任务测试同为 13 passed / 0 failed / 0 skip。reviewer **未重跑 canonical checker、typecheck 或 full suite**；此结论仅限该窄 diff 与所述独立测试，不外推为全量集成认证。
- 文档 follow-up 提交：`7a82774`。
- 修复后再次运行 `--verify-run` / `--verify-rerun`，仍分别为 `not-evaluated / no-scoped-command-declared` 与 `not-evaluated / verify-state-missing`，不记为通过。
- 未运行 full suite，未调用 fan-in；分支与报告仍未落地，留待审阅。Touches 仍为 5 actual / 6 declared。
- 前文独立成行的 dark-axis 声明原样保留；worktree checker 已验证状态 `DISCLAIMED`，不以测试计数代替架构读数。
- AC1、AC2、AC3、AC6、AC7、AC8 保持已勾；AC4、AC5 保持未勾。后续 Needs-Human 记录是本次停车依据；前文 Evidence 中关于 ready 的说明保留为上次写回时的历史状态，不代表本次最终状态。

## Needs-Human

- 阻碍原因：冻结候选不能满足要求实测成功的次判据 AC5：leakage reduction `2.65487% < 30%`，总泄漏 `43.56436 s / 600 s > 10 s` 预算；完整 9 行预注册参数网格全部为 `no_go`，GT-overlap delivery 下降 `6.12245` 个百分点。此为实证失败，不是基础设施通过即可消除的问题。
- AC4 继续不予声称：预注册的 per-record pooled-gain fallback 尚未证明等价于未落地的 canonical placement-run / median-gain 漏听定义，不能用 fallback 数字代替 canonical 验收。
- 即使 DoD 允许负结果报告，执行者也不得豁免要求经验成功的 AC、改变要求或事后调参以取得通过；原 AC4、AC5 文字与未勾状态全部保留。
- 需要 author 裁定失败实验的处置，以及 canonical fallback 语义；分支与报告保持未落地以供审阅。本任务停泊 needs-human 等待裁决，不 complete、不 promote，不声明全部 DoD 或集成已通过。

## Blocker

**2027-01-02T05:16:02.234Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 6/8，剩余未勾 2）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：b371bfd9-9d7d-4338-bf9f-64e49e3ed840



## Final disposition — 实证失败，结案保留负结果（owner 裁定，2027-01-02）

- 人 yale 裁定：本任务**按 superseded 结案**，保留全部扫参与负结果。
- **实测结论（预注册 9 个参数点全为 no_go）**：
  - leak 降幅 **2.65%**（要求 ≥30%）
  - 总泄漏 **43.56 s / 600 s**（预算 10 s / 600 s）⇒ **超预算 4.3 倍**
  - GT 重叠交付率下降 **6.12 个百分点**
- **这个失败有诊断价值**：B0 的泄漏**不是路由错误，而是 WeSep 自身的发射**——它在非目标语音上照样输出（实测 `source-window-source-5`：−20.1 dB、相关系数 −0.63），因此在**路由层加任何门都压不住**：门只能决定"送不送"，而泄漏发生在"送进去之后"。
- **因此本任务否决的是"路由层拒绝门"这一条路**，不是"B0 不可救"。剩余两条（均需另立任务，不在本任务范围）：
  1. **输出域验证**：分离之后判"这段输出是不是目标"，不合格置零——触发条件应针对**所有非高置信目标段**，而不是原先 P0-2 定义的"低置信窗"；
  2. **训练型目标存在判定**（personal VAD / TS-VAD），在送之前判。
- **保留**：7/8 AC 原文与未勾状态（6/8 已勾）、9 行预注册参数网格全表、per-record pooled-gain fallback 的语义未证实声明、分支与报告（未落地）供审阅。
- **不做**：不改门设计、不事后调参、不放宽任何阈值、不勾选剩余 AC、不声明 DoD 通过。