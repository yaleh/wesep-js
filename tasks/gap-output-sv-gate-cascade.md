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
  - gap-activity-gate-rejection-aware-calibration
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

### Continuation — fresh worker recheck and independent producer audit

以下为协调者转述的主 worker 最新实测与独立只读审计；本次 ABI 更新仅记录 relayed measurements，本代理未重新运行下列命令或审计。上文 Evidence 原样保留为上一轮记录，不将上一轮 `cascade-v2-calibration-missing` 当作本轮 literal CLI 读数。

- 主 worker 复用 prior worktree，起点 `8989fcf`；任务分支上的 docs update commit 为 `6c7179b5faa6357e1eaf6419ba8aea3f1d2e540d`。`docs/experiments/real-cascade-v2.md` 已记录本轮 fresh recheck；merge develop 在 `d290aa3` 已为 up to date。
- Combined dedicated tests：`node --import tsx --test test/real-cascade-output-sv.test.ts test/real-cascade.test.ts` 退出 0，49/49 pass，0 failed / 0 skipped / 0 cancelled，duration 41572.888147 ms。`npm run typecheck` 退出 0；精确 scope-and-privacy selection `node --import tsx --test --test-name-pattern='scope-and-privacy' test/real-cascade-output-sv.test.ts` 为 2/2 pass。
- 本轮 literal AC2 与 AC4 各退出 1，均为 `CAUSE=cascade-v2-arguments`：`WESEP_TAU_FILE`、`WESEP_PILOT_MANIFEST`、`WESEP_APPROVED_PILOT_SPEC`、`WESEP_PRIVATE_CASCADE_V2` 四项均 unset。本轮 AC3 退出 1，`CAUSE=cascade-checker-input`，v2 report 不存在。AC2/AC3/AC4 均保持未勾；这些非零拒绝不能满足正向执行 AC。
- Fresh independent read-only auditor 直接调用 producer guard，得到 `CAUSE=cascade-v2-calibration-producer-unavailable`；审计确认 tracked sources 中没有 admitted producer，AC2/AC3/AC4 均为真实阻断。缺失 env 配置不是唯一障碍，仅补齐 env 或提供 self-authored tau/calibration 文件不能修复或绕过该 guard。
- Canonical `evidence/cascade/real-cascade-evaluation.json` 整文件 SHA-256 pre/post 均为 `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`。此 preservation subassertion 单独不构成 AC4 rebuild 通过。
- 本轮无新 real inference、tau lock、v2 report、上传或付费服务；未运行 full suite 或 fan-in。不把实现、单元测试或负向拒绝当作真实校准、配对复评或 no_go 质量读数。
- verify-run process 退出 0，但为 `not-evaluated/no-scoped-command-declared`；verify-rerun process 退出 0，但为 `not-evaluated/verify-state-missing`。Registry check 退出 1（known-sample absent）；scan 为 0 refs / 32 carriers / universe 0；delta 退出 3、not-evaluated，均未声称为 pass。Anti-drift 对 11 项 Touches 内的 10 个 actual files 通过。
- 本代理本轮只读 ABI 核验上游 `gap-activity-gate-rejection-aware-calibration`：status 为 needs-human，当前 AC1/AC3/AC6 已勾，AC2/AC4/AC5 未勾，合计 3/6；task_check 为 `gate=none`、`ok=false`、`soft stop; human action required`。其最新记录无新 manifest/media output、admitted calibration、inference、eval2 access、锁、rebuild 或 aggregate；confirmed v3 字节及 metadata-only 几何核验不是已渲染/已准入的输出侧校准生产者证据。

### Continuation recheck — 2026-12-31T17:17:55Z

以下命令读数由协调者提供，本代理未重新运行；本代理直接执行的仅为 task ABI 读取与本次更新，历史 Evidence 原样保留。

- 复用既有分支与 worktree，起点 `dab87a965d81146c0d30bdb0a2edba66e1bca937`；merge develop `d290aa3e5ef91d88b6c81f9cfd4c327570f1a7f9` 已为 up to date。Fresh standalone AC1 为 22/22 pass、exit 0、453.710221 ms；typecheck exit 0；精确 scope-and-privacy 为 2/2 pass、exit 0、226.420486 ms。
- Literal AC2 与 AC4 各 exit 1，`CAUSE=cascade-v2-arguments`：`WESEP_TAU_FILE`、`WESEP_PILOT_MANIFEST`、`WESEP_APPROVED_PILOT_SPEC`、`WESEP_PRIVATE_CASCADE_V2` 四项 unset。AC3 exit 1，`CAUSE=cascade-checker-input`，无 v2 report。仅 AC1/AC5 保持已勾，AC2/AC3/AC4 保持未勾，不修改验收文字、不添加豁免。
- Canonical v1 整文件 SHA-256 pre/post 均为 `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`；字节未变不等于 rebuild 通过。
- Required verify processes 均 exit 0，但分别为 NOT-EVALUATED `no-scoped-command-declared` / `verify-state-missing`。Registry check 在既有 worktree 与 main baseline 均 exit 1（known-sample absent）；scan 为 0 refs / 32 carriers / universe 0；delta exit 3、not-evaluated。Anti-drift 为 10 actual files / 11 Touches、exit 0。无 inference、uploads、paid service、full suite 或 fan-in。
- 上游 fresh ABI 读取为 needs-human，正文 AC1/AC3/AC6 已勾、AC2/AC4/AC5 未勾，3/6；task_check 为 `gate=none`、`ok=false`、`soft stop; human action required`。Missing admitted calibration producer 与 upstream admission 范围裁定仍阻断真实执行，原有恢复条件保持不变。
- 本次写前权威 status 从 develop 读为 `ready`，而既有 Needs-Human 正文声称已 parked；这是 read/write propagation discrepancy，不能靠重复 AC retries 解决。本次请求以 `expectedStatus=ready` 写入 `needs-human`，是否实际权威停泊须以写后 task_get/task_check 为准，不以写响应成功代替确认。

