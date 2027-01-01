---
id: gap-long-continuous-target-delivery-probe
title: 长连续目标交付探针：私有池 ≥20 s 素材、0.5 s 间隔分段、只答长目标交付不涉重叠
status: ready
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
2. 选材：确定性排序（按文件 SHA-256 字典序），只取 ≥20 s 的文件，按序累计到 **≤600 s（10 min）** 音频为止；输出选材清单供 owner 过目后再推理。owner 可剔除含他人说话的条目。
3. 标签口径与披露：池内为 **owner 自述本人录音**；本任务以"整文件归属目标"为前提，任何文件内的他人说话会被误计为目标——该假设必须在报告 limitations 里显式披露，并且**不得用 VAD/SV/聚类输出反推标签**。
4. 新增只读探针模块 + 新 runner 入口，复用既有导出的路由/推理原语计算 B0（VAD 全送）与 B2（现有路由）两臂的：`longestTargetRunSeconds`、`targetSeconds`、`deliveredSeconds`、`droppedSeconds`、`deliveryRate`、`tseDuty`。
5. 一次新推理（本地 ONNX、CPU、单线程，不上传/不付费/不训练），写 `evidence/cascade/long-target-probe.json` + `docs/experiments/long-target-probe.md`；旧报告逐字节不动。
6. ⚠️ **不得修改任何钉住文件**：`cascade-v2.mjs:187` 的 `codeBindings()`（18 文件）与 `activity-root-reader-derivation.json` 的 reader map（20 文件）。实现全部落在新增文件；若确实非改钉住文件不可，**停下报告，等 owner 批准一次显式迁移**，不许自造第二份迁移。

## Acceptance Criteria

- [ ] `node --import tsx --test test/long-target-probe.test.ts` 退出 0，五个具名子测实际执行、0 skip。
- [ ] 选材清单命令退出 0，给出确定性文件列表与累计秒数（≤600 s），且每条的时长与 SHA-256 可复核。
- [ ] 实跑命令退出 0，写出 `evidence/cascade/long-target-probe.json`；旧报告 `real-cascade-evaluation.json`、`cascade-v2-evaluation.json`、`recall-physical-delivery.json` 字节 SHA-256 前后不变。
- [ ] 报告按**最长连续段分桶**（20–30 s / 30–45 s / ≥45 s）给出 B0 与 B2 的 `deliveryRate`、`droppedSeconds`、`tseDuty`，并逐条列出每个文件的读数。
- [ ] 报告含显式 scope 声明：**本报告不回答重叠/分离问题**；对该报告的结构断言必须拒绝任何 overlap/分离字段（含 `overlapSeconds`、`separable*`、`separation*` 等键）。
- [ ] `node tools/experiments/cascade/check-long-target-probe.mjs --report evidence/cascade/long-target-probe.json` 退出 0；把某个文件的 `droppedSeconds` 篡改小、或把一个非零交付篡改成 100% 的 fixture 必须非零拒绝。
- [ ] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/long-target-probe.test.ts` 退出 0，确认仓内无音频/嵌入/逐帧分数/私有绝对路径。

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
