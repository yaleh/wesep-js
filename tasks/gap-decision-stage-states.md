---
id: gap-decision-stage-states
title: 判定层四态接口与路由不变量
status: ready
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

- [ ] `node --import tsx --test test/decision-stage.test.ts` 退出 0；具名子测实际执行：四态穷尽与区间覆盖/互斥正控通过，"unknown 回放""target 送分离""区间重叠""缺 state"四条负控非零拒绝。
- [ ] `node tools/experiments/cascade/run-real-cascade.mjs --phase wesep-baseline --decision-stage contract --manifest "$WESEP_PILOT_MANIFEST" --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --activity-report evidence/continuous/activity-gate-evaluation.json --private-out "$WESEP_DECISION_PRIVATE" --out evidence/cascade/decision-contract.json` 退出 0；只产生四态 segments 与路由，不改变 B0/B1/B2 既有输出，不覆盖 canonical 级联报告。
- [ ] `node tools/experiments/cascade/check-decision-contract.mjs --report evidence/cascade/decision-contract.json --private "$WESEP_DECISION_PRIVATE"` 退出 0；checker 从私有 segments 重算四态覆盖、互斥、单调与四条路由不变量，并对篡改一条 segment 的负控非零拒绝。
- [ ] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/decision-stage.test.ts` 退出 0；仓内无音频/embedding/逐帧分数/私有路径索引。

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
