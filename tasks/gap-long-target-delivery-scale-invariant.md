---
id: gap-long-target-delivery-scale-invariant
title: 长目标交付改尺度无关判据：固定 0.01 RMS 阈值把 WeSep 的 0.18× 输出增益误判成丢 85% 目标
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`gap-long-continuous-target-delivery-probe`（done, 7/7）的交付判据是**固定阈值 20 ms 帧 RMS ≥ 0.01**，而 WeSep 的输出电平恒为输入的约 **0.18×**（−14.5 dB，pilot 上成对输入/输出实测：`source-window-source-2` 0.211→0.0387、`overlap-snr--5` 0.060→0.0110）。因此凡走 TSE 的样本大面积跌破固定阈值，报告出的 B0 交付率（13.3% / 16.5% / 27.0%）是**输出增益约定的产物，不是质量结论**；B2 走直通（比值 1.000）所以看起来高。

这与 `gap-cascade-metric-corrections` 修掉的 retention 尺度敏感性是同一类缺陷，但该任务没有覆盖本探针的交付判据。

本任务**不重跑推理**：既有的 343 个 block WAV（195 MB，已复制到本仓库 `.quay/long-target-outputs/`，随报告以 SHA-256 绑定）足以离线重算。任务只替换判据并**并列保留旧读数**。

## Plan

1. 红先行 `test/long-target-scale-invariant.test.ts`，五个具名子测：(a) 常数增益不变——把整条输出乘以任意正标量，`inputReferencedSurvival` 不变；(b) 真实丢失敏感——把一半目标帧置零，该指标按比例下降；(c) `gainNormalizedDelivery` 对常数增益不变；(d) 输入目标帧本身低于 0.01 的不得计入分母（与旧口径的可比性说明）；(e) 两套判据在合成 fixture 上给出一致方向、且旧口径在新测试里必须复现报告里的旧值。
2. 新增只读模块 + 新 runner 入口，从既有 block WAV 与 placement 标签重算两条判据：
   - **主判据 `inputReferencedSurvival`**：目标帧内 `outputRms / inputRms ≥ 0.5` 且 `inputRms ≥ 0.01` 的帧占比——按构造尺度不变。
   - **次判据 `gainNormalizedDelivery`**：按该臂的中位增益归一化后再套原 0.01 阈值。
3. 报告同表并列**旧判据（固定阈值）**读数，并显式标注其为增益伪影；分桶沿用 `≥20 s`(n=2) / `8–12 s`(n=4) / `<8 s`(n=10)，每桶写 n，`n<3` 不得单独推断。
4. 新增 checker：拒绝不含旧判据对照列的报告、拒绝把两套判据合并成单值的报告、拒绝被篡改的归一化增益（把某条臂的增益改成 1.0 去抹平差异）。
5. ⚠️ **不得修改任何钉住文件**（`codeBindings()` 的 18 文件 + reader map 的 20 文件），也不得修改已 done 任务及其报告字节；实现全部落新增文件。

## Acceptance Criteria

- [ ] `node --import tsx --test test/long-target-scale-invariant.test.ts` 退出 0，五个具名子测实际执行、0 skip。
- [ ] 重算命令退出 0，写出 `evidence/cascade/long-target-delivery-scale-invariant.json`，并断言 `newInferenceCalls = 0`（只读既有 block WAV）。
- [ ] 报告逐条复现旧判据读数（B0 13.3% / 16.5% / 27.0%；B2 83.4% / 85.6% / 85.5%，容差 ±0.5 个百分点），并并列给出新判据的 B0 / B2 读数；三档分桶的 n 与 `populationInferenceAllowed=false` 齐备。
- [ ] 报告给出每条臂的实测增益（中位 `outputRms/inputRms`），B0 应落在 0.15–0.22、B2 应落在 0.95–1.05（容差外即 fail，防止把增益换算错）。
- [ ] `node tools/experiments/cascade/check-long-target-scale-invariant.mjs --report evidence/cascade/long-target-delivery-scale-invariant.json` 退出 0；把 B0 增益改为 1.0、或删掉旧判据对照列的 fixture 必须非零拒绝。
- [ ] `node --import tsx --test --test-name-pattern='scope-and-privacy' test/long-target-scale-invariant.test.ts` 退出 0；仓内无音频/嵌入/逐帧分数/私有绝对路径。
- [ ] `npm run typecheck` 退出 0；`evidence/cascade/long-target-probe.json` 与 `long-target-probe` 任务正文字节 SHA-256 前后不变。

## DoD

新报告合入 develop，且**明确回答**：按尺度无关判据，B0 与 B2 在长连续目标上的交付率各是多少（给读数）；若 B0 的差距在归一化后基本消失，报告须写明"旧读数是增益伪影"；若归一化后 B0 仍然明显偏低，报告须给出 VAD 覆盖率与 TSE 增益之外的解释证据。两种结果都必须保留旧判据对照，不得只留新值。

## Touches

- `tools/experiments/cascade/long-target-scale-invariant.mjs` (new)
- `tools/experiments/cascade/run-long-target-scale-invariant.mjs` (new)
- `tools/experiments/cascade/check-long-target-scale-invariant.mjs` (new)
- `test/long-target-scale-invariant.test.ts` (new)
- `docs/experiments/long-target-scale-invariant.md` (new)
- `evidence/cascade/long-target-delivery-scale-invariant.json` (new)
- `tasks/gap-long-target-delivery-scale-invariant.md`
