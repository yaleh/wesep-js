---
id: gap-b0-target-presence-rejection-gate
title: B0 + 独立目标存在拒绝门（保守非对称判据，零训练，看能否把轮流说话错人砍半且不伤重叠）
status: ready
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

- [ ] `node --import tsx --test test/b0-reject-gate.test.ts` 退出 0，六个具名子测实际执行、0 skip。
- [ ] 门参数 `τ_reject` / `p_small` 在报告中标注为**预注册**（含注册时刻、依据、以及"该值来自主判据任务读数、与本任务结果无关"的说明）；冻结后不得更改，扫参全表披露但不挑最优。
- [ ] 合成命令退出 0，写出 `evidence/cascade/b0-reject-gate.json`，断言 `newInferenceCalls = 0`；逐记录给出掩码覆盖率、命中秒数、被拒绝的独占非目标秒数。
- [ ] **主结果（主判据优先）**：按 owner 优先序，**先看漏听**——`missedTargetSeconds`（口径取自 `gap-target-miss-priority-metric`：增益归一化、整段合计最多 1 s 宽恕、段内计罚）相对 B0 基线**不增**：绝对增量 ≤ **+0.5 s**，且 `runsWithMiss>1s` 的段数不增加。**不满足即 `no_go`，无论错人降多少。**
- [ ] **次结果**：`leak` 总秒数下降 **≥30%**（目标 ≥50%，绝对值与百分比并列），且同时满足**单次 ≤2 s、总 ≤10 s / 10 分钟**；GT 重叠 SI-SDRi 变化 ≤0.5 dB 仅作诊断。次判据不得用来掩盖主判据的恶化。
- [ ] 报告逐条列出被拒绝的区间与对应 WAV 时间戳，供人耳复核（私有路径只在私有产物中，公开报告只含哈希与相对时间）。
- [ ] `node tools/experiments/cascade/check-b0-reject-gate.mjs --report evidence/cascade/b0-reject-gate.json` 退出 0；把"重叠段交付率下降"篡改成 ≤2 个百分点、或把错人秒数改小的 fixture 必须非零拒绝。
- [ ] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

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
