---
id: gap-cascade-v2-e2e
title: 三段式级联端到端对比（精确标签、四臂同表）
status: done
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-decision-stage-scoring
goal_ac: AC-021
---
## Proposal

前两个任务分别冻结了四态接口（AC-019）与簇级判定评分（AC-020），但都没有回答架构层面的问题：**判定优先的三段式，端到端是否真的优于现有 B0/B1/B2**。本任务在**精确 placement 标签**上做一次同表对比：

- B0：VAD 全送 WeSep；
- B1：SV 门 → WeSep；
- B2：现有 diarization 路由（单人直通、非目标静音、重叠送 WeSep）；
- V2：三段式（target 直通 / other 静音 / overlap 送 WeSep / unknown 丢弃）+ 分离输出回验（输出再嵌入，不匹配即静音）。

标签一律取数据源与 placement 精确区间（target/nonTarget/overlap 来自 recipe 的 `offsetSamples`/`durationSamples`），VAD/SV/聚类一律不得进标签；片段内无标签部分记 `unlabeled-within-clip` 并从 recall 分母排除并披露。

## Plan

1. 用精确 placement 标签语料（由 `gap-activity-gate-rejection-aware-calibration` 的 placement-truth 口径产出）构建 v2 评估集；与旧 canonical 级联报告并存，不覆盖。
2. 在 `run-real-cascade.mjs` 增加 `--decision-stage v2 --output-reverify` 路径：调用前两个任务的四态与评分模块，分离输出做一次嵌入回验。
3. 同表产出四臂的分场景召回、独占非目标接受秒/事件、严重错人例数、分离占空比、耗时；B0/B1 复用既有结果不重跑。
4. 新增 `check-cascade-v2.mjs` 与脱敏聚合 `evidence/cascade/cascade-v2-evaluation.json`。
5. `--rebuild` 从缓存重建同一 stable 摘要。

## Acceptance Criteria

