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

- [ ] `python3 tools/export/license_check.py --report docs/LICENSE-AUDIT.md` 退出 0，输出每个组件的许可证与原文路径
- [ ] `grep -cE 'WeSep|ECAPA|VoxCeleb1' THIRD_PARTY_NOTICES` 输出 `>= 3`，且每项带许可证名
- [ ] `python3 tools/export/license_check.py --verify` 退出 0：原文 SHA-256 与 `docs/LICENSE-AUDIT.md` 记录一致
- [ ] `python3 -m pytest tools/export/tests/test_license_check.py -q` 退出 0
- [ ] `git ls-files | grep -q 'THIRD_PARTY_NOTICES'` 退出 0

## DoD

三个组件的许可证原文已取得并留哈希；`THIRD_PARTY_NOTICES` 覆盖全部组件；有阻塞项时明确写出并让 B6 保持 todo/needs-human，而不是带疑发布。

## Touches

- `THIRD_PARTY_NOTICES` (new)
- `docs/LICENSE-AUDIT.md` (new)
- `tools/export/license_check.py` (new)
- `tools/export/tests/test_license_check.py` (new)
- `tasks/wesep-b5-license-audit.md`
