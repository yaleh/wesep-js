---
id: gap-decision-stage-states
title: 判定层四态接口与路由不变量
status: done
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-019
---
## Proposal

三段式架构的第 2 段目前不存在：级联把"这段要不要处理"交给 SV 阈值，输出只有 keep/mute，错误因此都变成静默泄漏或错误直通。本任务只做**接口与路由不变量**，不含质量调参：

判定层接收第 1 段的活动区间，输出 `segments[]`，每段恰为四态之一——`target`（目标单人，直通）、`other`（他人，静音）、`overlap`（目标与干扰同一时间，送分离）、`unknown`（判不了，进有界缓存后丢弃，绝不回放）。四态是显式枚举，不允许用"未保留"隐式表达 unknown。

不变量：区间互不重叠且按时间单调；四态并集覆盖活动支撑；`target` 永不进入分离；`other` 永不输出；`unknown` 永不回放且有界；`overlap` 必须进入分离路径。本任务的 checker 就是从真实运行产物重算这些不变量，并带四条负控。

## Plan

1. 先写 `test/decision-stage.test.ts` 具名红先行：四态穷尽、区间覆盖与互斥、四条路由负控（unknown 回放 / target 送分离 / 区间重叠 / 缺 state）。
2. 新增 `tools/experiments/cascade/decision-stage.mjs`：输入 activity 区间与（暂由调用方提供的）簇判定，输出四态 segments 与路由码；不在此处做分数计算（那是下一任务）。
3. 在 `run-real-cascade.mjs` 增加 `--decision-stage contract` 模式：仅用现有 diarization 簇与阈值产生四态并落盘 segments 与路由，不跑新模型、不改分离路径行为。
4. 新增 `check-decision-contract.mjs` 与脱敏聚合 `evidence/cascade/decision-contract.json`；checker 必须从私有 segments 重算不变量，而不是回读公开件数字。

## Acceptance Criteria