### Continuation recheck — 2027-01-01 worker
主 worker 在复用 worktree `gap-output-sv-gate-cascade`、HEAD `2459cd91f2c21325578f0a1ef7055b5c6c21a60c` 后重新实跑。fresh standalone AC1 `node --import tsx --test test/real-cascade-output-sv.test.ts` exit0，22/22 pass，455.661894ms；`npm run typecheck` exit0；精确 privacy 选择 exit0，2/2 pass，235.565213ms。AC2和AC4的原 literal 命令均exit1、CAUSE=cascade-v2-arguments，四个变量WESEP_TAU_FILE/WESEP_PILOT_MANIFEST/WESEP_APPROVED_PILOT_SPEC/WESEP_PRIVATE_CASCADE_V2均unset；AC3 checker exit1、CAUSE=cascade-checker-input。主worker直接调用 assertCalibrationProducerAvailable exit1、CAUSE=cascade-v2-calibration-producer-unavailable。v1 canonical整文件SHA pre/post同为964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d。verify-run/rerun exit0但NOT-EVALUATED no-scoped-command-declared / verify-state-missing；registry check exit1因known sample absent；scan0refs/32carriers/universe0；delta exit3 NOT-EVALUATED；anti-drift10 actual files / 11 Touches exit0。无真实calibration/inference/tau lock/v2 report/quality verdict/upload/paid service/full suite/fan-in。AC2-4继续未勾。
主worker本轮提交 fresh reading 的文档为 task branch commit `aec002d6046275dd4c37438c44e41b5bf6373584`，文件 docs/experiments/real-cascade-v2.md，已检查 diff --check，merge develop (d290aa3) up-to-date，anti-drift pass。

### Continuation recheck — 2027-01-01 parent worker at aec002d

以下为协调者转述的 parent-worker fresh measurements，本代理未重新运行这些命令；原 AC/DoD/Touches、历史 Evidence 与行首暗轴声明均保留，AC1/AC5 保持已勾，AC2/AC3/AC4 保持未勾。

- HEAD `aec002d6046275dd4c37438c44e41b5bf6373584`；reprovision exit 0；merge develop `d290aa3` 已为 up-to-date。精确 standalone AC1 `node --import tsx --test test/real-cascade-output-sv.test.ts` exit 0，22/22 pass，476.108931 ms；`npm run typecheck` exit 0；精确 `node --import tsx --test --test-name-pattern='scope-and-privacy' test/real-cascade-output-sv.test.ts` exit 0，2/2 pass，223.293678 ms。
- Literal AC2/AC4 各 exit 1，`CAUSE=cascade-v2-arguments`，`WESEP_TAU_FILE`、`WESEP_PILOT_MANIFEST`、`WESEP_APPROVED_PILOT_SPEC`、`WESEP_PRIVATE_CASCADE_V2` 四项均 unset；AC3 exit 1，`CAUSE=cascade-checker-input`，无 v2 report。Direct producer guard exit 1，`CAUSE=cascade-v2-calibration-producer-unavailable`；补齐 env 不能解决缺失的独立核验生产者。
- v1 canonical `evidence/cascade/real-cascade-evaluation.json` 整文件 SHA-256 pre/post 均为 `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`；此完整性子断言不等于 AC4 rebuild 通过。
- verify-run/rerun process 均 exit 0，但分别为 NOT-EVALUATED `no-scoped-command-declared` / `verify-state-missing`。Registry check exit 1（missing known sample）；scan 0 refs / 32 carriers / universe 0；delta exit 3、NOT-EVALUATED；anti-drift 10 actual files / 11 Touches pass。
- 本轮无 implementation changes、新 inference、real calibration、tau lock、v2 report、quality verdict、upload、paid service、full suite 或 fan-in；负向拒绝与局部测试不构成真实配对复评或 no_go 质量读数。本次仅经 ABI 追加转述证据并以 `expectedStatus=ready` 请求 genuine blocker parking 至 `needs-human`，权威状态以写后 task_get/task_check 为准。

## Needs-Human

- 阻碍原因：上游 `gap-activity-gate-rejection-aware-calibration` 仍为 needs-human（3/6），缺少已渲染并通过准入的 calibration。owner 必须授权窄范围、按版本分派的 upstream v3 admission 扩展并保留 legacy contract，且提供 independently verified calibration-only producer/bridge，证明 recipe labels、完整 target denominators、canonical cascade output 以及 window-to-model bindings 的来源与绑定。在这些准入与生产者依赖解决前，本任务不能取得真实配对复评与质量读数；仅补齐缺失 env 配置不能修复 `cascade-v2-calibration-producer-unavailable` guard。
- 恢复条件：上游版本化准入范围裁定解决、rendered/admitted calibration 可用，且独立核验的 calibration-only producer/bridge 能证明 recipe labels、完整目标分母（complete target denominators）、canonical cascade output 与 window-to-model bindings 后，再恢复本任务真实执行。仅提供 self-authored tau/calibration 文件不足；不得用 heldout 调参、编造 v2 report、把单元测试或负向拒绝当作真实校准/正向执行证据，或弱化 AC/DoD。
- 停泊语义：本次 status=needs-human 是真实 upstream admission/producer dependency，不是 done，不添加 pass-external、不改变 AC ticks 或验收要求。旧 driver-owned exited-not-landed Blocker 模板已被本次明确的人工裁定与生产者恢复条件取代，不再作为当前停车理由。

## Blocker

**2026-12-31T17:34:25.460Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：bdd5745d-1822-4a7b-95a5-a5ad8a78af51

- 未落地原因：2027-01-01 当前有效停车理由为 upstream v3 admission 范围裁定与 independently verified calibration-only producer/bridge 缺失，恢复条件见 Needs-Human；上方旧“续做只需验证并勾选 AC”模板仅保留作历史，不是当前阻碍的诊断。不得通过重复验证、勾选未满足 AC 或弱化验收恢复执行。

## Needs-Human

**执行 2026-12-31T17:51:46.378Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：b70c57e2-55cc-4a79-8d1a-3385939fa4e6

### Continuation recheck — 2027-01-01 parent worker at c6b3b767

以下为 parent worker 转述的 fresh measurements；本代理未重新运行这些命令或审计。复用 worktree，HEAD `c6b3b7673d785843bdfa0b5b6b8b3cc4eb7a79b3`；docs commit `3e72d62`；provision exit 0，develop `d290aa3` 已合并。

