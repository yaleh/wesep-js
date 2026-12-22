---
id: wesep-b1-model-package
title: B1 模型包解析与 SHA-256 完整性校验
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-a1-export-wrapper
goal_ac: AC-003
---
## Proposal

实现模型包解析与完整性校验（`src/model.ts`）：读取 `metadata.json` 与 `sha256sums`，加载前逐个文件校验 SHA-256，缺失/不符/不合法一律抛 `ModelIntegrityError`；`family` 不在 WeSep 支持范围（如非 `wesep-bsrnn-ecapa`）抛 `UnsupportedModelError`。库只接收绝对路径、不联网、不写入用户目录以外文件；哈希是模型包唯一身份，不信任目录名与 metadata 自述。测试用 fixture 覆盖缺文件、改一字节、错 family、坏 metadata 四种情形。

## AC

- [ ] `npm test -- --test-name-pattern 'model package'` 退出 0
- [ ] 单测断言：篡改 fixture 任一字节后 `load()` 抛 `ModelIntegrityError`，错误 `code` 可判别
- [ ] 单测断言：`family: "not-wesep"` 抛 `UnsupportedModelError`，且不创建 inference session
- [ ] `grep -q 'ModelIntegrityError' src/model.ts && grep -q 'UnsupportedModelError' src/model.ts` 退出 0
- [ ] `grep -q 'node:fs' src/model.ts && ! grep -qE 'fetch\\(|node:https|node:http' src/model.ts` 退出 0（无网络访问）

## DoD

用真实模型包目录（或按真实结构构造的 fixture）实际完成一次校验与加载；哈希不符时拒绝且不创建 session；测试在 CI 命令下可重跑；错误类型与 `code` 与 §5 分类一致。

## Touches

- `src/model.ts`
- `src/errors.ts`
- `test/model.test.ts` (new)
- `test/fixtures/model-pkg/metadata.json` (new)
- `test/fixtures/model-pkg/sha256sums` (new)
- `test/fixtures/model-pkg/README.md` (new)
- `tasks/wesep-b1-model-package.md`
