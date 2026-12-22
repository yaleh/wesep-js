---
id: wesep-a2-parity-thresholds
title: A2 parity 工具 + 预注册阈值 + 参考长度/长输入分桶报告
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-a1-export-wrapper
goal_ac: AC-001
---
## Proposal

实现 parity 工具：同一冻结样本集上逐条比较 Python WeSep 推理与 ONNX Runtime 推理。阈值必须先预注册到 `evidence/parity/parity-criteria.json`（`lockedAt`、`commit`、`sampleSetId`、`checkpointSha256`、`thresholds.maxAbsDiff/meanAbsDiff/sisdrDelta`），并在任何结果产生前提交；结果写入 `evidence/parity/parity-report.json`，按四个分桶报告 `count`、`maxAbsDiff`、`meanAbsDiff`、`sisdrDelta`、`orderChanged`：参考 3 s、5 s、10 s，以及长输入分桶（含接近 55–60 s 的样本，记录实际长度直方图）。私有样本路径由环境变量 `WESEP_SAMPLES` 注入，音频不入仓库；仓库只保存脚本、schema 与脱敏/合成 fixture。

## AC

- [ ] `python3 tools/parity/parity.py --samples "$WESEP_SAMPLES" --onnx /tmp/wesep-export/model.onnx --criteria evidence/parity/parity-criteria.json --out evidence/parity/parity-report.json` 退出 0
- [ ] 报告中 `ref3s`/`ref5s`/`ref10s`/`inputLong` 四个分桶 `count > 0`，且 `inputLong` 记录长度直方图与最大输入秒数
- [ ] `git merge-base --is-ancestor "$(node -e 'console.log(require(\"./evidence/parity/parity-criteria.json\").commit)')" "$(node -e 'console.log(require(\"./evidence/parity/parity-report.json\").commit)')"` 退出 0（先注册阈值后出结果）
- [ ] 报告 `sampleSetId` 与 `checkpointSha256` 与 criteria 逐字相等
- [ ] `python3 -m pytest tools/parity/tests -q` 退出 0

## DoD

在冻结样本上实际产出报告；阈值提交严格早于报告提交；四个分桶都有真实数据；报告给出波形级差异、SI-SDR、retention/leakage 与 `orderChanged`；未达标时如实写 red 并保持 G1 active，绝不事后放宽阈值。

## Touches

- `tools/parity/parity.py` (new)
- `tools/parity/metrics.py` (new)
- `tools/parity/criteria.schema.json` (new)
- `tools/parity/make_frozen_samples.py` (new)
- `tools/parity/requirements.txt` (new)
- `tools/parity/tests/test_metrics.py` (new)
- `tools/parity/tests/test_parity.py` (new)
- `tools/parity/tests/test_samples.py` (new)
- `evidence/parity/parity-criteria.json` (new)
- `evidence/parity/parity-report.json` (new)
- `tasks/wesep-a2-parity-thresholds.md`
