---
id: gap-output-sv-gate-cascade
title: 输出侧SV校验与重叠专用阈值接入级联并配对复评
status: needs-human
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

- [x] `node --import tsx --test test/real-cascade-output-sv.test.ts` 退出 0；段级 median/迟滞/静音替换三类正控通过，"用 heldout 选 τ""缺 calibration""τ 与 receipt 漂移""把未改动的 canonical 当 v2"四类负控非零拒绝。
- [ ] `node tools/experiments/cascade/run-real-cascade.mjs --phase wesep-baseline --report-version v2 --output-sv-gate "$WESEP_TAU_FILE" --manifest "$WESEP_PILOT_MANIFEST" --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --activity-report evidence/continuous/activity-gate-evaluation.json --private-out "$WESEP_PRIVATE_CASCADE_V2" --out evidence/cascade/real-cascade-v2.json` 退出 0；B0/B1 复用既有结果不重跑，B2 与 B2′ 在同一 heldout 上各评估一次并给出配对表（recall、false-keep 秒与事件、severe、duty）。
- [ ] `node tools/experiments/cascade/check-real-cascade.mjs --report evidence/cascade/real-cascade-v2.json` 退出 0；checker 验证 τ 来源与 calibration SHA、纯度阈值、τ±0.1 敏感性，以及 B2′ 的路由/输出与 τ 的绑定，并对"直接把 τ 改成 heldout 最优值"的负控非零拒绝。
- [ ] 同一命令加 `--rebuild` 退出 0，stable 摘要与执行版一致，无新推理；`evidence/cascade/real-cascade-evaluation.json` 的字节 SHA 在运行前后完全不变（作为独立断言记录）。
- [x] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/real-cascade-output-sv.test.ts` 退出 0；仓内无音频/embedding/逐帧分数/私有路径索引，无上传、无付费服务、不改生产 src/npm。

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

## Evidence

以下为协调者提供的最终实现、实际命令及审计读数；本次 ABI 更新仅记录这些证据，不代表本代理重新运行命令。实现 commits 为 `e0076bf`、`7fd5d79`，位于 `task/gap-output-sv-gate-cascade`；实现与局限文档为 `docs/experiments/real-cascade-v2.md`。

- 最终实际命令 `node --import tsx --test test/real-cascade-output-sv.test.ts test/real-cascade.test.ts`：退出 0，49/49 pass（22 new + 27 legacy），0 fail、0 skip。AC1 的正控及四类负控由 dedicated tests 覆盖；纯单元选择器测试不是实际 calibration 证据。
- `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/real-cascade-output-sv.test.ts` 退出 0，2/2 pass。本轮无生产 src/npm 变更、无推理、无上传、无付费服务；仓内无音频、embedding、逐帧分数或私有路径索引。
- AC2 与 AC4 的 literal CLI 实际各退出 1，`CAUSE=cascade-v2-calibration-missing`；AC3 checker 实际退出 1，`CAUSE=cascade-checker-input`，因为不存在 v2 report。AC2/AC3/AC4 保持未勾，不添加外部豁免，不修改其要求。
- 未创建真实 v3 calibration/rendering、heldout inference、tau lock 或 v2 report，未伪造报告。真实质量指标不可用，不声称已取得 no_go 质量读数或真实配对复评结论。
- `evidence/cascade/real-cascade-evaluation.json` 运行前后整文件 SHA-256 均为 `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`，字节未变。V1 frozen source bytes/receipt 保留，public canonical 未修改；该独立完整性断言不代表 AC4 的 rebuild 已通过。
- 审计发现 producer provenance 不成立：recipe metadata/audio hashes 不能证明 labels 或 model outputs。真实 `readTau` 与 `lockTau` 现无条件拒绝 `cascade-v2-calibration-producer-unavailable`，无 Boolean override，等待 independently verified calibration-only producer bridge。单独提供自行编写的 tau/calibration 文件不足以恢复真实执行。
- Hysteresis 已在实际 segmentation 中可达：0.4 s persistence 对 0.2 s merge；context replay 绑定 `start`/`validSamples`。
- 合并 develop 后，当前 anti-drift 对 9 个已提交 code/test/doc 文件通过。Registry `--check` 退出 1，原因是本仓缺 Quay-specific known carrier；`--scan` 退出 0，references/universe 均为 0；`--check-delta` 退出 3，为 NOT-EVALUATED，不是 pass。
- Iterative verify-run/verify-rerun process 均退出 0，但分别为 NOT-EVALUATED：`no-scoped-command-declared` / `verify-state-missing`。未执行 full suite 或 fan-in。

该轴仍暗,理由:本轮仅实现与局部测试，缺少已准入的v3输出侧校准生产者及真实配对复评，未取得L_D/L_G架构读数。

## Needs-Human

- 阻碍原因：上游 `gap-activity-gate-rejection-aware-calibration` 仍为 needs-human，缺少已渲染并通过准入的 calibration。owner 必须解决上游按版本分派的 admission 范围裁定，并提供 independently verified recipe-label/canonical-output/SV producer bridge；在此之前，本任务缺少可信的真实输出侧校准生产者，不能取得实际配对复评与质量读数。
- 恢复条件：上游版本化准入裁定解决、rendered/admitted calibration 可用，且独立核验的 calibration-only producer bridge 能证明 recipe、labels、canonical outputs 与 SV 产物的来源及绑定后，再恢复本任务真实执行。仅提供 self-authored tau/calibration 文件不足；不得用 heldout 调参、编造 v2 report、把单元测试当作真实校准证据，或弱化 AC/DoD。
