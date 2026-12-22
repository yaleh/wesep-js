---
id: wesep-b3-audio-errors
title: B3 音频转换/校验与六类结构化错误
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-003
---
## Proposal

实现 `src/audio.ts` 的音频转换与校验（Float32 / PCM / WAV、16 kHz mono、空音频、非有限值、长度对齐）与 `src/errors.ts` 的六类结构化错误：`ModelIntegrityError`、`UnsupportedModelError`、`InvalidAudioError`、`ReferenceLengthError`、`InputTooLongError`、`InferenceError`。六类互斥、按 `code` 判别；长度契约从 metadata 读：`referenceMinSeconds: 3`、`referenceMaxSeconds: 10`、`maxInputSeconds`（默认 60，可配置）。超长 mixture 只抛 `InputTooLongError`，参考超界只抛 `ReferenceLengthError`，采样率/声道/空音频/非有限值只抛 `InvalidAudioError`；不静默截断、不自动重采样。

## AC

- [x] `npm test -- --test-name-pattern 'audio|errors'` 退出 0
- [x] 单测断言六类错误各自存在且 `code` 唯一、可判别（`new Set(codes).size === 6`）
- [x] 单测断言：44.1 kHz/立体声/含 NaN/空数组 ⇒ `InvalidAudioError`；参考 2 s 或 11 s ⇒ `ReferenceLengthError`；mixture 61 s ⇒ `InputTooLongError`
- [x] `grep -q 'ReferenceLengthError' src/errors.ts && grep -q 'InputTooLongError' src/errors.ts && grep -q 'InvalidAudioError' src/errors.ts` 退出 0
- [x] `grep -q 'referenceMaxSeconds' src/audio.ts && grep -q 'maxInputSeconds' src/audio.ts` 退出 0（契约值来自 metadata，不硬编码 60）

## DoD

六类错误都在真实调用路径（`extract` 前置校验）可达，不是只定义类型；每个错误都带可判别 `code` 与输入上下文；测试覆盖三类长度契约与非法音频；无静默截断/回退。

## Verification

- `npm run typecheck`（tsc --noEmit，strict + noUncheckedIndexedAccess）：exit 0。
- `npm test`：23 tests / 23 pass / 0 fail；`npm test -- --test-name-pattern 'audio|errors'` exit 0。
- AC2：`six structured error classes exist with unique discriminating codes` 断言 `new Set(codes).size === 6`，六个 code 为 MODEL_INTEGRITY / UNSUPPORTED_MODEL / INVALID_AUDIO / REFERENCE_LENGTH / INPUT_TOO_LONG / INFERENCE。
- AC3：`InvalidAudioError: 44.1 kHz, stereo, NaN and empty audio are rejected`；`ReferenceLengthError: out-of-window reference is rejected` 通过真实 `WeSepExtractor.extract` 覆盖 2 s 与 11 s；`InputTooLongError: over-long mixture is rejected` 覆盖 61 s 且 runtime 调用次数为 0。契约值来自 fixture `metadata.json`（3 / 10 / 60），`length contract is resolved from metadata` 另以 `maxInputSeconds: 90` 的 metadata 证明不是硬编码 60。
- WAV：`encodeWav` 输出 44 字节头 + PCM16，`decodeWav` 往返无差；截断 chunk、非 RIFF、44.1 kHz、立体声、空 data chunk、非整帧数据均抛 `InvalidAudioError`；长度对齐只用零填充，长于目标显式拒绝（`details.reason = 'would-truncate'`）。
- 无静默截断/回退：`alignToLength`、`assertMixtureLength` 对超限输入抛错；`WeSepExtractor.extract` 在 runtime 调用前完成校验（既有测试断言 `runtime.calls === 0`）。

## Touches

- src/audio.ts (new)
- src/errors.ts (new)
- test/audio.test.ts (new)
- test/errors.test.ts (new)
- tasks/wesep-b3-audio-errors.md

## ADR-007

- L_G archguard: cycles=0 entities=38 relations=81
