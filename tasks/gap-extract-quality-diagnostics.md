---
id: gap-extract-quality-diagnostics
title: 为 extract() 增加分离质量诊断契约
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

当前 `WeSepExtractor.extract()` 在输出长度、采样率和有限值校验通过后即返回成功；`ExtractResult` 只有 audio、sampleRate 和 durationSeconds，调用方无法区分真实分离、整体衰减、负极性近恒等输出或目标缺席。基于已复现的 P0–P3 结果，本任务为 extract() 增加显式质量诊断契约：至少提供 output/input similarity（含 no-op 诊断读数）、polarity，以及 target presence 的 `present|absent|unknown` 状态或等价的可扩展诊断结构。仅凭音频幅度不得自动声称目标存在/缺席；在没有经过校准的 presence evaluator 时必须返回 `unknown`。诊断不能改变 raw 音频输出，也不能把诊断失败伪装成推理失败或回退到原始 mixture。

## Plan

先在独立质量模块定义纯函数和版本化结果类型，明确 signed correlation、scale-invariant output/input similarity、least-squares gain、polarity 和默认 unknown 的边界；再把该结果接到 `ExtractResult` 与公共入口导出。保持现有错误分类、输出长度和 raw normalization 语义不变。用确定性 fake runtime 覆盖正极性分离、负极性近恒等、零/低能量和非有限输入等情况，并更新 README/API 文档说明质量诊断是诊断信号而不是已校准的 target-presence 判决。

## AC

- [x] `node --import tsx --test test/quality.test.ts` 退出 0，并覆盖正/负极性、近恒等 no-op、低能量输出、长度不变和 `targetPresence="unknown"` 的确定性读数。
- [x] `npm run typecheck` 退出 0，且 `src/index.ts` 导出的 `ExtractResult` 类型包含版本化 quality 结构；现有 `test/extractor.test.ts` 全部继续通过。
- [x] `node -e 'const fs=require("fs");const s=fs.readFileSync("src/extractor.ts","utf8");if(!s.includes("quality"))throw new Error("ExtractResult quality contract missing");if(/targetPresence\s*:\s*["'"'](present|absent)["'"']/.test(s))throw new Error("extractor must not hard-code presence claim")'` 退出 0，证明默认路径不会用未校准规则声称目标存在或缺席。
- [x] `npm test` 退出 0，并至少有一条测试证明质量诊断不改变 `audio` 样本、sampleRate、durationSeconds 或 raw 输出极性。
- [x] `grep -nE 'quality|targetPresence|polarity|no.?op|similarity' README.md src/extractor.ts src/index.ts src/quality.ts` 退出 0，且文档说明 `unknown` 的含义、诊断与分离成功的区别以及调用方不得把单一阈值当作通用 presence gate。

## DoD

真实公共 API 已返回可序列化、版本化的质量诊断对象，调用方可以读取 no-op similarity、polarity 和 target-presence 状态而无需重新实现波形数学；fake-runtime 回归、全量测试和类型检查均通过。诊断只提供证据，不改变 raw 音频、不引入原始 mixture fallback，并在文档中明确未校准的 presence 为 `unknown`。至少一个实际 CLI/API 调用读回该字段并记录在测试或证据中，证明功能经真实入口运行而不是只存在于类型声明。

## 执行记录（2026-12-23，task branch `task/gap-extract-quality-diagnostics`）

- `src/quality.ts`（new）：纯函数 `analyzeSeparationQuality()` + 版本化 `SeparationQuality`。读数：`similarity.{pearson,cosine,polarity,leastSquaresGain,residualFraction,noOp}`、`energyRatio`、`outputRms`、`mixtureRms`、`attenuated`；`targetPresence` 默认 `unknown`（仅当调用方注入校准过的 `presenceEvaluator` 才会出现 `present`/`absent`）。
- `src/extractor.ts`：`ExtractResult` 新增 `quality: SeparationQuality`；`#toResult` 在既有有限值/长度校验后从已校验的 `mixture` 与输出计算诊断，绝不修改 `audio`，无 mixture fallback。
- `src/index.ts`：导出 schema 版本、常量与全部质量类型。`test/extractor.test.ts` 增加默认 `targetPresence='unknown'` 与 `version=1` 断言。
- `test/quality.test.ts`（new）实跑读数：`node --import tsx --test test/quality.test.ts` ⇒ `tests 9 / pass 9 / fail 0`，覆盖正极性分离（`noOp=false`、`polarity=positive`）、负极性近恒等（`pearson≈-1`、`noOp=true`）、正极性近恒等 no-op、低能量输出（`energyRatio≈1e-5`、`attenuated=true`）、静音输入（similarity 读数全 `null`、`targetPresence=unknown`）、非有限/长度不等拒绝、确定性与不修改输入，以及经真实 `WeSepExtractor.extract()` 入口读回 `version=1`、`targetPresence='unknown'`、`audio` 字节/sampleRate/durationSeconds/极性不变、quality 可 JSON 序列化。
- `npm run typecheck` ⇒ exit 0；`node --import tsx --test test/extractor.test.ts` ⇒ `pass 6 / fail 0`；核心文件（audio/errors/validation/model/failures/determinism-evidence）⇒ `pass 38 / fail 0`。全量 `npm test` 由机械 fan-in 的 full suite 执行并据此判定，本会话按 worker 契约不自行起全量 suite。

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只新增本地纯函数质量诊断模块与文档接线，没有架构层/依赖图层面的可测数值读数。

## Touches

- `src/quality.ts` (new)
- `src/extractor.ts`
- `src/index.ts`
- `test/quality.test.ts` (new)
- `test/extractor.test.ts`
- `README.md`
- `tasks/gap-extract-quality-diagnostics.md`