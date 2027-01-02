---
id: gap-target-decision-output-domain-separation
title: P0-2：低置信窗先分离再用输出域重打分（叠加探针 24 条同口径对照）
status: superseded
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-target-decision-per-window-self-enrollment
---
## Proposal

B2 的判决是"先判后分"：重叠处 `score<0.3` ⇒ 样本被静音，**分离器从未看到它**（实测 12 条 zh 有 3 条 `modelCalls=0`）。文献侧的修法是"**用分离后的信号做判决**"（TS-SEP arXiv:2303.03849；联合训练 separation+personal VAD arXiv:2106.14371）。

本任务实现 **P0-2**：把低置信窗先送进 WeSep，再用**分离输出**的嵌入与注册比对决定去留。分离后重叠被去掉，嵌入污染显著降低；代价是只在低置信区花算力。

前置：`gap-target-decision-per-window-self-enrollment`（P0-1/P0-3）必须先给出"低置信"的定义与是否值得继续；本任务**在该任务判定进入 P0-2 后才执行**（依赖边已声明）。

评测素材与口径必须与既有叠加探针一致，便于同表对照（不重造素材）：

- 24 条叠加记录：3 个长目标（file-001/002/003）× 4 档 SNR（−5/0/+5/+10）× zh/en，构造规则完全复用 `gap-long-target-overlap-overlay-probe`（3 s 干扰、两侧 ≥3 s 干净目标、精确 placement 标签、float32→PCM16、外叠区间逐样本 bit-exact）。
- 基线读数取自 `evidence/cascade/long-target-overlay-probe.json`（B0 / B2 / B2′ 同口径）。

## Plan

1. 红先行 `test/target-decision-output-domain.test.ts`，五个具名子测：(a) 门控规则在构造 fixture 上先输出"低置信"再走分离，顺序正确；(b) 分离输出嵌入打分与混合窗打分可区分（正臂：分离后目标得分上升）；(c) 门控阈值必须在看结果前**预注册**并写入报告；(d) 未触发分离的样本不得被改动（负控）；(e) 标签仍只来自 placement，模型输出不得进标签。
2. 新增只读模块 + runner：对 24 条记录执行「VAD → 逐窗打分 → 低置信窗送 WeSep → 输出域重打分 → 决定保留/静音」，其余样本沿用既有 B2 路由。
3. **预注册门控**：阈值取 `gap-target-decision-per-window-self-enrollment` 推荐打分下的低分位（例如使 duty 落在 ≤0.25），冻结后不许中途改；扫参全表披露但不挑最优。
4. 产出 `evidence/cascade/target-decision-output-domain.json` + docs；旧报告（含 overlay probe 报告）字节不动。
5. ⚠️ 不得修改钉住文件（`codeBindings()` 18 文件 + reader map 20 文件），不得改既有 done 任务的产物；实现全部落新增文件。

## Acceptance Criteria

- [ ] `node --import tsx --test test/target-decision-output-domain.test.ts` 退出 0，五个具名子测实际执行、0 skip。
- [ ] 门控阈值在报告中标注为**预注册**（含注册时刻与依据），且 duty 落在预设上限内（≤0.25）；越界即 fail，不允许事后调阈值。
- [ ] 实跑命令退出 0，写出 `evidence/cascade/target-decision-output-domain.json`；24 条记录逐条给出 GT 重叠窗口 SI-SDRi、重叠内交付率、错人、duty。
- [ ] 同表并列 `long-target-overlay-probe` 的 B0 / B2 / B2′ 读数（不重跑、直接引用其报告与 SHA）；断言旧报告 `long-target-overlay-probe.json` 字节 SHA 前后不变。
- [ ] 报告给出明确判定：输出域重打分相对 B2 是否**同时**改善两点——重叠内交付率提高 ≥10 个百分点、且 GT 重叠 SI-SDRi 提高 ≥2 dB；未同时满足则写 `no_go` 并保留读数，不得只报有利的一项。
- [ ] `node tools/experiments/cascade/check-target-decision-output-domain.mjs --report evidence/cascade/target-decision-output-domain.json` 退出 0；把某条记录的 SI-SDRi 抬高、或把 duty 改到上限内的 fixture 必须非零拒绝。
- [ ] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告合入 develop，且明确回答：**"先分后判"在长录音持续重叠上是否把重叠内交付从 ~48% 拉回来**。若是，写明恢复幅度与代价（duty、错人）；若否，写明失败在判决还是分离（用输出域得分分布证据区分），并据此给出是否继续投入训练型 personal VAD/TS-VAD 的建议。两种结果都必须保留 24 条逐记录读数与预注册阈值。

## Touches

- `tools/experiments/cascade/target-decision-output-domain.mjs` (new)
- `tools/experiments/cascade/run-target-decision-output-domain.mjs` (new)
- `tools/experiments/cascade/check-target-decision-output-domain.mjs` (new)
- `test/target-decision-output-domain.test.ts` (new)
- `docs/experiments/target-decision-output-domain.md` (new)
- `evidence/cascade/target-decision-output-domain.json` (new)
- `tasks/gap-target-decision-output-domain-separation.md`



## Superseded — 不执行（owner 裁定，2027-01-02）

- 人 yale 裁定：本任务**不执行**，按 superseded 结案，保留设计与判定依据。
- 依据：前置 `gap-target-decision-per-window-self-enrollment`（P0-1+P0-3）的报告已判 `decision: no_go`、`enterP02: false`。三种打分在 8 条 overlap 记录上的总体对照（逐样本）：
  - `baseline`（簇级 + 0.3，现状）：重叠内目标召回 **0.8515**、单人段误拒 0.1602、非目标误收 0.2641、AUC **0.8585**
  - `perWindow`（逐窗 + 中值滤波）：召回 **0.6117**、误拒 0.1814、误收 0.1778、AUC 0.8478
  - `selfEnroll`（录音内自注册）：召回 0.8378、非目标误收 **0.3842**（比基线恶化）
- 即：两条候选改进都不优于基线，"低置信窗"没有可靠的更优定义可用；在判决层没修好的前提下，把低置信窗送去分离只会把算力花在同一个错误判据上。
- **保留**：Proposal/Plan/AC 原文与设计（含预注册阈值、duty ≤0.25、"同时改善双指标才算通过"的判定规则）全部保留供将来复用；AC 8 条全部未勾，不声称任何一条通过。
- **不做**：不运行任何推理、不改旧报告、不勾选 AC、不放宽任何阈值。