- [x] `node --import tsx --test test/decision-stage.test.ts` 退出 0；具名子测实际执行：四态穷尽与区间覆盖/互斥正控通过，"unknown 回放""target 送分离""区间重叠""缺 state"四条负控非零拒绝。
- [x] `node tools/experiments/cascade/run-real-cascade.mjs --phase wesep-baseline --decision-stage contract --manifest "$WESEP_PILOT_MANIFEST" --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --activity-report evidence/continuous/activity-gate-evaluation.json --private-out "$WESEP_DECISION_PRIVATE" --out evidence/cascade/decision-contract.json` 退出 0；只产生四态 segments 与路由，不改变 B0/B1/B2 既有输出，不覆盖 canonical 级联报告。
- [x] `node tools/experiments/cascade/check-decision-contract.mjs --report evidence/cascade/decision-contract.json --private "$WESEP_DECISION_PRIVATE"` 退出 0；checker 从私有 segments 重算四态覆盖、互斥、单调与四条路由不变量，并对篡改一条 segment 的负控非零拒绝。
- [x] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/decision-stage.test.ts` 退出 0；仓内无音频/embedding/逐帧分数/私有路径索引。

## DoD

四态接口在真实运行产物上成立：每条 segment 恰好一个状态、覆盖活动支撑、路由不变量由 checker 重算验证，负控真实非零。本任务不声称判定质量或级联效果改进——那属于 AC-020/AC-021。若某条不变量因现有 diarization 输出无法满足，须如实记录并停在 needs-human，不得放宽不变量。

## Touches

- tools/experiments/cascade/decision-stage.mjs (new)
- tools/experiments/cascade/run-real-cascade.mjs
- tools/experiments/cascade/check-decision-contract.mjs (new)
- test/decision-stage.test.ts (new)
- evidence/cascade/decision-contract.json (new)
- docs/experiments/decision-stage.md (new)
- tasks/gap-decision-stage-states.md
- evidence/cascade/activity-root-reader-derivation.json

## Verification

以下为 coordinator 提供的实际执行证据记录；本次 ABI 记录操作未自行重跑测试，独立代码审计仍待完成，不声称审计通过。

- 红先行：实现前 decision test 因缺失模块退出 1。
- 最终 `node --import tsx --test test/decision-stage.test.ts` 退出 0，9/9 通过；含四条具名子进程负控 unknown 回放 / target 送分离 / 区间重叠 / 缺 state，各自 checker 退出 1。
- 真实 contract runner 的 AC 命令退出 0，使用已授权冻结 manifest/spec 与位于 worktrees 外的默认私有 decision-contract-v1 输出目录。运行产物为 32 records / 400 segments / 4217600 active samples；各态样本数 target=3425290、other=352000、overlap=58000、unknown=382310；max buffer=5840 <=24000；八项 violations 均为 0；new model calls=0。
- Checker 的 AC 命令退出 0，从私有 segments 与 source predictions 重算。重绑哈希后的 segment 篡改负控退出 1，拒绝原因为 decision-route；自洽伪造 state/routes/aggregate hashes 仍被 decision-source-segments 拒绝。
- `npm run typecheck` 退出 0；具名 scope-and-privacy 命令退出 0，1/1 通过。
- 相关 scoped legacy+decision tests 退出 0，46/46 通过；冻结 cache hash 检查通过，覆盖 573 artifacts / 96 outputs；canonical report SHA `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d` 保持不变。
- 提交记录：implementation `70b6df8`，merge `e02f7d2`，docs `865672f`。
- Full suite 未运行，由 driver 负责。
- Iterative verify-run 退出 0，但 classification 为 not-evaluated，原因 no-scoped-command-declared；verify-rerun 退出 0，但 state 为 not-evaluated，原因 verify-state-missing。两者均不是测试通过。
- Required registry `--check` 退出 1，原因为缺失 Quay known carrier（develop 亦缺失）；scan 为 0 refs / universe 0；delta 退出 3、not-evaluated，不能记作通过。
- Hard anti-drift 退出 0，7 个 actual files 均在 8 条 Touches 内。

该轴仍暗,理由:本任务只验证四态接口与路由不变量，未测量 L_D/L_G 架构轴，不以测试通过冒充架构读数。

- 审计更新（coordinator 提供）：此前检查已通过，但独立评审要求修复三项问题：source provenance 缺少 baseline lock 验证；raw options 未解析为 effective paths；public writer 非原子写入。四条 AC 已全部取消勾选，待修复并验证后再记录；不声称独立审计已完成或通过，原 AC/DoD 要求不变。

### Final verification follow-up

以下为 coordinator 提供的最终修复与独立复审结果；本次 ABI 记录操作未自行重跑。此 follow-up 取代上文历史记录中的 audit-pending 与待修复状态，历史记录原样保留。

- 最终实现提交 `98f7a92` 修复全部三项审计缺陷：source provenance 经 validateCache 验证，并绑定 reader/lock/corpus/activity/model/ref/selection/calibration；持久化已解析的绝对 effective source options；public writer 使用 `wx` 临时文件加 rename 原子写入。
- 三项审计回归测试分别覆盖 source-lock drift、unrelated cwd+poisoned defaults、failed rename preserves report。
- `node --import tsx --test test/decision-stage.test.ts` 在 parent 与独立 reviewer 两侧均为 12/12 通过；独立 reviewer 重跑 `npm run typecheck` 退出 0，parent typecheck 亦退出 0；scope-and-privacy 为 1/1 通过。
- 真实 runner 在全新、位于 worktrees 外的默认私有 decision-contract-v2 目录重跑退出 0；checker tests/check 退出 0。产物仍为 32 records / 400 segments / 4217600 active samples；state counts 不变：target=3425290、other=352000、overlap=58000、unknown=382310；八项 violations 均为 0，model calls=0。
- 新报告 reportSha256 为 `0485058157e1aa6cee5c5464bbb8754dfd06e157e4d555b4ba0b04b8d29943d7`。
- Legacy scoped tests 重跑 37/37 通过。
- 独立 re-audit 已完成，结论 CLEAR，无剩余已验证的 correctness defects。
- 四条原始 AC 根据上述修复后证据恢复勾选，原 wording/DoD/Touches 不变；任务保持 ready，不执行 done 翻转。
- Full suite 未运行；最终 fan-in 由 driver 负责。

### Final v3 durability follow-up

以下为 coordinator 提供的最终 v3 耐久性修复与验证证据；本次 ABI 记录操作未自行重跑。此 follow-up 取代 v2 作为最终证据，保留全部历史记录。

- Runtime durable snapshot 修复提交 `40dbc91`；realpath alias/path canonicalization 修正提交 `4461353`。
- 生成时将 activity report 字节以 `wx`、权限 `0600` 快照到 disposable worktree 外的私有目录，避免 worktree 清理使来源消失；effective paths 已冻结。最终使用默认私有 decision-contract-v3。
- 最终 reportSha256 为 `2e791c319e13065bbbed6e44a148d8435eae5acc732dd5f75945b324fcd1853a`；segment hash 保持 `937ebb6958834a0eba79a190c135f89354c770c941cedf04d0a2a7c5389c80d9` 不变。
- 产物计数不变：32 records / 400 segments / 4217600 active samples；各态样本数仍为 target=3425290、other=352000、overlap=58000、unknown=382310；八项 violations 均为 0，new model calls=0。
- 独立最终审计结论 CLEAR；独立 reviewer 在路径 canonicalization 修正后重跑全部 12/12 decision tests，退出 0。Parent `npm run typecheck` 退出 0；scope-and-privacy 退出 0、1/1 通过；checker 退出 0。
- 最终 iterative verify-run / verify-rerun 均退出 0，但分别为 not-evaluated（no-scoped-command-declared）与 not-evaluated（verify-state-missing），均不记作测试通过。
- Worker 未运行 full suite 或最终 fan-in，交由 driver 负责；任务保持 ready，四条 AC 勾选不变，不执行 done 翻转。

## Blocker

**2027-01-01T10:06:36.702Z — worker 未落地（exited-not-landed）**

- 未落地原因：leftover worktree task/gap-decision-stage-states still present
- run_id：wk-prod-anchor
- session_id：0c045ea8-4015-4c4f-9f35-c641689e1324