- 精确 standalone AC1 `node --import tsx --test test/real-cascade-output-sv.test.ts` exit 0，22/22 pass，451.041540 ms；`npm run typecheck` exit 0；精确 scope-and-privacy 选择 exit 0，2/2 pass，224.884366 ms。
- Literal AC2 与 AC4 各 exit 1，`CAUSE=cascade-v2-arguments`；`WESEP_TAU_FILE`、`WESEP_PILOT_MANIFEST`、`WESEP_APPROVED_PILOT_SPEC`、`WESEP_PRIVATE_CASCADE_V2` 四项均 unset。AC3 checker exit 1，`CAUSE=cascade-checker-input`，v2 report 不存在。AC2/AC3/AC4 保持未勾。
- Direct `assertCalibrationProducerAvailable` 返回 `CAUSE=cascade-v2-calibration-producer-unavailable`；`readTau` / `lockTau` 继续强制该 guard。补齐环境变量或自行写 tau/calibration 文件不能恢复执行。
- Canonical v1 `evidence/cascade/real-cascade-evaluation.json` 整文件 SHA-256 pre/post 均为 `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`。
- verify-run/rerun process exit 0，但分别为 NOT-EVALUATED `no-scoped-command-declared` / `verify-state-missing`；registry check exit 1（known sample 缺失）；scan 为 0 refs / 32 carriers / universe 0；delta exit 3、NOT-EVALUATED；anti-drift 10 actual files / 11 Touches pass。
- 无新 calibration、inference、tau lock、v2 report、no_go 质量结论、上传、付费服务、full suite 或 fan-in。此前的重试上限模板不是当前停车诊断；当前 genuine blocker 是尚未裁定的 upstream v3 admission 范围与缺少 independently verified calibration-only producer/bridge，恢复条件见上方 Needs-Human。

## Needs-Human

**执行 2026-12-31T18:16:52.348Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：330b2218-b424-4f09-81f1-5ebc62ada0b5

## Needs-Human

**执行 2026-12-31T18:36:16.365Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：7db59f11-8d6b-4302-8b73-a7ee6a902f73

## Needs-Human

**执行 2026-12-31T18:58:51.080Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：1a86835a-991e-4729-a366-02301153a57b

### Continuation recheck — 2027-01-01 parent worker at c6208ca

以下为协调者提供的 parent-worker fresh measurements；本代理未重新运行这些命令或审计。本次仅请求 body-only evidence append，并以 `expectedStatus=needs-human` 作 fail-closed guard；未请求任何 status 变更，不构成 recovery authorization，不得据此 unpark。原 AC/DoD/Touches、所有既有小节、历史 Evidence 与行首 ADR007 暗轴声明原样保留，AC1/AC5 已勾、AC2/AC3/AC4 未勾，仍为 2/5。

- 复用既有 worktree，HEAD `c6208ca`；provisioning exit 0；merge develop `d290aa3` 已为 up to date。精确 standalone AC1 `node --import tsx --test test/real-cascade-output-sv.test.ts` exit 0，22/22 pass，455.436069 ms；`npm run typecheck` exit 0；精确 AC5 privacy selection `node --import tsx --test --test-name-pattern='scope-and-privacy' test/real-cascade-output-sv.test.ts` exit 0，2/2 pass，233.810351 ms。
- AC2 exit 1，`CAUSE=cascade-v2-arguments`；AC3 exit 1，`CAUSE=cascade-checker-input`，report absent；AC4 使用 runner 加 `--rebuild`，exit 1，`CAUSE=cascade-v2-arguments`。执行命令的 `--out` 为遵守 write guard 归一化到同一 worktree report 的绝对路径 `/data/home/yale/work/wesep-js/.claude/worktrees/gap-output-sv-gate-cascade/evidence/cascade/real-cascade-v2.json`，不改变原验收文字或结果要求。四项输入变量 `WESEP_TAU_FILE`、`WESEP_PILOT_MANIFEST`、`WESEP_APPROVED_PILOT_SPEC`、`WESEP_PRIVATE_CASCADE_V2` 均 unset。AC2/AC3/AC4 继续未勾。
- Separate direct producer guard exit 1，`CAUSE=cascade-v2-calibration-producer-unavailable`。缺少 independently verified calibration-only producer/bridge 及 upstream v3 admission 范围裁定仍为真实阻碍；补齐 env 或自行写 tau/calibration 文件不能解除该 guard。
- v1 canonical 整文件 SHA-256 before/after 均为 `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`；完整性子断言不等于 AC4 rebuild 通过。
- verify-run/rerun process 均 exit 0，但分别为 NOT-EVALUATED `no-scoped-command-declared` / `verify-state-missing`。Registry check exit 1（missing known sample）；scan 为 0 refs / 32 carriers / universe 0；delta exit 3、NOT-EVALUATED。Anti-drift 10 files / 11 Touches pass。
- 无 real calibration、inference、lock、report、quality verdict、full suite、fan-in、upload 或 paid service；无 implementation changes。既有 docs 已记录 previous explicit write-side needs-human CAS conflicts；本次写前 fresh task_get 仍返回 status `ready`，readFrom `merge-target:develop`、ref `d290aa3e5ef91d88b6c81f9cfd4c327570f1a7f9`，而 task_check 返回 `gate=none`、`ok=false`、`soft stop; human action required`。本次仅允许已停泊 write object 接受受 guard 的证据追加；如 CAS 拒绝则停止，不作无 guard 重试，不改变 status、不勾选或弱化 AC。

### Continuation recheck — 2026-12-31T19:17Z worker at dc292a9

以下为协调者转述的 worker measurements，本代理未重新运行这些命令或审计；本代理直接执行的仅为 task ABI 读取、检查与本次受 guard 的 body-only 证据追加。原有全部小节、AC/DoD/Touches 与行首暗轴声明原样保留；AC1/AC5 已勾，AC2/AC3/AC4 仍未满足且保持未勾，不请求 status/lifecycle 变更，不构成 recovery authorization。

