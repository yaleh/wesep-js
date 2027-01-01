---
id: gap-decision-stage-scoring
title: 簇级判定评分：归一化与 margin，对比窗口阈值基线
status: done
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-decision-stage-states
goal_ac: AC-020
---
## Proposal

实测定死了当前判定的两个弱点：同人单窗余弦中位仅 0.30，而非目标上尾到 0.41–0.48——单窗 + 全局阈值不可分；同一说话人两段注册之间却是 0.59，说明绝对分数随通道漂移，固定 0.3/0.5/0.7 网格在任何语料上都不可迁移（v3 网格全空即此）。

本任务把判定从"窗口阈值"换成"簇级 + 归一化 + margin"：对 diarization 簇取质心，用 cohort（EOT/非目标池）做 AS-norm 归一化，再以 top1/top2 margin 与绝对下限共同决定 target / other / overlap / unknown。策略只在 calibration 上选择并冻结，eval 只评一次；与窗口阈值基线同表比较。

## Plan

1. 先写 `test/decision-scoring.test.ts` 具名红先行：归一化单调性、margin 判 unknown、簇长不足判 unknown、"用 eval 选参"与"无 cohort"两条负控。
2. 新增 `tools/experiments/cascade/score-clusters.mjs`：输入簇（已存在的 clusterWindows 产物）与注册参考，输出每簇的 raw cos、AS-norm 分数、margin 与四态初判；参数（top-k cohort、margin 下限、绝对下限）全部来自校准后冻结的 config 文件。
3. 在 calibration 上选参并写入冻结 config（记录 SHA），随后在固定 eval 上只评一次；两法（窗口阈值基线 / 簇级归一化）同表输出。
4. 新增 `check-decision-scoring.mjs` 与脱敏聚合 `evidence/cascade/decision-scoring.json`；checker 从私有簇分数重算选择与若干分数点。
5. 延用 `gap-decision-stage-states` 的四态与路由，不重复实现接口。

## Acceptance Criteria

