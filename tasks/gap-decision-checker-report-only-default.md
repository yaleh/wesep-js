---
id: gap-decision-checker-report-only-default
title: 修复判定 checker 的 report-only 入口并以原始 goal 判据回归
status: done
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-019
---
## Proposal

GOAL-008 / AC-019 当前仍为假，缺口是判据与 checker CLI 的参数契约不一致，不是四态质量调参。2027-01-01 在主检出逐字执行 `node tools/experiments/cascade/check-decision-contract.mjs --report evidence/cascade/decision-contract.json`，exit 1，stderr 为 `CAUSE=decision-arguments`。`main()` 同时强制要求 report 和 private；但 `checkDecisionContract()` 已提供 `privateOut = defaultPrivateOut()`，支持 WESEP_DECISION_PRIVATE 或现有默认仓外私有根。直接调用无参数函数已真实重算通过：ok=true、32 records、400 segments、4217600 activeSamples。这证明修复可由仓内 CLI 与回归测试完成，不需新推理或放宽判据。

<!-- dedup-ref --> 历史任务 gap-decision-stage-states 已 done 且顶层 goal_ac=AC-019，其 AC 与审计测试运行的 checker 命令均显式传了 --private，未覆盖 goal 实际使用的 report-only 子进程入口；因此旧任务通过未能保证 AC-019 的裸 criterion 可执行。旧完成记录不等于当前 goal 判据成立，故本次重新立案。gap-decision-stage-scoring 属 AC-020 的评分工作，gap-cascade-v2-e2e 属 AC-021 的端到端工作，均不修该入口。

保留 --report 必填、--segments 独立模式与显式 --private 兼容；仅在未传 --private 时采用现有受控默认解析，仍调用同一个真实私有产物重算路径。显式空参数、缺失/不可读私有产物、无效 provenance 或不变量必须非零，不得吞异常、回退 fixture 或只验公开字段。不得改 AC-019 的 criterion/expect、放宽来源锁/哈希/权限/四态检查，不改 B0/B1/B2 输出或增加模型调用。合并候选检查：none found；task-granularity-advice 实测 evaluated=true、peers=[]、mentions=[]，本任务是单一 CLI 契约修复及对应真实判据回归。

## Acceptance Criteria

- [x] `node tools/experiments/cascade/check-decision-contract.mjs --report evidence/cascade/decision-contract.json` exit 0；逐字使用 AC-019 命令、不额外拼接 --private，从真实私有 inputs/segments/source predictions 重算并输出 ok=true，records、segments、activeSamples 均大于 0；核对四态计数与 activity 支撑，不得以 fixture、文件存在或公开报告字段存在充当通过。
- [x] `node --import tsx --test --test-name-pattern='report-only-cli' test/decision-stage.test.ts` exit 0 且实际执行具名回归；测试以子进程运行 --report-only 形式（只传 --report 参数），覆盖默认私有根、WESEP_DECISION_PRIVATE 覆盖、显式 --private 兼容；缺 report、显式空 private、缺失或无效私有根均非零；正臂使用真实已授权产物且不受陈旧输出假绿影响。
- [x] `node --import tsx --test --test-name-pattern='real-private-four-negative-controls' test/decision-stage.test.ts` exit 0 且四个具名子测实际执行；从通过 checker 的真实运行产物制作隔离仓外副本，分别改成 unknown 被回放、target 被送分离、区间重叠、缺 state；每次运行真实 checker 子进程均非零，逐项断言 decision-route / decision-timeline / decision-state 等对应语义原因，不能以参数缺失、缺文件或哈希失配提前失败冒充负控通过。原始私有产物及公开报告保持不变。
- [x] `node --import tsx --test test/decision-stage.test.ts` 与 `npm run typecheck` 均 exit 0；保留 target 直通不送分离、other 静音、unknown 有界且不回放、overlap 必送分离，以及覆盖全部 activity、区间互斥、时间单调的原有断言和篡改来源/公开聚合拒绝测试，不删断言以换绿。

## DoD

真实交付是修复后的 CLI 及可重复执行的回归测试，不是参数设计说明或任务状态。必须逐字运行 AC-019 criterion 得到真实重算 exit 0，并记录命令、退出码、非空计数和四条真实产物变异的具名拒绝原因；撤回该 CLI 修复时 report-only 回归应重现 decision-arguments 红臂。文档同步默认/覆盖/显式参数语义与失败边界。原始私有 inputs/segments、旧 canonical cascade 报告与公开 decision 报告不得被验收测试覆盖；私有路径、媒体、embedding、逐帧分数、逐段产物不进仓，临时副本需受控权限且有界清理。缺任何必需真实证据则保留未完成，不以 not_evaluable、计划或 fixture 顶替。

## Touches

- tools/experiments/cascade/check-decision-contract.mjs
- test/decision-stage.test.ts
- docs/experiments/decision-stage.md
- tasks/gap-decision-checker-report-only-default.md

## Verification (2027-01-01)

实现提交：`d31bb89`；独立审计发现的测试可移植性问题修复提交：`acbdcbf`。以下为执行 worker、独立审计者经协调者提供的实际命令与结果，本次 ABI 更新仅记录这些执行证据，ABI agent 本身不是测试执行者，未另行重跑测试。独立审计及所报问题的修复复验已完成，未剩余已验证的正确性缺陷；任务保持 ready，不执行 done 或 fan-in。

