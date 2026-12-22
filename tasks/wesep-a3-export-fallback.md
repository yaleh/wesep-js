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

- [ ] `python3 tools/export/export_wesep_onnx.py --mode split --out /tmp/wesep-export-split` 退出 0；或 `evidence/parity/export-fallback.json` 记录 `decision: "block"` 与具体 op 列表
- [ ] 若拆分成功，每个图边界都有 parity 用例：`python3 tools/parity/parity.py --graph <stage> --samples "$WESEP_SAMPLES" --criteria evidence/parity/parity-criteria.json` 每级退出 0
- [ ] `python3 tools/export/export_backbone_check.py --fallback-report evidence/parity/export-fallback.json` 退出 0：记录每级尝试与结论
- [ ] `python3 -m pytest tools/export/tests/test_fallback.py -q` 退出 0

## DoD

实际尝试过至少一级降级；无论成功或阻塞，都有可复跑的脚本与记录；阻塞时明确列出不可导出 op 与「保留 Python sidecar」的结论，供 G1 与发布决策使用。

## Touches

- `tools/export/export_wesep_onnx.py`
- `tools/export/fallback.py` (new)
- `tools/export/export_backbone_check.py` (new)
- `tools/export/tests/test_fallback.py` (new)
- `evidence/parity/export-fallback.json` (new)
- `tasks/wesep-a3-export-fallback.md`