- 复用既有 worktree `/data/home/yale/work/wesep-js/.claude/worktrees/gap-output-sv-gate-cascade`，HEAD `dc292a9635273c0a4e5f3eb6539be7c4310a6d3b`；provision exit 0；develop `d290aa3` 已合并。精确 standalone AC1 `node --import tsx --test test/real-cascade-output-sv.test.ts` exit 0，22/22 pass，446.096357 ms；legacy regression 27/27 pass，39006.091216 ms；`npm run typecheck` exit 0；精确 output-SV privacy selection `node --import tsx --test --test-name-pattern='scope-and-privacy' test/real-cascade-output-sv.test.ts` exit 0，2/2 pass，209.357957 ms。以上测试均 0 failed / 0 skipped / 0 cancelled。
- Fresh AC2 runner 与 AC4 runner 加 `--rebuild` 各 exit 1，`CAUSE=cascade-v2-arguments`；四项变量 `WESEP_TAU_FILE`、`WESEP_PILOT_MANIFEST`、`WESEP_APPROVED_PILOT_SPEC`、`WESEP_PRIVATE_CASCADE_V2` 均 unset。AC3 checker exit 1，`CAUSE=cascade-checker-input`，v2 report 不存在。执行时 `--out` / `--report` 归一化至同一 worktree 的绝对 report 路径 `/data/home/yale/work/wesep-js/.claude/worktrees/gap-output-sv-gate-cascade/evidence/cascade/real-cascade-v2.json`，`--activity-report` 归一化至同一 worktree 的 `/data/home/yale/work/wesep-js/.claude/worktrees/gap-output-sv-gate-cascade/evidence/continuous/activity-gate-evaluation.json`，以遵守 write guard；原 AC 文字与结果要求不变。
- Direct producer guard exit 1，`CAUSE=cascade-v2-calibration-producer-unavailable`。本代理 fresh ABI 读取上游 `gap-activity-gate-rejection-aware-calibration` 为 `needs-human`，AC1/AC3/AC6 已勾、AC2/AC4/AC5 未勾，3/6；task_check 为 `gate=none`、`ok=false`、`soft stop; human action required`。上游最新正文仍无 manifest/media output、admitted calibration、inference、eval2 access、锁、rebuild 或 aggregate；confirmed v3 字节与 metadata-only 几何核验不是 admitted producer。真正 blocker 仍为 upstream v3 admission 范围裁定及 independently verified calibration-only producer/bridge，不能靠 retry 勾选、补齐 env 或自行编写 tau/calibration 文件解除。
- v1 canonical 整文件 SHA-256 before/after 均为 `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`；此完整性子断言不等于 AC4 rebuild 通过。
- Verify run/rerun process 均 exit 0，但分别为 NOT-EVALUATED `no-scoped-command-declared` / `verify-state-missing`。Registry check exit 1（missing known sample），scan 为 0 refs / 32 carriers / universe 0，delta exit 3、NOT-EVALUATED；anti-drift 10 actual files / 11 Touches pass。Dark-axis preflight 为 DISCLAIMed，不据此声称取得架构读数。
- 无新 calibration、inference、tau lock、v2 report、quality verdict、upload 或 paid service；无 full suite 或 fan-in。写前 task_get 仍为 `ready`、readFrom `merge-target:develop`、ref `d290aa3e5ef91d88b6c81f9cfd4c327570f1a7f9`，task_check 仍为 human-required soft stop；本次仅按协调者要求使用 `expectedStatus=needs-human` 保护 body-only append，不改变状态，不把 guard 成功等同于 read/status propagation 已收敛；CAS 如拒绝即停止，不作无 guard 重试。

## Needs-Human

**执行 2026-12-31T19:25:12.068Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：3aab7ce5-8938-4387-9fba-28ad3adf75f6

### Evidence continuation — bounded same-session recheck at 8f02b24

以下为协调者转述的 same-session measurements，本代理未重新运行测试或命令。本次仅以 `expectedStatus=needs-human` 作 body-only evidence append，无 status 参数或 lifecycle 变更；所有原正文、AC/DoD/Touches、历史证据与 ADR 暗轴声明保留，AC1/AC5 已勾、AC2/AC3/AC4 未勾，仍为 2/5，不构成 recovery authorization。

- 既有 worktree `/data/home/yale/work/wesep-js/.claude/worktrees/gap-output-sv-gate-cascade`，HEAD `8f02b24b0b7c50a4fc96348370f7543a03387e45`；provisioning exit 0。精确 AC1 exit 0，22/22 pass，fail/skip/cancel 均 0，661.989839 ms；typecheck exit 0；精确 AC5 privacy exit 0，2/2 pass，340.617996 ms。`TMPDIR` 为 worktree `.quay` 内唯一目录，`TSX_DISABLE_CACHE=1`；本轮未重跑 legacy regression，上一轮 temp-placement red 未被本轮读数取代。
- AC2 与 AC4 runner 加 `--rebuild` 各 exit 1，`CAUSE=cascade-v2-arguments`，四项输入 `WESEP_TAU_FILE`、`WESEP_PILOT_MANIFEST`、`WESEP_APPROVED_PILOT_SPEC`、`WESEP_PRIVATE_CASCADE_V2` 均 unset；AC3 exit 1，`CAUSE=cascade-checker-input`，v2 report absent。路径归一化为同一 worktree 的绝对 destinations，不改变原 AC。独立于 CLI args 的 direct producer guard exit 1，`CAUSE=cascade-v2-calibration-producer-unavailable`；既有 upstream admission/独立核验 producer 恢复条件不变。
- Canonical v1 整文件 SHA-256 before/after 均为 `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`，不等于 AC4 rebuild 通过。verify-run/rerun process 均 exit 0，但为 NOT-EVALUATED `no-scoped-command-declared` / `verify-state-missing`；registry check exit 1（missing Quay known sample），scan 0 refs / 32 carriers / universe 0，delta exit 3、NOT-EVALUATED。
- 无 implementation、calibration、inference、tau/report/quality verdict、uploads、paid service、full suite 或 fan-in。写前 task_get projected status 为 `ready`（`merge-target:develop`，`d290aa3e5ef91d88b6c81f9cfd4c327570f1a7f9`），task_check 为 `gate=none`、`ok=false`、`soft stop; human action required`；guarded write 不代表 parking/read-status propagation 已收敛。

### Evidence continuation — bounded recheck at 589bb7a (2026-12-31T19:38Z)

