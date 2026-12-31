---
id: gap-develop-baseline-fix-20261222t0214z
title: develop 基线连续 2 次非 clean（13460 分钟，not-evaluated）—— 修基线，别让
  baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: b84f3fcaacf39f5b4cac7979291d49540156b103
  nonCleanSince: 2026-12-22T02:14:19.000Z
  consecutiveNonClean: 2
  ageMinutes: 13460
  state: not-evaluated
---
## Finding
develop 基线已经连续 **2** 次求值非 clean（起点 `2026-12-22T02:14:19.000Z`，年龄 13460 分钟；state=not-evaluated (no-baseline-rerun-command: no baseline rerun command: no-rerun-command-declared)）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=b84f3fcaacf39f5b4cac7979291d49540156b103，evaluatedAt=2026-12-31T10:34:55.913Z）：
- (载体里没有已记录的红文件：本轮是 `not-evaluated`，基线评估本身没跑成)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## Touches
- tasks/gap-develop-baseline-fix-20261222t0214z.md
- .quay/config.yml

## Acceptance Criteria
- [ ] `node --test <上面列出的红文件>` 在 develop 上全绿（待本任务）
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## Evidence
- config fix committed as `e8669b9`.
- One-file rerun `node --import tsx --test test/errors.test.ts` passed 7/7.
- `--verify-run`: not-evaluated (`no-scoped-command-declared`).
- `--verify-rerun`: not-evaluated (`verify-state-missing`).
- Registry `--check` is inapplicable here because the `plugin/scripts` universe is absent; `--scan` found 0 bare refs in 27 carriers.
- Anti-drift passed: 1 actual file within Touches.

该轴仍暗,理由:develop 基线尚未完成一次真实 clean 求值。

## Blocker

**2026-12-31T10:50:09.074Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/3，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：a57642c7-c825-495f-a500-9953dc191e2e
