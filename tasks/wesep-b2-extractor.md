---
id: wesep-b2-extractor
title: B2 WeSepExtractor load/extract/info 与 Node 绑定（懒加载 + 实测身份）
status: todo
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

实现 `WeSepExtractor.load/extract/info`（`src/extractor.ts`）与 Node 绑定（`src/runtime/node.ts`、`src/runtime/types.ts`）。`InferenceSession` 按 model revision 懒加载并缓存，同一 revision 连续调用不得重复创建；默认 `executionProviders: ['cpu']`，线程数可配置且 `info()` 返回实测值；输入/输出张量名与 shape 从模型包 metadata/图读取，不硬编码。`extract()` 只接受 16 kHz mono Float32 的 mixture + reference，长度与非法值校验委托 `src/audio.ts`，错误抛 §5 的分类；不吞错、不回退原音频。

## AC

- [ ] `npm test -- --test-name-pattern 'extractor'` 退出 0
- [ ] 单测用 stub runtime 计数：同一 revision 连续两次 `extract()` 只创建 1 个 session，不同 revision 创建 2 个
- [ ] `node tools/evidence/run-info.mjs --model "$WESEP_MODEL_DIR" --threads 4 --out evidence/runtime/info.json` 退出 0，且 `info.json` 含 `modelSha256`/`modelRevision`/`opset`/`threads`/`requestedThreads`/`runtimeVersion`/`exitCode: 0`
- [ ] `grep -q "executionProviders" src/runtime/node.ts && grep -q "'cpu'" src/runtime/node.ts` 退出 0
- [ ] `node -e 'const e=require("./src/index.ts");if(typeof e.WeSepExtractor!=="function"&&typeof e.WeSepExtractor!=="object")throw new Error("CAUSE=public-export-missing — 主入口未导出 WeSepExtractor")'` 退出 0（构建后）

## DoD

在真实模型包上 `load()` + `extract()` 实际产出一段目标波形；同一 session 被复用（stub 计数可证）；`info()` 值来自实测并与 metadata 一致；`evidence/runtime/info.json` 入库可复跑。

## Touches

- `src/extractor.ts`
- `src/runtime/node.ts`
- `src/runtime/types.ts`
- `src/index.ts`
- `tools/evidence/run-info.mjs`
- `evidence/runtime/info.json`
- `test/extractor.test.ts`
- `test/fixtures/stub-runtime.ts`
- `tasks/wesep-b2-extractor.md`