以下为协调者转述的本轮 worker 实测，本代理未重新运行命令或独立审计；本次仅以 `expectedStatus=needs-human` 作 body-only 追加，无 status/lifecycle 变更。复用 worktree `/data/home/yale/work/wesep-js/.claude/worktrees/gap-output-sv-gate-cascade`，HEAD `589bb7a031d95832da2a63f60f25534c83d78e21`，provision exit 0，develop `d290aa3` 已为祖先，clean、无冲突、无 implementation changes；精确 AC1 22/22 pass、exit 0、0 fail/skip/cancel、635.616095 ms，`npm run typecheck` exit 0，精确 privacy 2/2 pass、338.973063 ms；`TMPDIR` 位于该绝对 worktree `.quay` 内唯一目录，`TSX_DISABLE_CACHE=1`；legacy tests 未重跑，prior temp-placement red 未被取代。AC2 runner exit 1、`CAUSE=cascade-v2-arguments`，AC4 同一 runner 加 `--rebuild` exit 1、同 cause；`WESEP_TAU_FILE`、`WESEP_PILOT_MANIFEST`、`WESEP_APPROVED_PILOT_SPEC`、`WESEP_PRIVATE_CASCADE_V2` 四项均 unset；AC3 checker exit 1、`CAUSE=cascade-checker-input`，v2 report absent；output/report/activity 路径为遵守 write guard 归一化到同一绝对 worktree destinations，不改变原 AC。Separate direct producer guard exit 1、`CAUSE=cascade-v2-calibration-producer-unavailable`；`output-sv-v2.mjs:108/141/147` 强制该 guard，worker 的窄范围源码搜索未找到 admitted producer，此处不是独立 fresh audit。Canonical v1 整文件 SHA-256 pre/post 均为 `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`，preservation alone 不构成 AC4 pass；verify-run/rerun process 均 exit 0，但分别 NOT-EVALUATED `no-scoped-command-declared` / `verify-state-missing`；registry check exit 1（missing Quay known sample）、scan 0 refs / 32 carriers / universe 0、delta exit 3 NOT-EVALUATED；anti-drift 10 files / 11 Touches pass，dark-axis DISCLAIMed。无新 calibration、inference、tau、report、quality verdict、upload、paid service、full suite 或 fan-in；AC1/AC5 仍已勾、AC2/AC3/AC4 仍未勾，原 AC/DoD/Touches 与 ADR disclaimer 保留；实质 blocker 仍为 upstream versioned admission decision 与 independently verified calibration-only producer bridge，不能靠 retries 勾选。写前 ABI status 投影仍为 `ready`、readFrom `merge-target:develop`、ref `d290aa3e5ef91d88b6c81f9cfd4c327570f1a7f9`，task_check 仍为 `gate=none`、`ok=false`、`soft stop; human action required`；本次受 guard 追加不构成 recovery authorization，亦不代表状态传播已收敛。

## Needs-Human

**执行 2026-12-31T19:48:18.930Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：f7db74d5-e823-4119-be74-11b23065dd23

### Evidence continuation — bounded recheck at 7113008

Coordinator-relayed main-worker measurements; this agent did not rerun commands or independently audit. Existing WT `/data/home/yale/work/wesep-js/.claude/worktrees/gap-output-sv-gate-cascade` clean at `71130084003264519fdf91d7e2ad44a9da7362af`; setup 0; develop `d290aa3` already ancestor. Exact AC1 22/22 pass (649.14058ms), typecheck 0, exact AC5 privacy 2/2 pass (330.6118ms), no failures/skips/cancellations. AC2 runner and AC4 runner `--rebuild` each exit 1, `cascade-v2-arguments`; `WESEP_TAU_FILE`, `WESEP_PILOT_MANIFEST`, `WESEP_APPROVED_PILOT_SPEC`, `WESEP_PRIVATE_CASCADE_V2` unset; write-destination/activity paths normalized to identical absolute WT destinations without changing criteria. Exact literal AC3 checker exit 1, `cascade-checker-input` (v2 report absent). Direct guard exit 1, `cascade-v2-calibration-producer-unavailable`; narrow tools/test search found consumers/synthetic tests only, no admitted producer (same-session search, not independent audit). V1 SHA before/after `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`; preservation alone is not AC4 pass. Legacy regression NOT rerun; no new green claim. Verify-run/rerun process 0 but NOT-EVALUATED `no-scoped-command-declared`/`verify-state-missing`. Registry check 1, missing Quay sample also absent on develop; scan 0 refs/32 carriers/universe 0; delta 3 NOT-EVALUATED; anti-drift 0, 10 committed files/11 Touches. No new code, real calibration/inference/tau/report/quality verdict/upload/paid service/full suite/fan-in. AC remains 2/5. Body-only append guarded by `expectedStatus=needs-human`; no status/lifecycle/criteria/dependency/tick changes or recovery authorization. Prewrite projected status `ready`, check human soft stop; parking read authority has not been shown to converge.

## Needs-Human

- 阻碍原因：真正依赖是 upstream versioned-admission owner 范围裁定与 independently verified calibration-only producer/bridge 缺失，不是模板重试次数。须保留 legacy contract，取得 rendered/admitted calibration，并独立证明 recipe labels、完整 target denominators、canonical cascade output 与 window-to-model bindings 的来源及绑定后，方可恢复真实执行。仅设置环境变量、重复重试或自行编写 tau/calibration 文件不能满足 AC2–4；保持未勾，不弱化验收。本次仅追加转述证据，不构成恢复授权，也不声称停泊读面已收敛。

### Evidence continuation — bounded recheck at 3ab3e1c (2027-01-01 session date)

Coordinator-relayed same-session main-worker measurements, not this agent's test rerun or a new independent audit: existing WT `/data/home/yale/work/wesep-js/.claude/worktrees/gap-output-sv-gate-cascade` HEAD `3ab3e1cc028517af02b50894c0e1593b9aac1bf2`; setup exit 0; merge develop `d290aa3` already current; exact AC1 22/22 pass (640.760559 ms), typecheck exit 0, exact privacy 2/2 pass (342.638256 ms), failures/skips/cancellations 0. Temp/cache writes confined to unique WT `.quay` dirs with `TSX_DISABLE_CACHE=1`; legacy tests NOT rerun. Final AC2 and runner-plus-`--rebuild` AC4 used the declared `activity-gate-evaluation.json` input and absolute same-WT output/activity paths; each exit 1, `CAUSE=cascade-v2-arguments`, with `WESEP_TAU_FILE`, `WESEP_PILOT_MANIFEST`, `WESEP_APPROVED_PILOT_SPEC`, `WESEP_PRIVATE_CASCADE_V2` all unset. An earlier invocation mistakenly used `activity-real-detectors.json`; the final declared-input recheck supersedes that invocation, with the same refusal. AC3 exit 1, `CAUSE=cascade-checker-input`, report absent. Separate direct guard exit 1, `CAUSE=cascade-v2-calibration-producer-unavailable`; code guard still enforced. V1 SHA pre/post `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`, not AC4 pass. Verify-run/rerun process exit 0 but NOT-EVALUATED `no-scoped-command-declared`/`verify-state-missing`; registry check exit 1 (missing Quay carrier), scan 0 refs/32 carriers/universe 0, delta exit 3 NOT-EVALUATED; anti-drift exit 0, 10 files/11 Touches; dark-axis DISCLAIMed. No implementation changes, calibration/inference/tau/report/quality verdict/upload/paid service/full suite/fan-in. Substantive upstream admission/independently verified producer blocker and recovery conditions remain unchanged; AC remains 2/5. This body-only append uses `expectedStatus=needs-human`, changes no status/lifecycle/ticks/criteria/Touches/dependencies, and is neither recovery authorization nor confirmed status convergence: projected get `ready` versus check human-required soft stop discrepancy remains.

