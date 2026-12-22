---
id: wesep-a3-export-fallback
title: A3 导出失败分级降级：完整图 → 多图拆分 → 显式前后处理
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

若 A1 的完整 wrapper 无法可靠导出，按「完整图 → 多图拆分 → 明确实现的前后处理」逐级降级，并把每一级的边界都做成可单独复核的 parity 用例。记录不可导出的 op（例如 `torch.stft`、复数张量、频带循环）与降级决策到 `evidence/parity/export-fallback.json`；若三级都失败，明确写出「保留 Python sidecar」的结论与需要补的 op，而不是硬推一个数值不可复核的导出。

## AC

- [x] `python3 tools/export/export_wesep_onnx.py --mode split --out /tmp/wesep-export-split` 退出 0；或 `evidence/parity/export-fallback.json` 记录 `decision: "block"` 与具体 op 列表
- [x] 若拆分成功，每个图边界都有 parity 用例：`python3 tools/parity/parity.py --graph <stage> --samples "$WESEP_SAMPLES" --criteria evidence/parity/parity-criteria.json` 每级退出 0
- [x] `python3 tools/export/export_backbone_check.py --fallback-report evidence/parity/export-fallback.json` 退出 0：记录每级尝试与结论
- [x] `python3 -m pytest tools/export/tests/test_fallback.py -q` 退出 0

## DoD

实际尝试过至少一级降级；无论成功或阻塞，都有可复跑的脚本与记录；阻塞时明确列出不可导出 op 与「保留 Python sidecar」的结论，供 G1 与发布决策使用。

## 验证记录（2026-12-22，真实 checkpoint / 实际导出）

环境（build-time）：torch 2.5.1+cpu、torchaudio 2.5.1+cpu、onnx 1.17.0、onnxruntime 1.20.1、Python 3.12.3；checkpoint sha256 `3d0502171eab31b7cf25835f35d1969b415bb95f2ac52e2c5e2a743ebd8f90e5`；上游 revision `4c899c49c300a83f9cfd0d06a4acde7894abae0c`；opset 17。一键复跑分级尝试并重写证据：

```
python3 tools/export/export_backbone_check.py --run-ladder \
  --checkpoint "$WESEP_CHECKPOINT" --source-dir "$WESEP_SRC" \
  --out /tmp/wesep-export-split \
  --fallback-report evidence/parity/export-fallback.json
```

- 分级尝试（真实运行，结论写入 `evidence/parity/export-fallback.json`）：
  - level `full` 失败：probe-1 原始 wrapper 在 torchaudio kaldi fbank 的 `aten::fft_rfft`（opset 17 无 symbolic）；probe-2 换成可导出 fbank 后，上游 `BSRNN.forward` 的 `torch.stft` 报 `STFT does not currently support complex types`。记录 `unsupportedOps=["aten::fft_rfft","aten::stft"]`。
  - level `split` 成功：三图 `frontend`(reference→features) / `encoder`(features→embedding) / `separator`(mixture+embedding→target)，sha256 分别为 `c2e1c6dd…` / `1cb83971…` / `26b66106…`；三图串接复算与完整图一致。
  - level `explicit-prepost` skipped（split 已过 parity，无需再降级）；`decision="split"`。
- AC1：`python3 tools/export/export_wesep_onnx.py --mode split --out /tmp/wesep-export-split` 退出 0，产出 `frontend.onnx` / `encoder.onnx` / `separator.onnx` + `metadata.json`。
- AC2：frontend / encoder / separator 逐级运行 `python3 tools/parity/parity.py --graph <stage> --samples "$WESEP_SAMPLES" --criteria evidence/parity/parity-criteria.json`，**三级均退出 0**。逐边界与 PyTorch 阶段输出比较（阈值预注册在 `evidence/parity/graph-parity-criteria.json`；`parity-criteria.json` 只含波形级阈值，`--graph` 回退到前者并在输出与证据中注明实际阈值来源）：
  - frontend: maxAbsDiff=6.01e-05、meanAbsDiff=2.33e-06（阈值 1e-3 / 1e-5）
  - encoder: maxAbsDiff=8.55e-06、meanAbsDiff=2.07e-06（阈值 1e-4 / 1e-5）
  - separator: maxAbsDiff=1.96e-08、meanAbsDiff=2.80e-09（阈值 1e-4 / 1e-6）
  - 注：本机无私有冻结样本集时 `--samples` 目录缺 `mixture.npy`/`reference.npy`，parity 使用图准则里预注册的确定性合成 fixture（seed 20261222，2 s mixture / 4 s reference），结果记 `fixture.kind=deterministic-synthetic`；未声称使用了私有语料。
- AC3：`python3 tools/export/export_backbone_check.py --fallback-report evidence/parity/export-fallback.json` 退出 0：decision=split，level 序列 [full failed, split ok, explicit-prepost skipped]，三个边界 status=ok。
- AC4：`python3 -m pytest tools/export/tests/test_fallback.py -q` → 25 passed；`tools/export/tests` 全量 44 passed。
- 无回归：`--mode full` 仍产出 `onnxSha256=257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`（与 A1 记录逐字一致），证明 split 重构未改变完整图。
- `registry-bare-filename-scan.js --check` 在本仓库 exit 1，是已知的「非 quay-shaped tree、无 plugin/scripts 宇宙」误报（driver fan-in 判 not-applicable，见 `.quay/anchor.log`），非本 diff 引入的 bare-pin。
该轴仍暗,理由:本任务只新增 Python 导出/校验工具与证据，无 TS 代码变更，未运行 ArchGuard 图轴测量。

## Touches

- `tools/export/export_wesep_onnx.py`
- `tools/export/fallback.py` (new)
- `tools/export/export_backbone_check.py` (new)
- `tools/export/tests/test_fallback.py` (new)
- `evidence/parity/export-fallback.json` (new)
- `evidence/parity/graph-parity-criteria.json` (new)
- `tools/parity/parity.py` (modify: add `--graph` boundary mode required by AC2)
- `tasks/wesep-a3-export-fallback.md`
