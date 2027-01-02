---
id: gap-turn-taking-wrong-person-primary-metric
title: 轮流说话错人秒数升级为主判据（三口径并列，零推理回评 B0/B1/B2）
status: ready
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

- [ ] `node --import tsx --test test/turn-taking-metric.test.ts` 退出 0，五个具名子测实际执行、0 skip。
- [ ] 回评命令退出 0，写出 `evidence/cascade/turn-taking-wrong-person.json`，断言 `newInferenceCalls = 0`。
- [ ] 报告复现既有事件总数与原始秒数：B0 = 15 条 / 4.36 s、B1 与 B2 各自的既有读数（容差 ±0.02 s），并**逐条列出**每个事件的记录、场景、起止、时长、三口径读数。
- [ ] 报告证明"B0 的错人全部在轮流说话段、P3 重叠段为 0"这一分布（逐场景计数表）。
- [ ] 三种口径的排序差异必须显式写出：若归一化后 B0 与 B2 的排序或量级发生改变，报告须给出改变幅度；不得只报主判据。
- [ ] 主判据阈值预注册（含注册时刻与依据）并披露 ±6 dB 敏感性全表；`node tools/experiments/cascade/check-turn-taking-wrong-person.mjs --report evidence/cascade/turn-taking-wrong-person.json` 退出 0，把 B0 的归一化读数篡改为"显著更低"的 fixture 必须非零拒绝。
- [ ] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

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
