---
id: wesep-b4-failure-tests
title: B4 六类失败路径集成测试（fail-closed）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-b2-extractor
  - wesep-b3-audio-errors
goal_ac: AC-003
---
## Proposal

补齐失败路径集成测试：篡改模型包、采样率/声道错误、参考过短/过长、mixture 超长、非有限值、长度不匹配、推理失败。每个用例都从公共入口（`WeSepExtractor.load` / `extract`）发起，断言抛出的错误类型与 `code`，并断言没有返回音频/没有创建 session（fail-closed）。夹具放在 `test/fixtures/`，由测试自己构造，不依赖真实用户音频。

## AC

- [x] `npm test -- --test-name-pattern 'failure'` 退出 0
- [x] `grep -cE 'ModelIntegrityError|UnsupportedModelError|InvalidAudioError|ReferenceLengthError|InputTooLongError|InferenceError' test/failures.test.ts` 输出 `>= 6`
- [x] 每个用例断言 `extract()` 未返回结果（抛错或 rejected），且错误对象含 `code`
- [x] `node --test test/failures.test.ts`（或项目最终 runner 的等价命令）退出 0
- [x] `test/fixtures/corrupt-model/` 中至少有一个被改字节的模型 fixture 与生成脚本

## DoD

六类失败在真实 API 入口各至少一个用例；断言到错误 `code` 与「无输出」两层；测试可重复运行且不依赖网络/私有样本；失败时能定位到具体类。

## Touches

- `test/failures.test.ts` (new)
- `test/fixtures/corrupt-model/metadata.json` (new)
- `test/fixtures/corrupt-model/sha256sums` (new)
- `test/fixtures/corrupt-model/model.onnx` (new)
- `test/fixtures/corrupt-model/generate.mjs` (new)
- `test/helpers/assert-error.ts` (new)
- `tasks/wesep-b4-failure-tests.md`

## ADR-007

- L_G archguard: cycles=0 entities=47 relations=113
