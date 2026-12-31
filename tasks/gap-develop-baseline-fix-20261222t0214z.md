---
id: gap-develop-baseline-fix-20261222t0214z
title: develop 基线连续 3 次非 clean（13476 分钟，not-evaluated）—— 修基线，别让
  baseline-red-exempt 继续照常落地
status: needs-human
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: 4b9b78b1a8da071f350fed2ae8dc6fbbd07df735
  nonCleanSince: 2026-12-22T02:14:19.000Z
  consecutiveNonClean: 3
  ageMinutes: 13476
  state: not-evaluated
---
## Finding
develop 基线已经连续 **3** 次求值非 clean（起点 `2026-12-22T02:14:19.000Z`，年龄 13476 分钟；state=not-evaluated (no-baseline-rerun-command: no baseline rerun command: no-rerun-command-declared)）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：consecutiveNonClean, ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=4b9b78b1a8da071f350fed2ae8dc6fbbd07df735，evaluatedAt=2026-12-31T10:50:47.523Z）：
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

## Evidence — 2026-12-31
以下实现与命令读数由 coordinator 报告；本次 ABI 更新者直接重读了 task_get/task_check，但未独立执行这些验证命令。WT = `/data/home/yale/work/wesep-js-worktrees/gap-develop-baseline-fix-20261222t0214z`。

- 既有修复提交 `e8669b9` 仍是唯一产品增量：`.quay/config.yml` +3，声明 `loop.rerun_command: ['node','--import','tsx','--test','{files}']`。当前 worktree HEAD 为 `a924ae849a0a14fa91298d2e5292d0e3a2941779`，包含 develop `eb331a7e5e4b87b9391643e3a9ca0f3059a8b772`；develop 配置尚无该声明。包含 develop 不等于修复已落地。
- 生产读取路径 `readLoopFanInContract` 读出了所声明的 rerun array，`resolveRerunCommand` 解析得到精确预期 argv。这只证明命令声明与解析接线，不证明真实基线求值已经恢复。
- 实际窄正控 `node --import tsx --test <WT>/test/audio.test.ts`：tests=10/pass=10/fail=0/exit=0。该文件不是 Finding 中列出的红文件（Finding 没有具名红文件），且该次 worktree 验证不冒充 develop 上的原始 AC1 读数。
- 缺失文件负控：exit=1，输出 `Could not find`。刻意构造的 `.quay` 临时断言 fixture 负控：tests=1/pass=0/fail=1/exit=1；本任务拥有的该 fixture 已移除。
- 探针最初错误地预期 `# tests 12` 并使用不匹配的 reporter regex，在产品正控已经 exit=0 之后探针失败；随后按源码支持的实际 10 条测试及 spec reporter 修正，完整探针最终 exit=0。保留初次探针错误与修正过程，不把它改写成从未失败，也不把探针错误归为产品测试失败。
- `verify-run` 进程 exit=0，但分类为 `not-evaluated/no-scoped-command-declared`，因为没有 `scoped_command`；不是 scoped verification 通过。`verify-rerun` 分类为 `not-evaluated/verify-state-missing`，不是重跑通过。
- mandatory bare `--check`：exit=1，known-sample `supervisor-bus-identity.sh` 缺失。`--scan`：refs=0/carriers=28/universe=0；这不是 `--check` 通过。`git ls-tree develop -- plugin/scripts` 输出为空，支持已报告的 known-sample 不在该 develop 树中的归因，但不豁免或伪造该检查通过。
- 本次 Touches 更新前 anti-drift exit=1，唯一原因是 `.quay/config.yml` out-of-declared。本次仅补充真实产品改动的 Touches 声明；未报告更新后 anti-drift 复跑或通过。
- `diff --check` clean，仅代表差异格式卫生。未运行 full suite，未运行 fan-in，未写入真实 `.quay/develop-red-set.json` carrier，也没有任何真实落地后求值证据。当前 live baseline 仍为 `state=not-evaluated`、`consecutiveNonClean=3`，没有已记录红文件；不能由命令可执行性推导为 clean。

该轴仍暗,理由:本任务只修复基线逐文件重跑命令声明，未测量架构 L_D/L_G；命令可执行性不冒充架构读数。

## Needs-Human
- 阻碍原因：这是验收契约与缺失真实证据的裁定阻塞。AC1 引用「上面列出的红文件」，但 Finding 没有任何具名红文件；不得以空集合全绿、任意替代文件通过或 rerun 配置存在为由勾选。AC2/DoD 所要求的真实修复后求值与落地证据尚不存在；live baseline 仍为 `not-evaluated/consecutiveNonClean=3`。全部原始复选框文字和未勾状态保留，执行者未更改或放宽验收含义。
- 请 owner 裁定选项 (1)：授权明确的 evaluator-repair AC，并把落地后观察拆成带依赖关系的独立任务；或选项 (2)：在原始验收条件不变的前提下，提供有效的 pre-merge baseline evaluation 路径与具名文件。
- 建议选项 (1)。执行者未替 owner 选择任何一个选项，未创建观察任务或依赖边，未勾选外部证据，也未伪造 clean carrier；当前仅以 `needs-human` 停车等待裁定。

## Blocker

**2026-12-31T10:57:49.682Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/3，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：f910f1f1-567d-42eb-a127-fe87143ff4a6