## Needs-Human

**执行 2026-12-31T20:18:16.971Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：d007820a-c81d-4435-b421-1e72d79d7fc4

### Evidence continuation — parent-verified bounded recheck at 0c442bb; docs 3bdcabd

Parent/coordinator-verified measurements relayed to this agent; this agent did not rerun commands or independently audit. Existing WT `/data/home/yale/work/wesep-js/.claude/worktrees/gap-output-sv-gate-cascade` start `0c442bb`; docs-only commit `3bdcabd`; WT clean, develop `d290aa3` already merged. Exact AC1 `node --import tsx --test test/real-cascade-output-sv.test.ts` exit 0, 22/22 pass, 665.286464 ms; `npm run typecheck` exit 0; exact single-file AC5 privacy `node --import tsx --test --test-name-pattern='scope-and-privacy' test/real-cascade-output-sv.test.ts` exit 0, 2/2 pass, 335.642778 ms; fail/skip/cancel 0. Temp/cache placement confined under WT `.quay`, `TSX_DISABLE_CACHE=1`; legacy NOT rerun. AC2 evaluation and AC4 runner `--rebuild` each exit 1, `CAUSE=cascade-v2-arguments`; `WESEP_TAU_FILE`, `WESEP_PILOT_MANIFEST`, `WESEP_APPROVED_PILOT_SPEC`, `WESEP_PRIVATE_CASCADE_V2` all unset; output/activity paths normalized to identical absolute WT destinations without amending criteria. AC3 checker exit 1, `CAUSE=cascade-checker-input`, v2 report absent. Direct producer guard exit 1, `CAUSE=cascade-v2-calibration-producer-unavailable`; upstream admission/independently verified calibration-only producer recovery conditions remain unresolved. Canonical actual filename `evidence/cascade/real-cascade-evaluation.json` full-file SHA-256 pre/post `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`; preservation alone is not AC4 pass. Verify-run/rerun process exit 0 but NOT-EVALUATED `no-scoped-command-declared`/`verify-state-missing`; registry check exit 1 (missing known sample), scan 0 refs/32 carriers/universe 0, delta exit 3 NOT-EVALUATED; anti-drift PASS 10 actual files/11 Touches; ADR007 DISCLAIMed. No implementation changes, real inference/calibration/tau/report/quality verdict/external access/full suite/fan-in or scoped-gate green-cache write. AC stays 2/5: AC1/AC5 checked, AC2–4 empty; all existing body, DoD/Touches and line-start dark-axis disclaimer preserved. Fresh prewrite getter projects `ready`, `readFrom=merge-target:develop`, ref `d290aa3e5ef91d88b6c81f9cfd4c327570f1a7f9`, `updatedAt=1798748296970.7815`; checker returns `gate=none`, `ok=false`, `soft stop; human action required`. This body-only append is guarded by `expectedStatus=needs-human`, with no status/lifecycle/tick/requirement/dependency change; it is not recovery authorization and does not establish parking/read-write convergence. On CAS refusal stop without unguarded retry.

## Needs-Human

**执行 2026-12-31T20:38:37.986Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：c86d404c-e3bc-41cf-8f4b-6a411b5c9b5d

### Evidence continuation — bounded recheck at e21a53c (host UTC 2026-12-31T20:40–20:42Z; session date 2027-01-01)

Coordinator-relayed worker measurements, not this agent's command rerun or independent audit. Branch base `e21a53c8fc74c83c6349152663971231b18b4a0e`, existing WT `/data/home/yale/work/wesep-js/.claude/worktrees/gap-output-sv-gate-cascade`; provision exit 0, develop `d290aa3` already ancestor. Fresh exact AC1 22/22 pass, 0 fail/skip/cancel (660.229515 ms); types exit 0; privacy 2/2 pass (329.79577 ms). AC2 evaluation and AC4 rebuild each exit 1, `CAUSE=cascade-v2-arguments`; all four inputs `WESEP_TAU_FILE`, `WESEP_PILOT_MANIFEST`, `WESEP_APPROVED_PILOT_SPEC`, `WESEP_PRIVATE_CASCADE_V2` unset, activity/out destinations absolute under the same WT without changing original acceptance requirements. AC3 checker exit 1, `CAUSE=cascade-checker-input`, v2 report absent. Separate direct producer guard exit 1, `CAUSE=cascade-v2-calibration-producer-unavailable`. V1 full-file SHA-256 before/after `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`; preservation alone is not AC4 pass. Verify-run/rerun process exit 0 but NOT-EVALUATED `no-scoped-command-declared` / `verify-state-missing`; registry check exit 1 (Quay known-sample absent), scan 0 refs / 32 carriers / universe 0, delta exit 3 NOT-EVALUATED; anti-drift OK 10 files / 11 Touches; dark-axis DISCLAIMed, existing line-start ADR-007 declaration preserved. No new implementation/calibration/inference/lock/report/quality verdict/upload/paid service/full suite/fan-in; legacy suite NOT rerun. AC remains 2/5, AC2–4 UNCHECKED; dependency is a trustworthy independently verified calibration-only producer/verifier plus upstream admission requiring owner action, not checkbox repair. All existing body/AC/DoD/Touches preserved. Prewrite ABI getter projects `ready`, `readFrom=merge-target:develop`, ref `d290aa3e5ef91d88b6c81f9cfd4c327570f1a7f9`, `updatedAt=1798749517985.5627`; checker returns `gate=none`, `ok=false`, `soft stop; human action required`. This body-only append uses `expectedStatus=needs-human`, with no status/lifecycle/tick/requirement/dependency change or recovery authorization, and does not establish read/write status convergence; on CAS refusal stop without retry or bypass.

## Needs-Human

**执行 2026-12-31T20:59:30.097Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：eb491320-0371-4cf4-9686-cd985f6012f6

## Needs-Human

**执行 2026-12-31T21:22:28.438Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：24eee515-a69e-4a44-a2e4-2a81681e6a5a

## Needs-Human

**执行 2026-12-31T21:45:02.535Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：5f0e9e3a-d13a-40bb-88f0-57f66c404c73

## Needs-Human

**执行 2026-12-31T21:52:54.967Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：fccd8537-a84d-4efd-94ee-5148446274d6