- [x] `node tools/experiments/cascade/run-real-cascade.mjs --phase wesep-baseline --decision-stage v2 --output-reverify --manifest "$WESEP_PLACEMENT_MANIFEST" --pilot-contract "$WESEP_PLACEMENT_SPEC" --private-out "$WESEP_CASCADE_V2_PRIVATE" --out evidence/cascade/cascade-v2-evaluation.json` 退出 0；四臂同表，B0/B1 复用既有结果不重跑，标签来源为 placement 精确区间而非 VAD。
- [x] `node tools/experiments/cascade/check-cascade-v2.mjs --report evidence/cascade/cascade-v2-evaluation.json --private "$WESEP_CASCADE_V2_PRIVATE"` 退出 0；checker 重算标签来源（拒绝 VAD 派生标签）、unknown 未回放、target 未进分离、输出回验绑定，并对"用 VAD 标签充数""unknown 回放"两条负控非零拒绝。
- [x] 同一命令加 `--rebuild` 退出 0，stable 摘要与执行版逐字节一致，无新推理；`evidence/cascade/real-cascade-evaluation.json` 字节 SHA 前后不变（作为独立断言记录）。
- [x] 报告给出四臂对比与逐例严重错人，并明确 V2 相对 B2 的增量（含负增量）；若 V2 未优于 B2，结论写 no_go 并保留两臂读数，不调参凑优。
- [x] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-v2.test.ts` 退出 0；仓内无音频/embedding/逐帧分数/私有路径索引。

## DoD

在精确标签语料上真实跑完四臂并给出可复核对比；标签来源、unknown 语义与输出回验由 checker 从私有产物重算；允许 no_go。不得覆盖旧 canonical 报告，不得用 VAD 派生标签充当真值，不得在 eval 上调参。私有媒体留仓外 0700/0600。

## Touches

- tools/experiments/cascade/run-real-cascade.mjs
- tools/experiments/cascade/cascade-v2.mjs (new)
- tools/experiments/cascade/check-cascade-v2.mjs (new)
- test/cascade-v2.test.ts (new)
- evidence/cascade/cascade-v2-evaluation.json (new)
- evidence/cascade/activity-root-reader-derivation.json
- docs/experiments/cascade-v2.md (new)
- tasks/gap-cascade-v2-e2e.md



## Dependency decoupled from the activity-gate rejection line (2027-01-01)

- 人 yale 裁定：退役 rejection-aware 活动门这条线（机制 no_go），并把本任务解耦后实跑。原 `depends_on` 中的 `gap-activity-gate-rejection-aware-calibration` 已移除，只保留 `gap-decision-stage-scoring`（已 done）。
- 依据：该任务在已确认 v4 口径下 18 个冻结网格候选 **0 可行**；最佳 SV conditional recall overall 0.8080 / P0 0.8452，对门槛 0.95/0.97；误收 11.56 s 对允许 2.70 s（0.5 s/min × 5.41 min），事件预算 6/h × 0.0901 h = **0.54 个**，即任何一次误收都超预算；最优解落在网格最松最长角（1.5 s 窗 / thr 0.3），说明该机制在召回与误收上被同一阈值绑死。
- 因此本任务不再等待它产出的 τ：目标判定改用已实测的簇级归一化判定层（tolerance recall .9848 / P0 1.0 / 误收 5.32 s，见 `evidence/cascade/decision-scoring-tolerance.json` 与 AC-022）。本任务的验收原文、AC 与 DoD 均未改动。

## Verification (2027-01-01)

以下记录协调方提供的最终验证证据；本次 Provider ABI 记账不重跑推理、lifecycle 或 suite，不将未评估项记为通过。任务保持 ready。

1. **AC1 — 四臂精确标签实跑。** 原 AC 的 V2 `--output-reverify` 完整命令退出 0。评估使用 canonical 原始 pilot PCM 的独立 exact-placement 视图，并非更大的 rejection-v3/v4 语料：13 条 heldout-primary records，共 121.2 s。B0/B1/B2 输出缓存均经 hash 校验并重建，baseline 新推理调用为 0。真值来自 recipe 的整数 ownership placements：target 50.7 s、exclusive-other 30 s、unlabeled 40.5 s；不是 VAD 派生标签。此语料区别已在 `docs/experiments/cascade-v2.md` 明示，不声称完成较大 v4 评估。
2. **AC2 — 独立重算与真实缓存负控。** 最终 checker 退出 0，四臂输出全部重新推导，包含 3 个 output reverify bindings；检查覆盖标签来源、unknown 未回放、target 未进分离及输出回验绑定。两项真实缓存负控在重新绑定 hash 后分别退出 1，命中 `CAUSE=cascade-v2-label-source` 与 `CAUSE=cascade-v2-unknown-replay`。
3. **AC3 — 只读 rebuild 与独立完整性断言。** 原命令加 `--rebuild` 退出 0，无新推理，stable 摘要逐字节一致；最终 stable SHA 为 `7c4da4d1995a139fd9dae514ea63b6ef8e922d7915ed7bdf161e56b86213bd06`。完整报告字节 SHA `3a77bc0a15a64377d75a83cbd9e48494c929e1f345777f23abf9f65dd562b896` 前后不变，全部 19 个私有缓存文件不变。旧 canonical `evidence/cascade/real-cascade-evaluation.json` 完整字节 SHA 前后均为 `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`，独立断言成立。
4. **AC4 — 冻结 no_go。** B2 recall 0.6639053254 → V2 0.6339250493，delta -0.0299802761；false seconds 5.22 → 5.06；severe cases 7 → 7；separation duty 0.01495462046 不变。结论冻结为 no_go，保留两臂读数，不调参凑优。四臂同表、分场景结果与逐例严重错人均在公开脱敏聚合中披露。
5. **AC5 — 类型、范围与隐私。** `npm run typecheck` 退出 0；原 AC 精确命令 `node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-v2.test.ts` 退出 0。focused V2 + real-cascade + decision-stage 联合回归 66/66 passed、0 skip。私有结果目录权限 0700、文件 0600；tracked changes 中无私有媒体或索引，仓内无音频、embedding、逐帧分数或私有路径索引。

Audit：四项独立审计发现已修复并复核。最终推理使用已提交代码 `7eebc07`，精确复用 baseline 的 source/range/cap enrollment，81920 samples，usedSha `57393316609fcd540e2b56152e217e487337461f60040f9eb956417cacddc8a3`，使用已批准模型与 runtime。无效的首次 v1 尝试已被 superseded，未迁移为有效证据；最终新增推理为 3 次 WeSep + 3 次 CAM，两次尝试合计 6 + 6，无参数调优。

验证边界：driver `--verify-run` 与 `--verify-rerun` 均退出 0，但结果为 `NOT-EVALUATED:no-scoped-command-declared`，不是绿色 scoped gate；未运行 full suite。required registry `--check` 退出 1，原因是缺失 quay-only known-sample，universe 0；`--scan` 退出 0，在 36 carriers 上 refs 0，不把 scan 当成 check 通过。既有提交之后 anti-drift 退出 0，7 个实际变更文件全部位于 8 个声明 Touches 内；导入本次 task snapshot 并形成最终提交后仍须复跑，该后续复跑尚未记录为通过。

- L_D cascade-v2: arms=4 records=13 baseline_new_calls=0 output_reverify_calls=3
该轴仍暗,理由:本任务未运行 L_G 架构度量，未声称该轴已被照亮。

## Blocker

**2027-01-01T12:59:23.306Z — 归因：fan-in cleanup 误分类（本任务已落地，不是「未落地」）**

- 落地事实：`ff` exit 0、`flip-done` exit 0、`append-complete-gate-event` exit 0；`git merge-base --is-ancestor 67c8ccb develop` 为真；`evidence/cascade/cascade-v2-evaluation.json` 在 develop 树中；AC 5/5。落地判定以 merge-base 为准：**本任务已落地**。
- 误分类来源：`.quay/worker-outcome.jsonl` 于同一时刻记 `final_state: exited-not-landed`、`failure_reason: "leftover worktree task/gap-cascade-v2-e2e still present"`，`exit_code` 为 0。实因为该 worktree 由 harness 创建、在 git 中带 `locked`（`locked claude session … (pid 23346 …)`），`git worktree remove --force` 对 locked worktree 必然 exit 128，cleanup 步因此失败；而 landing 判定把「残留 worktree」当作落地证伪项。
- 归因任务（quay 侧）：`gap-fan-in-cleanup-locked-worktree-falsifies-landed-round`。
- 残留处置：worktree 已 `unlock` 后 remove；分支 `task/gap-cascade-v2-e2e` 在确认是 develop 祖先后以 `git branch -d` 删除。
- 时序与原始日志：`.quay/fan-in-gap-cascade-v2-e2e-wk-prod-anchor.log`（cleanup 步 exit 1）、`.quay/worker-outcome.jsonl`（2027-01-01T12:59:23.306Z）、提交 14d5f5f。
