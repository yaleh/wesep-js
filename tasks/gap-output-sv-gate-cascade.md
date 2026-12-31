---
id: gap-output-sv-gate-cascade
title: 输出侧SV校验与重叠专用阈值接入级联并配对复评
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-cascade-offline-diagnosis
---
## Proposal

级联 B2 的失败模式已经定位到"决策"而不是"分离"：severe wrong-person 11 例、false-keep 5.24 s，主要来自聚类判错后的**整段直通**；而 WeSep 在合成重叠上确实有正增益（SI-SDRi +4.277 dB），却只被行使了 1.8 s / 121 s。

本任务把输出侧说话人校验（L1）与重叠专用决策（L2 的廉价部分）接进真实级联，并做一次配对复评：

1. **输出侧 SV 校验**：对每个被保留/被分离的段，按 1.5 s 窗重新嵌入，段级取 median cos，低于 τ 则静音。目标是把"错人"变成"漏检"。
2. **重叠专用阈值**：重叠帧的嵌入被两个说话人污染，不能与单人帧共用阈值；重叠段改用更低阈值或直接以"簇纯度 + overlap 类别"决定是否送 TSE。
3. **簇纯度门**：低纯度（混合）簇不得被当作目标单人直通，必须走分离或静音。

τ 只允许在 calibration 上选（现有 v3 EOT 集是唯一含干扰的 calibration，须显式披露英文干扰可能带来的偏置），并对 τ±0.1 做敏感性；评估仍用 T2 那批固定 heldout，明确标注为**暴露复评**，不是新的独立估计。

## Plan

1. 红先行：`test/real-cascade-output-sv.test.ts` 覆盖门控单元（段级 median、迟滞、静音替换）、以及四条负控——用 heldout 选 τ、缺 calibration、τ 与 receipt 漂移、把未改动的 canonical 报告当 v2 结果。
2. 在 `real-detectors.mjs` 增加纯度计算与重叠专用阈值分支；在 `run-real-cascade.mjs` 增加 `--output-sv-gate <tau-file>` 与 `--report-version v2`，输出到**新路径** `evidence/cascade/real-cascade-v2.json`；`evidence/cascade/real-cascade-evaluation.json`（AC-018 的 canonical）**只读不改**。
3. 先跑 baseline 三臂（复用缓存，不重跑已评 cell），再跑 B2′（B2 + L1 + 重叠阈值 + 纯度门），同一 heldout、同一参考，产出配对表。
4. `check-real-cascade.mjs` 扩展为同时接受 v1/v2 schema；v2 额外要求 τ 来源、calibration 文件 SHA、纯度阈值与 τ±0.1 敏感性三项证据。
5. 报告必须写明：τ 来自英文 EOT calibration；heldout 为暴露复评；不据此声称中文场景或泛化。

## Acceptance Criteria

- [ ] `node --import tsx --test test/real-cascade-output-sv.test.ts` 退出 0；段级 median/迟滞/静音替换三类正控通过，"用 heldout 选 τ""缺 calibration""τ 与 receipt 漂移""把未改动的 canonical 当 v2"四类负控非零拒绝。
- [ ] `node tools/experiments/cascade/run-real-cascade.mjs --phase wesep-baseline --report-version v2 --output-sv-gate "$WESEP_TAU_FILE" --manifest "$WESEP_PILOT_MANIFEST" --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --activity-report evidence/continuous/activity-gate-evaluation.json --private-out "$WESEP_PRIVATE_CASCADE_V2" --out evidence/cascade/real-cascade-v2.json` 退出 0；B0/B1 复用既有结果不重跑，B2 与 B2′ 在同一 heldout 上各评估一次并给出配对表（recall、false-keep 秒与事件、severe、duty）。
- [ ] `node tools/experiments/cascade/check-real-cascade.mjs --report evidence/cascade/real-cascade-v2.json` 退出 0；checker 验证 τ 来源与 calibration SHA、纯度阈值、τ±0.1 敏感性，以及 B2′ 的路由/输出与 τ 的绑定，并对"直接把 τ 改成 heldout 最优值"的负控非零拒绝。
- [ ] 同一命令加 `--rebuild` 退出 0，stable 摘要与执行版一致，无新推理；`evidence/cascade/real-cascade-evaluation.json` 的字节 SHA 在运行前后完全不变（作为独立断言记录）。
- [ ] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/real-cascade-output-sv.test.ts` 退出 0；仓内无音频/embedding/逐帧分数/私有路径索引，无上传、无付费服务、不改生产 src/npm。

## DoD

τ 在 calibration 上选出并被收据固定，B2′ 在同一 heldout 上给出可复核的配对读数；severe 与 recall 的交换比必须原样报告（允许变差），不得用平均值掩盖逐例错人。若 L1 无法在 recall 损失 ≤3 个点内把 severe 压到 ≤2，结论写 no_go 并保留 B2 原结果，不改阈值凑数。canonical v1 报告保持字节不变。

## Touches

- tools/experiments/cascade/run-real-cascade.mjs
- tools/experiments/cascade/real-detectors.mjs
- tools/experiments/cascade/check-real-cascade.mjs
- test/real-cascade-output-sv.test.ts (new)
- evidence/cascade/real-cascade-v2.json (new)
- docs/experiments/real-cascade-v2.md (new)
- tasks/gap-output-sv-gate-cascade.md
- tools/experiments/cascade/output-sv-v2.mjs (new)
- tools/experiments/cascade/read-derivation.mjs
- evidence/cascade/activity-root-reader-derivation.json
- test/real-cascade.test.ts