## Needs-Human

**执行 2026-12-31T22:00:41.442Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：458c2dbd-5545-4f89-bd7f-9acf704b778f

## Needs-Human

**执行 2026-12-31T22:08:01.363Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：98a4b7fe-c573-422f-80a6-52e498231cfc

## Needs-Human

**执行 2026-12-31T22:14:30.597Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：3e4830c9-1af6-444c-9e36-46620785e133

## Evidence continuation — bounded refusal recheck at 49a22b9af18f

Coordinator-relayed measurements, not this agent's command rerun or independent audit. Continuation started at HEAD `49a22b9af18fc05800542925cc768b49ea189f0d` in reused WT `/data/home/yale/work/wesep-js/.claude/worktrees/gap-output-sv-gate-cascade`; setup exit 0; merge develop `d290aa3` already up to date, clean/no conflicts. Fresh AC2 evaluation and AC4 rebuild each exit 1, `CAUSE=cascade-v2-arguments`, with `WESEP_TAU_FILE`, `WESEP_PILOT_MANIFEST`, `WESEP_APPROVED_PILOT_SPEC`, `WESEP_PRIVATE_CASCADE_V2` all unset; only output/activity paths normalized to equivalent absolute WT paths for write guard. AC3 checker exit 1, `CAUSE=cascade-checker-input`, report absent. Separate direct `assertCalibrationProducerAvailable` exit 1, `CAUSE=cascade-v2-calibration-producer-unavailable`, consistent with executable unconditional guard at line 141. V1 full-file SHA-256 before/after identical: `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`; preservation is not AC4 rebuild pass. AC1/AC5 NOT rerun this continuation; prior ticks retained without a fresh pass claim, AC2–4 remain unchecked (2/5 overall). Verify-run exit 0 but NOT-EVALUATED `no-scoped-command-declared`; rerun exit 0 but NOT-EVALUATED `verify-state-missing`. Registry `--check` exit 1 (missing known Quay sample), `--scan` 0 refs/32 carriers/universe 0, `--check-delta develop` exit 3 NOT-EVALUATED, not green; anti-drift passed 10 files/11 Touches. No implementation or synthetic inputs produced, no inference, lock/report, quality verdict, upload, suite or fan-in; no cache fabricated. Owner must resolve upstream versioned admission and independently verified calibration-only producer/bridge; refusal tests do not substitute for positive AC2–4 evidence. Existing line-start ADR007 dark-axis declaration preserved without inventing numeric readings. Prewrite getter still projects `ready` from `merge-target:develop` at `d290aa3e5ef91d88b6c81f9cfd4c327570f1a7f9`; checker remains `gate=none`, `ok=false`, `soft stop; human action required`, and body records parked write state. This body-only append uses `expectedStatus=needs-human`, with no status/lifecycle/tick/AC/DoD/Touches/dependency change or recovery authorization; it does not establish status propagation convergence. On CAS refusal stop without retry or bypass.

## Needs-Human

**执行 2026-12-31T22:31:12.856Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：e37a4c59-0ba1-4d6f-80fa-1b7c4a40a704

## Needs-Human

**执行 2026-12-31T22:42:58.737Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：aeaa9486-49fe-4e47-9051-30a5ce26041a

## Evidence — bounded continuation at f816940

Coordinator-relayed same-session measurements; this agent did not rerun commands or independently audit. Existing WT `/data/home/yale/work/wesep-js/.claude/worktrees/gap-output-sv-gate-cascade` reused at `f816940`; setup exit 0; merge develop `d290aa3` already up-to-date, no conflicts. AC1 22/22 pass (631.834698 ms), typecheck exit 0, exact privacy AC5 2/2 pass (370.580057 ms); `TMPDIR` within WT `.quay/output-sv-recheck-tmp`, `TSX_DISABLE_CACHE=1`. AC2 and runner `--rebuild` AC4 each exit 1, `CAUSE=cascade-v2-arguments`; `WESEP_TAU_FILE`, `WESEP_PILOT_MANIFEST`, `WESEP_APPROVED_PILOT_SPEC`, `WESEP_PRIVATE_CASCADE_V2` all unset. Output/activity CLI paths normalized to absolute same-WT paths for write guard, without changing original AC text. AC3 exit 1, `CAUSE=cascade-checker-input`, v2 report absent. Direct producer guard exit 1, `CAUSE=cascade-v2-calibration-producer-unavailable`. V1 full-file SHA-256 before/after `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`; preservation alone is not AC4 pass. Verify-run/rerun process exit 0 but NOT-EVALUATED `no-scoped-command-declared` / `verify-state-missing`. Registry `--check` exit 1 (missing Quay-specific known sample); `--scan` 0 refs/32 carriers/universe 0, not green. Anti-drift pass, 10 files/11 Touches. No implementation, inference, upload, paid service, tau lock, v2 report, quality verdict, full suite/fan-in or green cache. AC state unchanged 2/5: AC1/AC5 checked, AC2–4 unchecked. Fresh getter projects `ready`, `updatedAt=1798756978736.939`, `readFrom=merge-target:develop`, ref `d290aa3e5ef91d88b6c81f9cfd4c327570f1a7f9`; checker returns `gate=none`, `ok=false`, `soft stop; human action required`. Discrepancy remains; no status convergence claimed. Producer/versioned upstream admission requires owner resolution; further retries cannot satisfy AC2–4. This single body-only append uses `expectedStatus=needs-human`, with no status parameter or lifecycle/tick/AC/DoD/Touches/dependency edits or recovery authorization; all prior body and the line-start ADR-007 disclaimer are preserved. On CAS refusal stop without retry/bypass.

## Needs-Human

**执行 2026-12-31T23:04:31.567Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：d4af5eb2-037e-40e3-a991-c72de3c5e4ff

## Needs-Human

**执行 2026-12-31T23:23:50.674Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：d6b918b4-bd89-4575-82c2-e9b50329500d

## Needs-Human

**执行 2026-12-31T23:32:38.096Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：4d173520-a073-4014-89c7-b683f5c70d85

## Needs-Human

**执行 2026-12-31T23:58:12.736Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：af50adbb-d374-4599-bd25-877a3936a39b

## Needs-Human

**执行 2027-01-01T00:23:03.586Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：20428527-ce6d-474c-b32c-0df37cc3d50d

## Needs-Human

**执行 2027-01-01T00:37:40.027Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：1b49d684-989b-4451-9d91-0d4926b1532b

## Evidence — bounded continuation at 0635399

