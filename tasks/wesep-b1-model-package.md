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

- [x] `npm test -- --test-name-pattern 'model package'` 退出 0
- [x] 单测断言：篡改 fixture 任一字节后 `load()` 抛 `ModelIntegrityError`，错误 `code` 可判别
- [x] 单测断言：`family: "not-wesep"` 抛 `UnsupportedModelError`，且不创建 inference session
- [x] `grep -q 'ModelIntegrityError' src/model.ts && grep -q 'UnsupportedModelError' src/model.ts` 退出 0
- [x] `grep -q 'node:fs' src/model.ts && ! grep -qE 'fetch\(|node:https|node:http' src/model.ts` 退出 0（无网络访问）

## DoD

用真实模型包目录（或按真实结构构造的 fixture）实际完成一次校验与加载；哈希不符时拒绝且不创建 session；测试在 CI 命令下可重跑；错误类型与 `code` 与 §5 分类一致。

## Verification

- AC1：`npm test -- --test-name-pattern 'model package'` exit 0；`node --import tsx --test test/*.test.ts` 28 tests / 28 pass / 0 fail（pattern 位于 glob 之后会被 node 忽略，实际跑全量，全绿）。新增 5 条测试名均以 `model package:` 开头，`--test-name-pattern 'model package'` 可单独选中。
- AC2：`model package: any tampered pinned byte rejects with ModelIntegrityError and no session` 对 `model.onnx` / `metadata.json` / `LICENSE` / `THIRD_PARTY_NOTICES` 各翻转 1 字节（metadata 只改 `opset` 数字，保持 JSON 可解析以证明失败发生在哈希比对而非语法），每次断言 `instanceof ModelIntegrityError`、`code === 'MODEL_INTEGRITY'`、`details.file` 等于被篡改文件、消息含 `hash mismatch`；`runtime.touched === false`、`runtime.calls === 0`。
- AC3：`model package: family not-wesep is refused with UnsupportedModelError and no session` 复制 fixture 后改写 `metadata.family = 'not-wesep'` 并重封 `sha256sums`，`WeSepExtractor.load` 拒绝：`instanceof UnsupportedModelError`、`code === 'UNSUPPORTED_MODEL'`、`details.family === 'not-wesep'`，runtime 未被绑定（`touched === false`）也未被调用（`calls === 0`）。本库没有 session 创建 API，唯一推理入口是 `Runtime.run`；拒绝发生在 runtime 绑定之前，故不存在可创建的 inference session。
- AC4：`grep -q 'ModelIntegrityError' src/model.ts && grep -q 'UnsupportedModelError' src/model.ts` exit 0。
- AC5：`grep -q 'node:fs' src/model.ts && ! grep -qE 'fetch\(|node:https|node:http' src/model.ts` exit 0（仅 `node:fs/promises`，无网络访问）。
- DoD：提交的 `test/fixtures/model-pkg` 为真实结构的合成模型包（`model.onnx` + `metadata.json` + `LICENSE` + `THIRD_PARTY_NOTICES` + `sha256sums`，各自 pinned）；`model package: committed fixture verifies against sha256sums and loads` 实际完成校验与加载，断言 `metadata.onnxSha256 === sha256(model.onnx) === pkg.sha256['model.onnx']`，并经 `WeSepExtractor.load` 的 `info()` 读回 family / sourceRevision / modelSha256 / opset / outputNormalization / threads。缺 `model.onnx` 与坏 metadata（非法 JSON、缺 `opset`）各自抛 `ModelIntegrityError`。fixture 字节为合成占位，`model.onnx` 从不交给 ONNX Runtime（README 记载）。
- `npm run typecheck`（strict + noUncheckedIndexedAccess + exactOptionalPropertyTypes）exit 0。

## Touches

- `src/model.ts`
- `src/errors.ts`
- `test/model.test.ts` (new)
- `test/fixtures/model-pkg/metadata.json` (new)
- `test/fixtures/model-pkg/sha256sums` (new)
- `test/fixtures/model-pkg/README.md` (new)
- `test/fixtures/model-pkg/model.onnx` (new)
- `test/fixtures/model-pkg/LICENSE` (new)
- `test/fixtures/model-pkg/THIRD_PARTY_NOTICES` (new)
- `tasks/wesep-b1-model-package.md`

## ADR-007

- L_G archguard: cycles=0 entities=38 relations=92
