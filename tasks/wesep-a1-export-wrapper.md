---
id: wesep-a1-export-wrapper
title: A1 固定 revision 并导出 WeSep 完整 wrapper 至 ONNX（含 60 s 实测）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-001
---
## Proposal

固定 WeSep 上游 revision 与 checkpoint 的 SHA-256，在 `tools/export/` 实现完整推理 wrapper 的 ONNX 导出：特征提取 + ECAPA 说话人编码 + BSRNN 分离 + ISTFT + 输出长度/增益，输入 `mixture Float32[1,N]` 与 `reference Float32[1,M]`，输出 `target Float32[1,K]`。导出时把 sourceRevision、checkpointSha256、onnxSha256、opset、sampleRate=16000、channels=1、referenceMinSeconds=3、referenceMaxSeconds=10、maxInputSeconds=60、outputNormalization=raw、input/output 名称、动态轴写入 `metadata.json`。契约要求 60 s 是消费方分段上限（Voice Input 60 s / relay 20 s），因此导出后必须实测 60 s 与 20 s 输入可跑通并记录峰值 RSS 与时延；实测上限低于 60 s 时 metadata 写实测值并标记 `degraded: true`，不得为满足契约硬写 60。

## AC

- [x] `python3 tools/export/export_wesep_onnx.py --checkpoint "$WESEP_CHECKPOINT" --out /tmp/wesep-export` 退出 0，产出 `model.onnx` 与 `metadata.json`
- [x] `python3 tools/export/export_wesep_onnx.py --self-check /tmp/wesep-export` 退出 0：哈希、opset、输入/输出名与 shape 全部从图与文件实读
- [x] `python3 tools/export/check_max_input.py --onnx /tmp/wesep-export/model.onnx --seconds 60` 与 `--seconds 20` 均退出 0，并把实测 supportedSeconds、峰值 RSS、时延写入 `evidence/model/export-run.json`
- [x] `node -e 'const m=require("/tmp/wesep-export/metadata.json");if(m.maxInputSeconds!==60&&m.degraded!==true)throw new Error("CAUSE=limit-not-measured — 60 s 未通过且未如实降级")'` 退出 0
- [x] `python3 -m pytest tools/export/tests -q` 退出 0（metadata schema、动态轴、哈希校验）

## DoD

在真实 checkpoint 上导出成功；ONNX 在 60 s 输入上实际跑通一次（或如实记录实测上限与降级原因）；`metadata.json` 与导出图逐项一致；`evidence/model/export-run.json` 入库且命令可复跑。

验证记录（2026-12-22，真实 checkpoint）：
- 上游 revision `4c899c49c300a83f9cfd0d06a4acde7894abae0c`，checkpoint sha256 `3d0502171eab31b7cf25835f35d1969b415bb95f2ac52e2c5e2a743ebd8f90e5`。
- 导出 `onnxSha256=257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`，opset 17，输入 `mixture[1,'mixture_len']` / `reference[1,'reference_len']`，输出 `target`（长度等于 mixture）。
- 实测：60 s → 41.5 s、4034 MiB 峰值 RSS、960000 输出样本；20 s → 13.5 s、1368 MiB、320000 样本；`supportedSeconds=60`、`degraded=false`。
- 导出图 vs 上游 PyTorch 前向（3 s 混合 + 4 s 参考）：`max_abs_diff=1.58e-8`、`mean_abs_diff=1.97e-9`。
该轴仍暗,理由:本任务只新增 Python 导出工具链与证据，本轮未运行 ArchGuard 图轴测量；图轴读数留给后续架构评估。

## Touches

- `tools/export/export_wesep_onnx.py` (new)
- `tools/export/check_max_input.py` (new)
- `tools/export/requirements.txt` (new)
- `tools/export/metadata.schema.json` (new)
- `tools/export/tests/test_export.py` (new)
- `evidence/model/export-run.json` (new)
- `tasks/wesep-a1-export-wrapper.md`