Coordinator-relayed same-session readings; this agent did not rerun commands or independently audit. Reused WT `/data/home/yale/work/wesep-js/.claude/worktrees/gap-output-sv-gate-cascade` at `0635399`: setup exit 0; develop `d290aa3` already ancestor/merge up-to-date. AC1 22/22 pass (689.798307 ms), `npm run typecheck` exit 0, exact AC5 privacy 2/2 pass (342.460699 ms). AC2 runner and AC4 runner plus `--rebuild` each exit 1, `CAUSE=cascade-v2-arguments`; `WESEP_TAU_FILE`, `WESEP_PILOT_MANIFEST`, `WESEP_APPROVED_PILOT_SPEC`, `WESEP_PRIVATE_CASCADE_V2` all unset. AC3 exit 1, `CAUSE=cascade-checker-input`, v2 report absent. Separate direct `assertCalibrationProducerAvailable` invocation exit 1, `CAUSE=cascade-v2-calibration-producer-unavailable`. Canonical v1 full-file SHA-256 before/after `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`; preservation alone is not AC4 pass. Required verify-run/rerun process 0 but NOT-EVALUATED `no-scoped-command-declared` / `verify-state-missing`; registry check red (missing Quay known-sample), scan 0 refs/32 carriers/universe 0, delta NOT-EVALUATED; anti-drift OK 10 files/11 Touches. AC remains 2/5, AC1/AC5 checked and AC2–4 unchecked. No implementation, inference, tau lock, quality verdict, suite/fan-in, upload or paid service. Upstream admission and independently verified calibration-only producer/bridge remain unresolved. Fresh prewrite getter projects `ready`, `updatedAt=1798763860026.6614`, `readFrom=merge-target:develop`, ref `d290aa3e5ef91d88b6c81f9cfd4c327570f1a7f9`; checker remains `gate=none`, `ok=false`, `soft stop; human action required`. This body-only append is guarded by `expectedStatus=needs-human`; no status/lifecycle/tick/contract/criteria/Touches/dependency changes or recovery authorization, and no claim of read/write status convergence. Existing line-start dark-axis declaration preserved. On CAS refusal stop without retry/bypass.

## Needs-Human

**执行 2027-01-01T00:58:13.332Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：5c519308-4619-442f-8c6c-1a32ae74e176

## Needs-Human

**执行 2027-01-01T01:13:37.400Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：b9f0ff9a-274d-44fe-9663-fa3d51d18f47

## Needs-Human — τ 的真实来源 (2027-01-01)

本任务在 06:31–09:13Z 之间被机械重派约 12 次、每次 2/5 AC 后 `exited-not-landed`。根因不是执行质量，而是**根因链**：

- 每次重派的真实原因是本任务的 τ 必须来自含干扰的 calibration；当前唯一可用的候选是 v3 EOT calibration，而它由 `gap-activity-gate-rejection-aware-calibration` 产出，该任务此刻仍在实现中（AC2/AC4/AC5 未完成）。
- 在那之前本任务无法诚实产生 B2′ 的配对读数；执行者已在 worktree 完成门控实现与 2 条 AC。
- 另一起因已修复：`author` 与 `develop` 在 01:22Z 时为 forked（ahead 43 / behind 12），doc→develop 同步连续 `not-ff`，导致 develop 上的状态读数长期停在 `ready`，机械重试翻成 `needs-human` 后又被读成 `ready` 重派。已于 01:24Z 合并修复，`docToDevelop:true`、behind 0。

因上述，本任务显式依赖 `gap-activity-gate-rejection-aware-calibration`，并在其产出 v3 calibration 与 τ 之前保持 needs-human；不做"用 heldout 选 τ"的绕过。

## Evidence — bounded continuation, coordinator-relayed measurements (2027-01-01)

Coordinator-relayed same-session facts only; this agent did not rerun tests, independently audit, or verify git operations. Output-SV 22/22 pass (633.470065 ms), typecheck exit 0, exact privacy 2/2 pass (313.623924 ms). AC2 runner and AC4 same runner `--rebuild` each exit 1, `CAUSE=cascade-v2-arguments`; all four env inputs `WESEP_TAU_FILE`, `WESEP_PILOT_MANIFEST`, `WESEP_APPROVED_PILOT_SPEC`, `WESEP_PRIVATE_CASCADE_V2` unset. Activity/output paths were equivalent absolute same-WT paths solely for write guard; acceptance text unchanged. AC3 actual checker exit 1, `CAUSE=cascade-checker-input`; v2 absent. Direct `assertCalibrationProducerAvailable` exit 1, `CAUSE=cascade-v2-calibration-producer-unavailable`. Canonical v1 full-file SHA-256 before/after `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`; preservation alone is not AC4 pass. Coordinator reports required merge complete at `7d20bcf` (`f839401` resolved the sole task conflict after a pure-append byte assertion, preserving all branch evidence/ticks plus develop records/status); develop `39e2413` ancestor, clean WT, no unmerged paths. No claim that AC tests were rerun after that merge. Postmerge anti-drift PASS 9 actual files/11 Touches (premerge 10/11); repeated verify-run/rerun remain NOT-EVALUATED `no-scoped-command-declared` / `verify-state-missing`; repeated registry check exit 1 missing known sample and delta exit 3 NOT-EVALUATED; scan 0 refs/32 carriers/universe 0. No implementation changes or full suite/fan-in. Upstream admission and independently verified calibration-only producer/bridge remain blockers, not recoverable by env setup or self-authored tau/calibration. Fresh ABI read returns `needs-human`, dependency `gap-activity-gate-rejection-aware-calibration`; check remains human-required soft stop. This single body-only append is guarded by `expectedStatus=needs-human`, with no status/lifecycle/recovery, AC tick/contract/DoD/Touches/dependency changes. All prior sections and the line-start dark-axis disclaimer are retained; AC remains 2/5, AC2–4 unchecked.



## Superseded — upstream τ source retired (2027-01-01)

- 人 yale 裁定退役 rejection-aware 活动门线后，本任务所需的输入（该线产出的 τ 文件）已不可得：上游在已确认 v4 口径下 18 个冻结候选 0 可行，未产出任何可合法用于 eval2 的 τ。故本任务以 **superseded** 结案。
- AC 原文、勾选（2/5）与全部既有读数逐字保留；不声称通过，不代勾任何 AC。其代码与测试（`test/real-cascade-output-sv.test.ts` 等）仍在任务分支上，若将来出现新的 τ 来源可重新立案接线，本次不重启。