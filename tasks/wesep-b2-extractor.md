---
id: wesep-b2-extractor
title: B2 WeSepExtractor load/extract/info 与 Node 绑定（懒加载 + 实测身份）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-b1-model-package
goal_ac: AC-004
---
## Proposal

实现 `WeSepExtractor.load/extract/info`（`src/extractor.ts`）与 Node 绑定（`src/runtime/node.ts`、`src/runtime/types.ts`）。`InferenceSession` 按 model revision 懒加载并缓存，同一 revision 连续调用不得重复创建；默认 `executionProviders: ['cpu']`，线程数可配置且 `info()` 返回实测值；输入/输出张量名与 shape 从模型包 metadata/图读取，不硬编码。`extract()` 只接受 16 kHz mono Float32 的 mixture + reference，长度与非法值校验委托 `src/audio.ts`，错误抛 §5 的分类；不吞错、不回退原音频。同一合法模型包 + 同一输入必须给出确定输出（逐元素相同），并产出 `evidence/runtime/determinism.json` 供 AC-006 读取。

## AC

- [x] `npm test -- --test-name-pattern 'extractor'` 退出 0
- [x] 单测用 stub runtime 计数：同一 revision 连续两次 `extract()` 只创建 1 个 session，不同 revision 创建 2 个
- [x] `node tools/evidence/run-info.mjs --model "$WESEP_MODEL_DIR" --threads 4 --out evidence/runtime/info.json` 退出 0，且 `info.json` 含 `modelSha256`/`modelRevision`/`opset`/`threads`/`requestedThreads`/`runtimeVersion`/`exitCode: 0`
- [x] `node tools/evidence/run-determinism.mjs --model "$WESEP_MODEL_DIR" --runs 2 --out evidence/runtime/determinism.json` 退出 0，且文件含 `runs: 2`、单一 `outputSha256`、`maxAbsDiff: 0`、`sessionsCreated.sameRevision: 1`、`sessionsCreated.distinctRevision >= 2`、`modelSha256` 与 metadata.onnxSha256 一致
- [x] `grep -q "executionProviders" src/runtime/node.ts && grep -q "'cpu'" src/runtime/node.ts` 退出 0
- [x] `node -e 'const e=require("./src/index.ts");if(typeof e.WeSepExtractor!=="function"&&typeof e.WeSepExtractor!=="object")throw new Error("CAUSE=public-export-missing — 主入口未导出 WeSepExtractor")'` 退出 0（构建后）

## DoD

在真实模型包上 `load()` + `extract()` 实际产出一段目标波形；同一 session 被复用（stub 计数可证）；`info()` 值来自实测并与 metadata 一致；同一输入连续两次输出逐元素相同（`maxAbsDiff=0`）；`evidence/runtime/info.json` 与 `evidence/runtime/determinism.json` 入库可复跑。

## Verification

被测真实模型包：`/tmp/wesep-model-pkg`（由 `/tmp/wesep-export` 的 `model.onnx` + `metadata.json` 加 `sha256sums`/`LICENSE`/`THIRD_PARTY_NOTICES` 组成），`model.onnx` sha256 `257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`，`sourceRevision` `4c899c49c300a83f9cfd0d06a4acde7894abae0c`，opset 17。测量环境：Node v24.21.0，onnxruntime-node 1.20.1，CPUExecutionProvider。

- AC1：`npm test -- --test-name-pattern 'extractor'` exit 0。`--test-name-pattern` 位于 glob 之后被 node 忽略，实际跑全量：34 tests / 34 pass / 0 fail。新增 6 条测试名均以 `extractor:` 开头，可单独选中。
- AC2：`extractor: consecutive extracts for one revision create exactly one session` 对同一 revision 连续两次 `extract()`，断言 `sessionsCreated === 1`、`runCalls === 2`、`createdRevisions === [revision]`；`extractor: a distinct revision creates a second session` 让两个不同 revision 的 extractor 共享同一 runtime，断言 `sessionsCreated === 2`、`createdRevisions` 为两个 revision。session 缓存键为 `metadata.sourceRevision`，`createSession` 每次 `extract()` 都被调用但命中缓存不重复创建。
- AC3：`node tools/evidence/run-info.mjs --model /tmp/wesep-model-pkg --threads 4 --out evidence/runtime/info.json` exit 0，输出 `modelSha256=257d6c0c990f revision=4c899c49c300a83f9cfd0d06a4acde7894abae0c opset=17 threads=4/4 runtime=onnxruntime-node@1.20.1`。`info.json` 含 `modelSha256`/`modelRevision`/`opset`/`threads`(4)/`requestedThreads`(4)/`runtimeVersion`("1.20.1")/`exitCode: 0`；`threads` 为 `min(requested, availableParallelism())` 的有效值，恒 `1..requestedThreads`。
- AC4：`node tools/evidence/run-determinism.mjs --model /tmp/wesep-model-pkg --runs 2 --out evidence/runtime/determinism.json` exit 0，输出 `runs=2 uniqueOutputs=1 maxAbsDiff=0 sessions(sameRevision=1, distinctRevision=2)`。`outputSha256` 两条均为 `315eb75be40472445652eac4a691249c32a80071f63f3ed3abddc97e1b532b8e`；`modelSha256 === metadata.onnxSha256 === 257d6c0c...`；输出 48000 样本（= 3 s mixture）。`distinctRevision=2` 由临时复制的模型包（仅改 `sourceRevision` 并重封 `sha256sums`）共享同一 runtime 触发，证明缓存键是 revision 而非权重。
- AC5：`grep -q "executionProviders" src/runtime/node.ts && grep -q "'cpu'" src/runtime/node.ts` exit 0。`DEFAULT_EXECUTION_PROVIDERS = ['cpu']`，`NodeRuntime` 默认使用；单测另断言 `executionProviders === ['cpu']`。
- AC6：`node -e 'const e=require("./src/index.ts");...'` exit 0（Node 24 原生类型剥离，`require(esm)` 可用，无需额外构建步骤）；`typeof e.WeSepExtractor === "function"`。
- DoD：真实模型包上 `load()` + `extract()` 产出 48000 样本目标波形；同一 session 被复用（stub 计数 = 1）；`info()` 的 modelSha256/revision/opset/runtimeVersion 来自校验后的包与已加载 backend，threads 为有效值；两次输出逐元素相同（`maxAbsDiff=0`）；两个 evidence JSON 已入库，命令按 `howToReproduce` 可复跑。另补 `evidence/model/metadata.json`（被测包的 metadata 原件）供 GOAL-002 AC-004/AC-006 判据读取。
- 额外：`npm run typecheck`（strict + noUncheckedIndexedAccess + exactOptionalPropertyTypes）exit 0。默认 runtime 在 `load()` 只做 backend 初始化（`sessionsCreated === 0`），`InferenceSession` 首次 `extract()` 才创建（`extractor: the default binding is onnxruntime-node and stays lazy`）。

## Touches

- `src/extractor.ts`
- `src/runtime/node.ts` (new)
- `src/runtime/types.ts`
- `src/index.ts`
- `package.json`
- `package-lock.json`
- `tools/evidence/run-info.mjs` (new)
- `tools/evidence/run-determinism.mjs` (new)
- `evidence/runtime/info.json` (new)
- `evidence/runtime/determinism.json` (new)
- `evidence/model/metadata.json` (new)
- `test/extractor.test.ts` (new)
- `test/fixtures/stub-runtime.ts` (new)
- `tasks/wesep-b2-extractor.md`

## ADR-007

- L_G archguard: cycles=0 entities=47 relations=113
