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
2. 路由实现优先**新增文件**：新 route 模块 + 新的 runner 入口，从既有导出原语组装，**不改钉住文件**。⚠️ `real-detectors.mjs` 与 `run-real-cascade.mjs` 同时被 `cascade-v2.mjs:187` 的 `codeBindings()`（18 文件）与 `activity-root-reader-derivation.json` 的 reader map（20 文件）字节钉住。
3. 若在不改钉住文件的前提下无法实现，**停止并报告，不改钉、不造第二份迁移**；由 owner 决定是否批准一次显式只读迁移（沿用 `activity-root-reader-derivation.json` 的既有机制）并明确 V2 报告 pin 的处理方式。未获批前只做离线仿真。
4. 一次新推理（本地 ONNX、CPU、单线程，不上传/不付费/不训练），写 `evidence/cascade/b2prime-routing.json`；旧报告不动。
5. 报告给出：duty、4 条 overlap 记录的 modelCalls、GT 重叠内物理丢弃秒数、恢复段窗口 SI-SDRi（口径取自 `evidence/cascade/metric-corrections.json`）、误收与严重错人。

## Acceptance Criteria

- [ ] `node --import tsx --test test/cascade-b2prime-routing.test.ts` 退出 0，五个具名子测实际执行、0 skip。
- [ ] 实跑命令退出 0 并写出 `evidence/cascade/b2prime-routing.json`；**4 条 `overlap-snr-*` 记录上 B2′ 的 WeSep 调用次数均 ≥ 1**（当前为 0）。
- [ ] GT 重叠内被物理丢弃（输出精确为零）的目标秒数从 **1.10 s 降到 < 0.35 s**；4 条记录的目标交付率从 **78.1% 升到 > 95%**（口径取自 `gap-cascade-recall-physical-delivery` 的物理列）。
- [ ] heldout duty 落在预注册区间 `[0.10, 0.20]`，扫参表全额披露；若该区间内无可行阈值或交付率无改善，结论写 `no_go` 并保留全部读数，**不调参凑优**。
- [ ] 恢复段的窗口内 SI-SDRi 增量 > 0（与 B2 的当前值对照）。
- [ ] 误收不劣化于 B2（公开口径 ≤ 5.22 s；`wrongPerson` 条目 ≤ 11），严重错人不增加（≤ 7）。
- [ ] 同一命令加 `--rebuild` 退出 0，stable 摘要与执行版逐字节一致，无第二次推理；`evidence/cascade/real-cascade-evaluation.json` 字节 SHA 前后不变。
- [ ] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-b2prime-routing.test.ts` 退出 0，确认仓内无音频/嵌入/逐帧分数/私有路径。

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
