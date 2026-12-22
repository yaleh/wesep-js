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

- [x] `python3 tools/parity/parity.py --samples "$WESEP_SAMPLES" --onnx /tmp/wesep-export/model.onnx --criteria evidence/parity/parity-criteria.json --out evidence/parity/parity-report.json` 退出 0
- [x] 报告中 `ref3s`/`ref5s`/`ref10s`/`inputLong` 四个分桶 `count > 0`，且 `inputLong` 记录长度直方图与最大输入秒数
- [x] `git merge-base --is-ancestor "$(node -e 'console.log(require("./evidence/parity/parity-criteria.json").commit)')" "$(node -e 'console.log(require("./evidence/parity/parity-report.json").commit)')"` 退出 0（先注册阈值后出结果）
- [x] 报告 `sampleSetId` 与 `checkpointSha256` 与 criteria 逐字相等
- [x] `python3 -m pytest tools/parity/tests -q` 退出 0

## DoD

在冻结样本上实际产出报告；阈值提交严格早于报告提交；四个分桶都有真实数据；报告给出波形级差异、SI-SDR、retention/leakage 与 `orderChanged`；未达标时如实写 red 并保持 G1 active，绝不事后放宽阈值。

验证记录（2026-12-22，真实 checkpoint / 私有冻结样本）：
- 冻结样本集 `sampleSetId=c591f627bc7d581cd4348db3ccbe632424770d2365bce81b232c5fc7eb490113`：ref3s×2、ref5s×2、ref10s×2、inputLong×3（实测长度 55.0/58.0/60.0 s）。样本根 `/data/home/yale/.local/share/wesep-js-parity/samples-v1`，音频不入仓库；构建脚本 `tools/parity/make_frozen_samples.py`，同参数重建后 audio sha256 逐字相同。
- 预注册：阈值 `maxAbsDiff=1e-4`、`meanAbsDiff=1e-6`、`sisdrDelta=0.1` dB 于 `lockedAt=2026-12-22T02:50:18Z` 写入并提交（commit `90a2ab3`，同一内容的元数据填充 `98bfad1`），严格早于任何 parity 推理。
- 报告生成于 commit `f64d7c4`（`evidence/parity/parity-report.json` 由 `f698ffd` 入库）。命令退出 0，`overall.pass=true`、`orderChanged=false`：
  - ref3s：n=2，maxAbsDiff=8.20e-8，meanAbsDiff=2.59e-9，sisdrDelta=-5.0e-7 dB
  - ref5s：n=2，maxAbsDiff=3.17e-8，meanAbsDiff=1.17e-9，sisdrDelta=0.0 dB
  - ref10s：n=2，maxAbsDiff=3.73e-8，meanAbsDiff=1.74e-9，sisdrDelta=+1.0e-6 dB
  - inputLong：n=3，maxAbsDiff=5.18e-6，meanAbsDiff=2.46e-8，sisdrDelta=-9.0e-6 dB，lengthHistogram `{"55.0":1,"58.0":1,"60.0":1}`，maxInputSeconds=60.0
- 全部桶均在预注册阈值内；retention/leakage 差值与 SI-SDR 一并入库（inputLong leakageDelta≈-2.4e-4 dB，retentionDelta≈-3.7e-6 dB）。未事后放宽任何阈值。
- AC 逐条实跑：AC1 退出 0；AC2 断言退出 0（四桶 count>0、直方图与 maxInputSeconds 存在）；AC3 `git merge-base --is-ancestor 90a2ab3 f64d7c4` 退出 0；AC4 sampleSetId/checkpointSha256 逐字相等；AC5 `pytest tools/parity/tests -q` → 34 passed。
- 独立复核：GOAL-001 的 AC-001 criterion 在任务分支实际运行通过（`parity ok: ref3s=2 ref5s=2 ref10s=2 inputLong=3`）。
该轴仍暗,理由:本任务只新增 Python parity 工具与预注册证据，未运行 ArchGuard 图轴测量（代码面无 TS 变更）。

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