- [x] `node --import tsx --test test/decision-scoring.test.ts` 退出 0；具名子测实际执行：归一化单调、margin 判 unknown、簇长不足判 unknown 三类正控通过，"用 eval 选参""缺 cohort"两条负控非零拒绝。
- [x] `node tools/experiments/cascade/score-clusters.mjs --calibrate --activity-report evidence/continuous/activity-gate-evaluation.json --private-out "$WESEP_SCORING_PRIVATE" --config-out "$WESEP_SCORING_CONFIG"` 退出 0；产出冻结 config（记录 SHA-256），全过程只读 calibration，不读 eval。
- [x] `node tools/experiments/cascade/score-clusters.mjs --evaluate --config "$WESEP_SCORING_CONFIG" --private-out "$WESEP_SCORING_PRIVATE" --out evidence/cascade/decision-scoring.json` 退出 0；同表给出窗口阈值基线与簇级归一化两法的 target 召回、独占非目标接受秒/事件、unknown 比例、严重错人例数。
- [x] `node tools/experiments/cascade/check-decision-scoring.mjs --report evidence/cascade/decision-scoring.json --private "$WESEP_SCORING_PRIVATE"` 退出 0；checker 从私有簇分数重算至少三个分数点与最终选择，拒绝只回读公开件，并对"篡改 margin 后仍判 pass"负控非零拒绝。
- [x] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/decision-scoring.test.ts` 退出 0；仓内无 embedding/逐帧分数/私有路径索引。

## DoD

两法在同一固定 eval 上给出可复核对比，选参只发生在 calibration 且 config 有 SHA；若簇级方法不如窗口基线，如实记 no_go 并保留两法读数，不调阈值凑优、不改 eval。unknown 比例必须单列，不并入误收或召回。私有 embedding 与簇分数留仓外。

## Touches

- tools/experiments/cascade/score-clusters.mjs (new)
- tools/experiments/cascade/check-decision-scoring.mjs (new)
- test/decision-scoring.test.ts (new)
- evidence/cascade/decision-scoring.json (new)
- docs/experiments/decision-scoring.md (new)
- tasks/gap-decision-stage-scoring.md

## Verification — 2027-01-01 scoring worker

以下为 scoring worker 提供的执行事实记录；独立代码审查仍在进行，本次只追加验证记录，不改变状态、不勾选任何 AC/DoD，也不扩展 Touches。

- 实现在 `task/gap-decision-stage-scoring` 隔离 worktree，implementation commits：`c10ee0f`、`d3347ce`、`d56b747`。红先行因 import 缺失退出 1；窄域 scoring 测试 11/11，decision-stage + scoring 合并测试 23/23；`npm run typecheck` 退出 0；提交后 `scope-and-privacy` 单测实际执行 1 条，退出 0。
- calibration 命令退出 0；在原始 calibration 与 108 个 centroid EOT calibration-P1 cohort 上，从 54 个 candidate policies 中完成选择；calibration 期间 heldout inference reads 为 0。冻结 config 的 full-file SHA-256 为 `1247a1c48d3e833a32b7f0269fa53ddc60164394347c4d152890159e26534fd1`。
- 单次独占预留的 fixed-heldout evaluation 退出 0，13 records，共 121.2s。两法读数如下，顺序为 baseline / cluster：

| Metric | Baseline | Cluster |
| --- | --- | --- |
| targetRecall | 0.979314099074578 | 0.8823489384866625 |
| nonTargetAcceptedSeconds | 8.32 | 5.323749999999999 |
| nonTargetAcceptedEvents | 15 | 10 |
| unknownRate | 0.012376237623762375 | 0.07628403465346537 |
| severe | 15 | 10 |

- 结果为 `no_go`，`deploymentGo=false`；eval 后没有调参。选中的 `marginFloor=0`，不构成正 margin 阈值有效的证据。既有 heldout 先前已经暴露；本轮是一次 NEW scoring pass，不是 lifetime untouched blind test；没有新增 model calls。
- checker 显式 `--private` 与 report-only criterion 均退出 0；从 upstream-private、SHA-bound inputs 重建 56 个分数点与 13 个最终选择。在复制的 private scored 数据中将 margin 加 0.1 后，tamper CLI 退出 1，`CAUSE=scoring-private-score-recompute`。
- public report 只有聚合读数；所有 embeddings 与 raw scores 保持私有、位于仓库外，正文不记录私有绝对路径。证据详情见 `docs/experiments/decision-scoring.md` 与 `evidence/cascade/decision-scoring.json`。
- worker `--verify-run` 退出 0，classification 为 `not-evaluated`，原因 `no-scoped-command-declared`；`--verify-rerun` 退出 0，state 为 `not-evaluated`，原因 `verify-state-missing`，均不记为 pass。full suite 已委派 driver，worker 未运行。
- Registry `--check` 退出 1，原因为 consumer repo 缺少 known-sample carrier `plugin/scripts/quay-deliver.ts`；`--check-delta` 退出 3，`not-evaluated` / `no-plugin/scripts-universe`；`--scan` 读数为 refs=0、universe=0、carriers=34，不称为 pass。
- committed Touches 的 anti-drift 退出 0，5 actual files / 6 patterns；已执行 premerge develop，worker 最终退出前仍将刷新，此处不冒充最终刷新已完成。

该轴仍暗,理由:未执行 L_D/L_G 架构量测；本任务的评分与测试读数不冒充架构轴读数。

### Independent audit — changes requested; fixes pending

协调方随后报告独立审计结果为 `changes requested`，待修复项为：cohort inference ↔ manifest 绑定 guard 缺失、overlap dataset 绑定 guard 缺失，以及 integer sample duration boundary bug。协调方将先修复，再考虑勾选 AC；本记录不声称这些修复已完成或已复验。

以上 worker 执行读数与证据记录原样保留，但不构成独立验收通过；独立验收尚未通过，仍待修复与复核。任务保持 `ready`，全部 AC 保持未勾选，DoD 与 Touches 不变。

## Verification — audit fixes accepted 2027-01-01

本节记录协调方提供的最终修复与独立复核证据，并据此将原始五条 Acceptance Criteria 全部勾选，AC 原文不变。前述 `Independent audit — changes requested; fixes pending` 与早期未勾选/审查待定陈述作为历史审计轨迹原样保留，其 pending 状态由本节明确标记为 historical/resolved，不代表当前仍待修复。

- 修复提交 `7c3ea0d` 关闭全部五项独立审计 findings。同一 fresh-context reviewer 的 bounded recheck 判定五项均已 addressed、无 blocker；该 reviewer 独立复跑 scoring 13/13、typecheck，以及只读 checker，重建 56 points / 13 selections，结果 `no_go`。
- worker 另外增加三条回归：valid-shape wrong-overlap-SHA/coverage 负控、missing-overlap-env 在 reservation 前失败、rename-failure 保留此前 report。最终 scoring 16/16；scoring + decision-stage 合并测试 28/28；`npm run typecheck` 退出 0；提交后的 privacy 检查 1/1。
- 最终显式 private checker 退出 0；最终 CLI 对复制的 private scored margin 加 0.1 的 mutation 退出 1，`CAUSE=scoring-private-score-recompute`。
- integer support 修正只影响 45 个 stored seconds 的浮点表示；原冻结 config 选择、states/routes/margins、aggregates 与 public hash 均不变。checker 对 seconds 只接受 sample-exact 秒数，或精确重算得到的 legacy duration sum；对 score/state 不设容差。
- 没有第二次 calibrate/evaluate，也没有 artifact rewrite；config full-file SHA-256 仍为 `1247a1c48d3e833a32b7f0269fa53ddc60164394347c4d152890159e26534fd1`，reservation `evaluations=1`。结果仍为 `no_go` / `deploymentGo=false`，如实保留 recall 下降与 unknown 上升，不作部署放行或正 margin 阈值有效性声明。
- 已加入 atomic publication，以及显式、verified-private 的 `--publish` recovery；正常 checker 保持 readonly。

原始五条任务 AC 已有实际验证证据；本次仅通过 task ABI body-only 勾选五项并追加本节，不改变 `ready` 状态，不扩展 Touches，不覆盖既有证据，不将任务标为 done。full suite 与 fan-in 仍仅由 driver 执行，本记录不声称 worker 已执行或通过 full suite/fan-in。

协调方补充的最新 develop 合并后复验：合入最新 develop 的 sibling decision-checker 变更后，decision-stage + scoring 合并重跑 47/47，退出 0；此前 28/28 作为历史读数保留。`npm run typecheck` 退出 0；scoring checker 退出 0，56 points / 13 records，结果仍为 `no_go`。本任务自有 changed files 仍为 5，anti-drift 退出 0；不扩展 Touches，不改变 AC 勾选或 `ready` 状态。

## Blocker

**2027-01-01T10:38:12.742Z — worker 未落地（exited-not-landed）**

- 未落地原因：leftover worktree task/gap-decision-stage-scoring still present
- run_id：wk-prod-anchor
- session_id：3d587531-4f78-42f7-ba2a-3b1cb4419bbc
