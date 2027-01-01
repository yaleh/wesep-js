---
id: gap-decision-stage-scoring
title: 簇级判定评分：归一化与 margin，对比窗口阈值基线
status: ready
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

- [ ] `node --import tsx --test test/decision-scoring.test.ts` 退出 0；具名子测实际执行：归一化单调、margin 判 unknown、簇长不足判 unknown 三类正控通过，"用 eval 选参""缺 cohort"两条负控非零拒绝。
- [ ] `node tools/experiments/cascade/score-clusters.mjs --calibrate --activity-report evidence/continuous/activity-gate-evaluation.json --private-out "$WESEP_SCORING_PRIVATE" --config-out "$WESEP_SCORING_CONFIG"` 退出 0；产出冻结 config（记录 SHA-256），全过程只读 calibration，不读 eval。
- [ ] `node tools/experiments/cascade/score-clusters.mjs --evaluate --config "$WESEP_SCORING_CONFIG" --private-out "$WESEP_SCORING_PRIVATE" --out evidence/cascade/decision-scoring.json` 退出 0；同表给出窗口阈值基线与簇级归一化两法的 target 召回、独占非目标接受秒/事件、unknown 比例、严重错人例数。
- [ ] `node tools/experiments/cascade/check-decision-scoring.mjs --report evidence/cascade/decision-scoring.json --private "$WESEP_SCORING_PRIVATE"` 退出 0；checker 从私有簇分数重算至少三个分数点与最终选择，拒绝只回读公开件，并对"篡改 margin 后仍判 pass"负控非零拒绝。
- [ ] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/decision-scoring.test.ts` 退出 0；仓内无 embedding/逐帧分数/私有路径索引。

## DoD

两法在同一固定 eval 上给出可复核对比，选参只发生在 calibration 且 config 有 SHA；若簇级方法不如窗口基线，如实记 no_go 并保留两法读数，不调阈值凑优、不改 eval。unknown 比例必须单列，不并入误收或召回。私有 embedding 与簇分数留仓外。

## Touches

- tools/experiments/cascade/score-clusters.mjs (new)
- tools/experiments/cascade/check-decision-scoring.mjs (new)
- test/decision-scoring.test.ts (new)
- evidence/cascade/decision-scoring.json (new)
- docs/experiments/decision-scoring.md (new)
- tasks/gap-decision-stage-scoring.md
