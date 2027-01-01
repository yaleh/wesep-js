---
id: gap-cascade-b2prime-low-margin-route-to-separation
title: B2′：低 margin 分支由静音改为送 WeSep（duty 上限照旧 0.10–0.20）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-cascade-recall-physical-delivery
---
## Proposal

B2 在 4 条 `overlap-snr-*` 记录上 **WeSep 调用 0 次**，并把 GT 重叠内的 **1.10 s** 目标静音掉（`unknownRejected = 0`，全部来自 mute 分支）。逐样点核对显示：丢段全部落在"干扰者正在说话"的区间内 —— 重叠污染了 1.5 s 窗口的注册匹配嵌入 ⇒ 判为 non-target ⇒ 静音。物理上这四条记录 B2 只交付了 78.1% 的目标（7.56/9.68 s）。

本任务改的是**分支动作**，不是检测器也不是分离器：把"margin 低 ⇒ 静音"改成"margin 低 ⇒ 送 WeSep"。判据为 margin < τ，或状态 ∈ {overlap, unknown}；分离输出回验保留否决权；**duty 上限照旧**（预注册 `[0.10, 0.20]`）。参照事实：同一批重叠段上 B0 的增益是 +3.43/+4.36/+4.78/+4.20 dB，说明这条回收路径确有收益可拿。

<!-- dedup-ref --> 机制高度相近的既有任务 `gap-overlap-routing-decision-uncertainty`（todo）只覆盖"触发信号从 Pyannote 换成判定层不确定度"，没有规定把 mute 分支改写为送入分离；建议该任务 superseded 并入本任务，避免两个执行者改同一处路由。此段为溯源，不构成对任何任务的前置声明。

## Plan

1. 红先行 `test/cascade-b2prime-routing.test.ts`，五个具名子测：margin<τ 必须路由到分离器而**不是**静音；margin≥τ 仍直通；`unknown` 状态路由；`overlap` 状态路由；仅给 GT 标签、不给 margin 时不得触发（负控，标签不得进路由）。
2. 路由实现优先**新增文件**：新 route 模块 + 新的 runner 入口，从既有导出原语组装，**不改钉住文件**。`real-detectors.mjs` 与 `run-real-cascade.mjs` 同时被 `cascade-v2.mjs:187` 的 `codeBindings()`（18 文件）与 `activity-root-reader-derivation.json` 的 reader map（20 文件）字节钉住。
3. 若在不改钉住文件的前提下无法实现，**停止并报告，不改钉、不造第二份迁移**；由 owner 决定是否批准一次显式只读迁移（沿用 `activity-root-reader-derivation.json` 的既有机制）并明确 V2 报告 pin 的处理方式。未获批前只做离线仿真。
4. 一次新推理（本地 ONNX、CPU、单线程，不上传/不付费/不训练），写 `evidence/cascade/b2prime-routing.json`；旧报告不动。
5. 报告给出：duty、4 条 overlap 记录的 modelCalls、GT 重叠内物理丢弃秒数、恢复段窗口 SI-SDRi（口径取自 `evidence/cascade/metric-corrections.json`）、误收与严重错人。

## Acceptance Criteria

