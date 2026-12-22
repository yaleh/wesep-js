---
id: wesep-b5-license-audit
title: B5 WeSep/ECAPA/VoxCeleb1 许可逐项核实
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

逐项核实 WeSep 源码、ECAPA speaker encoder 上游、VoxCeleb1 checkpoint 的许可证原文（不默认继承、不以模型卡口述代替原文），把结论写入 `THIRD_PARTY_NOTICES` 与 `docs/LICENSE-AUDIT.md`（组件、版本、许可证、原文 URL、原文 SHA-256、复核日期）。任一组件许可无法确认时，记录阻塞原因并阻止 B6 发布；npm 包只含加载与校验代码，不含权重。

## AC

- [x] `python3 tools/export/license_check.py --report docs/LICENSE-AUDIT.md` 退出 0，输出每个组件的许可证与原文路径
- [x] `grep -cE 'WeSep|ECAPA|VoxCeleb1' THIRD_PARTY_NOTICES` 输出 `>= 3`，且每项带许可证名
- [x] `python3 tools/export/license_check.py --verify` 退出 0：原文 SHA-256 与 `docs/LICENSE-AUDIT.md` 记录一致
- [x] `python3 -m pytest tools/export/tests/test_license_check.py -q` 退出 0
- [x] `git ls-files | grep -q 'THIRD_PARTY_NOTICES'` 退出 0

## DoD

三个组件的许可证原文已取得并留哈希；`THIRD_PARTY_NOTICES` 覆盖全部组件；有阻塞项时明确写出并让 B6 保持 todo/needs-human，而不是带疑发布。

## Touches

- `THIRD_PARTY_NOTICES` (new)
- `docs/LICENSE-AUDIT.md` (new)
- `tools/export/license_check.py` (new)
- `tools/export/tests/test_license_check.py` (new)
- `third_party/licenses/wesep-LICENSE.txt` (new)
- `third_party/licenses/wespeaker-LICENSE.txt` (new)
- `third_party/licenses/voxceleb1-checkpoint-modelscope-README.md` (new)
- `third_party/licenses/voxceleb1-dataset-terms.txt` (new)
- `tasks/wesep-b5-license-audit.md`

## 验证记录

- 复核日期 2026-12-22；实现提交 `47dc931e17a9e6de1f145f911a0801ede81cc6c8`；task ABI 同步提交 `ba1fd31ae408eef8f047aecd97c293131d4d4cb5`；merge develop 提交 `4cc384f69e5f495af65c4674a2b3e2ef234df481`（worktree `task/wesep-b5-license-audit`）。
- AC1 `python3 tools/export/license_check.py --report docs/LICENSE-AUDIT.md` → exit 0；输出 3 个 component 的 license 与 original_text 路径（WeSep / ECAPA-TDNN / VoxCeleb1 checkpoint）。
- AC2 `grep -cE 'WeSep|ECAPA|VoxCeleb1' THIRD_PARTY_NOTICES` → 9（>= 3）；3 个小节各带 `许可证:` 行。
- AC3 `python3 tools/export/license_check.py --verify` → exit 0，`OK (3 components)`；原文 SHA-256 与 `docs/LICENSE-AUDIT.md` 一致。
- AC4 `python3 -m pytest tools/export/tests/test_license_check.py -q` → 13 passed。
- AC5 `git ls-files | grep -q 'THIRD_PARTY_NOTICES'` → exit 0。
- 发布门 `python3 tools/export/license_check.py --gate` → exit 1 BLOCKED：`voxceleb1-checkpoint` 权重许可原文缺失（数据集卡仅声明 Apache-2.0；上游 VoxCeleb1 为研究/署名条款且 VGG 音频已下架）。B6 保持 todo/needs-human，不带疑发布。
- 预合并闸（merge develop 后，worktree 内）：`registry-bare-filename-scan --scan --root <wt>` → 0 refs（universe 0）；`--check-delta` → exit 3 NOT-EVALUATED（repo 无 `plugin/scripts` universe）；`--check` 的 known-sample 自检红是 quay-repo 专属 carrier 缺失，非本任务 bare-pin。
- `anti-drift-touches-check --task wesep-b5-license-audit --worktree <wt> --merge-target develop` → `ANTI-DRIFT OK: 8 actual file(s), all within declared Touches`。
- 迭代验证 `worker-driver --verify-run` → `classification=not-evaluated, reason=no-scoped-command-declared, mustFix=[]`（未声明 scoped gate；fan-in 直接走全量 suite）。

该轴仍暗,理由:本任务只新增独立许可审计脚本、原文快照与文档，未改动 src/ 模块结构或依赖方向，无架构轴可读。