1. `node tools/experiments/cascade/check-decision-contract.mjs --report evidence/cascade/decision-contract.json`：exit 0，`ok=true`，`records=32`，`segments=400`，`activeSamples=4217600`；四态 samples：`target=3425290`、`other=352000`、`overlap=58000`、`unknown=382310`；`maxBufferedSamples=5840`，全部 8 项 `invariantViolations=0`，`modelInvocations=0`。逐字使用原始 AC-019 criterion，只传 --report，从真实私有产物重算。可移植性修复后再次执行该真实 criterion，退出码与上述读数不变。
2. `node --import tsx --test --test-name-pattern='report-only-cli' test/decision-stage.test.ts`：exit 0，`tests=14`、`pass=14`、`fail=0`、`skip=0`。实际执行默认私有根、WESEP_DECISION_PRIVATE 覆盖、显式 --private 兼容正臂，以及缺 report、显式空 private、缺失/无效私有根、malformed/schema/permissions 等负臂。修复前同一命令 exit 1，默认根与 env 覆盖正臂为 `CAUSE=decision-arguments`，形成 report-only 入口红臂。可移植性修复后，独立审计者在隔离且不存在的 HOME 配合有效 WESEP_DECISION_PRIVATE 条件下窄跑该命令，14/14 通过，`fail=0`、`skip=0`，并复跑 `npm run typecheck` exit 0。
3. `node --import tsx --test --test-name-pattern='real-private-four-negative-controls' test/decision-stage.test.ts`：exit 0，`tests=5`、`pass=5`、`skip=0`。四个具名子测均使用通过 checker 的真实产物隔离副本，真实 checker 子进程各 exit 1：unknown 被回放 → `decision-route`；target 被送分离 → `decision-route`；区间重叠 → `decision-timeline`；缺 state → `decision-state`。拒绝原因是上述精确语义原因，不是 hash、arguments 或缺文件提前失败。可移植性修复后再次执行该命令，仍为 5/5 通过，上述拒绝原因不变。
4. `node --import tsx --test test/decision-stage.test.ts`：exit 0，31/31 通过，`skip=0`；`npm run typecheck`：exit 0。旧断言保留，文档已同步默认/覆盖/显式参数语义与失败边界。独立审计者在发现可移植性问题前已复跑整文件 31/31 与 typecheck；修复并 merge develop 后，主 worker 再次执行上述整文件命令，31/31 通过、`skip=0`，并执行 `npm run typecheck` exit 0。

独立审计发现与修复：原 report-only 测试用 `literalDefaultPrivate` 硬编码默认产物源，在 HOME 隔离但 WESEP_DECISION_PRIVATE 有效时绕过环境解析。`acbdcbf` 改用受支持的 `defaultPrivateOut()` 解析真实源；默认路径臂通过临时 HOME 下的真实私有副本执行，env 覆盖臂使用空 fallback HOME，避免默认目录存在性掩盖覆盖语义。初次修正时 typecheck 捕获 env 推断的 TS2339，补充 `NodeJS.ProcessEnv` 注解后最终 typecheck 通过。上述隔离 HOME 的独立窄跑确认该发现已解决，不宣称未经验证的环境均无缺陷。

快照 guards 核对原始私有 decision 产物及公开 decision/canonical cascade 报告的 bytes/SHA、size、mtime、mode 均不变；原始产物从未写入。临时目录权限 0700，私有副本通过 `t.after` 清理。不增加推理，不修改 goal criterion/expect，不以陈旧公开输出充当通过。

边界复核：malformed/absent inputs 已覆盖；connection/mid-session network failure 不适用，因为 checker 是离线本地读取。

驱动与静态检查读数（不冒充通过）：

- driver `verify-run`：`not-evaluated`，reason=`no-scoped-command-declared`；`verify-rerun`：`not-evaluated`，reason=`verify-state-missing`。两者均不是 pass。
- registry `--check`：exit 1，known-sample 缺少 `plugin/scripts/quay-deliver.ts`，在 pristine develop 上结果相同。
- registry `--scan`：0 refs、universe=0，不构成绿色扫描证明。
- registry `--check-delta`：exit 3，`not-evaluated`，无 plugin universe。
- 主 worker 已通过 merge `2b968cd` 合入前次 ABI 证据提交 `610e841`。
- dark-axis 检查使用 `--root` 指向 worker worktree：exit 0，state=`DISCLAIMED`。
- anti-drift：exit 0，已提交的 3 个实际实现文件全部在原 Touches 声明内；最新 ABI 提交仍由主 worker 合入后复跑最终 anti-drift 与 dark-axis guards，最终 fan-in 交 driver。

该轴仍暗,理由:本次为 CLI 参数契约与真实产物回归修复，未采集架构 L_D/L_G 读数，不以功能测试冒充暗轴读数。

## Blocker

**2027-01-01T10:24:33.167Z — worker 未落地（exited-not-landed）**

- 未落地原因：leftover worktree task/gap-decision-checker-report-only-default still present
- run_id：wk-prod-anchor
- session_id：75797aa5-81a2-4595-938d-194d01739c19
