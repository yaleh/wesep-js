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

- [ ] `node --import tsx --test test/target-decision-offline.test.ts` 退出 0，六个具名子测实际执行、0 skip。
- [ ] 复算命令退出 0，写出 `evidence/cascade/target-decision-offline.json`，并断言 `newInferenceCalls = 0`。
- [ ] **基线复现**：`baseline` 打分的判定与既有记录中的 keep/unknown 逐样本一致（不一致即 fail，不允许"近似"）。
- [ ] 报告对 8 条 `overlap-snr-*`（calibration + heldout）逐条给出三种打分的 `overlapTargetRecall`、`soloTargetFalseReject`、AUC；并给出总体对照表。
- [ ] 报告显式结论：`perWindow` 与 `selfEnroll` 是否在**不增加 soloTargetFalseReject**（容差 ≤2 个百分点）的前提下提高 `overlapTargetRecall`；不满足就写 `no_go`，并明确"不进入 P0-2"。
- [ ] `node tools/experiments/cascade/check-target-decision-offline.mjs --report evidence/cascade/target-decision-offline.json` 退出 0；把 baseline 读数篡改成"已经有效"的 fixture 必须非零拒绝。
- [ ] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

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