- [x] `node --import tsx --test test/cascade-b2prime-routing.test.ts` 退出 0，五个具名子测实际执行、0 skip。
- [x] 实跑命令退出 0 并写出 `evidence/cascade/b2prime-routing.json`；**4 条 `overlap-snr-*` 记录上 B2′ 的 WeSep 调用次数均 ≥ 1**（当前为 0）。
- [ ] GT 重叠内被物理丢弃（输出精确为零）的目标秒数从 **1.10 s 降到 < 0.35 s**；4 条记录的目标交付率从 **78.1% 升到 > 95%**（口径取自 `gap-cascade-recall-physical-delivery` 的物理列）。
- [ ] heldout duty 落在预注册区间 `[0.10, 0.20]`，扫参表全额披露；若该区间内无可行阈值或交付率无改善，结论写 `no_go` 并保留全部读数，**不调参凑优**。
- [ ] 恢复段的窗口内 SI-SDRi 增量 > 0（与 B2 的当前值对照）。
- [ ] 误收不劣化于 B2（公开口径 ≤ 5.22 s；`wrongPerson` 条目 ≤ 11），严重错人不增加（≤ 7）。
- [x] 同一命令加 `--rebuild` 退出 0，stable 摘要与执行版逐字节一致，无第二次推理；`evidence/cascade/real-cascade-evaluation.json` 字节 SHA 前后不变。
- [x] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-b2prime-routing.test.ts` 退出 0，确认仓内无音频/嵌入/逐帧分数/私有路径。

## DoD

B2′ 的读数是在分离器**真的被调用**之后取得的，且与 B2、B0 同表对照可复算；误收与严重错人两项约束同时满足才可称相对 B2 有净增益。若结论为 `no_go`，同样落地扫参全表与读数，不得只留一句结论。零钉改动是首选路径；任何对钉住文件的改动都必须有 owner 批准的显式迁移，否则不算落地。

## Touches

- `tools/experiments/cascade/b2prime-routing.mjs` (new)
- `tools/experiments/cascade/run-b2prime.mjs` (new)
- `tools/experiments/cascade/check-b2prime-routing.mjs` (new)
- `test/cascade-b2prime-routing.test.ts` (new)
- `docs/experiments/b2prime-routing.md` (new)
- `evidence/cascade/b2prime-routing.json` (new)
- `tasks/gap-cascade-b2prime-low-margin-route-to-separation.md`

## Verification

本段按 coordinator 提供的已核验读数记录，implementation commit 为 `2ab47b1`（task branch）；本次 ABI 记录者未重新运行测试或推理。仅勾选 AC1、AC2、AC3、AC4、AC7、AC8；AC5、AC6 保持未勾，八条 AC 原文、阈值、DoD 与 Touches 不变。结论为 `no_go`，没有 chosen tau，不声称相对 B2 有净增益或任务 done。

### Commands and scope

- AC1：`node --import tsx --test test/cascade-b2prime-routing.test.ts` 退出 0；19 pass、0 fail、0 skip，包含五个必需具名子测。
- AC8：`npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-b2prime-routing.test.ts` 退出 0，2 pass、0 skip。仓内公开产物不含音频、嵌入、逐帧分数或私有路径。
- 三个新增 implementation modules 均为 additive；既有 pinned modules、maps 与 report 字节全部未变。实现仅新增声明内文件。

### One real campaign and publication recovery

- 一次真实 CPU、单线程 campaign，13 条 heldout records，诊断阈值 `[0, 0.2, 0.5, 1, 2, 4, 8]`；真实调用共 43 次 WeSep + 43 次 CAM++。
- 原真实 campaign 已计算全部输出，但 publication process 因 top-level-await circular import 退出 13。不得将原进程描述为 exit 0。
- Source snapshots 已按 invocation hash 封存；修复仅限 task-owned publisher。显式 `--all --finalize` 成功重建并发布 `evidence/cascade/b2prime-routing.json`，新增推理调用 0；AC2 的成功发布读数来自该恢复步骤，而非原进程退出码。
- Finalized evidence 中 tau=4 时四条 `overlap-snr-*` 的实际 WeSep 调用次数依次为 `[2, 2, 2, 1]`，均 ≥ 1。
- 全量 sweep 记录于 `evidence/cascade/b2prime-routing.json` 与 `docs/experiments/b2prime-routing.md`。私有工件保存在 worktree 外，可在 worktree disposal 后保留；公开报告不写私有路径或 raw payload。

### Delivery and duty readings

- Tau=4 是 sweep 中唯一 duty 落在 `[0.10, 0.20]` 的点：heldout duty `0.19761241749174918`；另列 padded-context duty `0.528052805280528`，不混用两种口径。
- AC3 历史物理列：B2 baseline 交付率 `0.7808491674955114`、物理丢弃 `1.1014375 s`；candidate 物理丢弃 `0.22225 s`（< 0.35 s）、四记录物理交付率 `0.9770334681013214`（> 95%，每条记录亦 > 95%）。
- Placement 列单独保留：B2 `0.6506660109449717`，candidate `0.8905555148636064`；不声称 placement > 95%。报告 `deliveryPass` 是 historical + placement 的更严格联合诊断，不等同于 AC3 的 historical predicate。
- 扫参全额披露；没有 chosen tau，最终 `no_go`。没有再次推理以追求绿色结果，也未事后放宽阈值。

### Unmet AC5 and AC6

- AC5 未满足：recovered-only 的 B2 baseline output 精确为零，因此 B2-relative SI-SDR increment 为 `null`，不能声称 > 0。完整 common GT-overlap 上 candidate-minus-B2 的四条 delta 为 `[-2.8516761098448455, -0.6119899645437341, -0.10996147171102844, -0.9339947221531189] dB`，均为负。
- AC6 未满足：candidate false accept `2.58 s`，但 `wrongPerson=14`、severe `14`，分别超过原 AC 的 `11` 与 `7` 上限。
- 旧 scorer 可复算的 B2 实为 false accept `5.24 s`、severe `11`，与任务原定 `5.22 s` / `7` cap 存在差异；任务 bounds 与旧 evidence 均未重写。该差异不豁免 candidate 的 AC6 失败。

### Rebuild and immutable evidence

- 同一 base `--all` 命令加 `--rebuild` 退出 0，stable 摘要与执行版逐字节一致，无第二次推理。
- B2prime 公开报告完整字节 SHA-256，rebuild 前后均为 `78d0b7f907a2cce3f1ff5bb5bed6177bacb94bc8f95f3bbdc54d6c05f4ec5ed5`。
- Stable SHA-256：`16e46ba9118e7844459e9cbd8d8ddbdb93354eb307ac38b1e8b7049016643a22`。
- `check-b2prime-routing` 命令退出 0，重算 13 records / 7 thresholds，`newInferenceCalls=0`。
- Canonical `evidence/cascade/real-cascade-evaluation.json` SHA-256 前后均为 `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`。

### Other verification limits

- Iterative verify-run 退出 0，但 classification 为 `not-evaluated`，reason 为 `no-scoped-command-declared`；rerun 无 mustfix。此项不称为 gate pass。
- Registry `--check` 退出 1，known-sample `supervisor-bus-identity.sh` 缺失；未改动的 primary baseline 同样失败。`--scan` 读数 refs=0 / universe=0 / carriers=38；未添加 scanner stub 或 waiver。
- 本次记录不执行 full suite、fan-in 或 final merge；final merge 与 anti-drift 由 coordinator 后续处理。

该轴仍暗,理由:本任务测量路由与音频质量；未执行结构复杂度或依赖图测量。

### Human adjudication required

AC5/AC6 是真实未满足的质量约束，不是仅缺证据；当前任务不得 done。需要 owner 裁定：将负结果交付单独接受、预注册新的质量实验，或拒绝 candidate。当前请求是保留原 AC 与未满足复选框，并单独将任务 park 为 `needs-human`；不修改任何 AC threshold，不把 `no_go` 当作 AC5/AC6 通过。

### Correction — supersedes prior duty claim; pending corrected readouts

复核原契约后确认 duty=tse validModelSamples/listeningSamples（run-oracle-routing.mjs:38）；此前 0.1976124 是 routedSampleFraction，不能声称 τ=4 在 duty 预算内。旧 stable SHA 16e46... 对应的 duty 标签已作废，当前从同一43个 sealed contexts 无推理重导出，等待最终读数。AC3/AC4 暂保持未勾。
