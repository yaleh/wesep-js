---
id: gap-six-fail-closed-error-classes
title: Implement six fail-closed structured error classes with negative tests so
  npm test is green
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

背景：`GOAL-002`（wesep-js 运行时可用）的 `AC-003` 要求 `npm test` 全绿且六类结构化错误均有覆盖：非法输入/模型/推理失败一律结构化抛出，不静默截断、不回退原音频。当前仓库只有 `docs/PLAN.md` 与 goals/，没有 `package.json`、`src/`、`test/`，`npm test` 直接失败（AC-003 的 evidence 为 exit 1），因此该 AC 没有任何 todo/ready/needs-human 任务承载；本任务补齐这个结构性空白。立案时 store 为空，无同 Touches 的开任务（granularity: none found）。

范围（单叶、可独立验收）：建立最小可运行、可验证的错误/校验骨架；不做 ONNX 导出、真实推理数值对等或模型下载（那属于 parity 目标）。具体：

- `src/errors.ts`：`WeSepError extends Error` 基类；六个互斥子类 `ModelIntegrityError` / `UnsupportedModelError` / `InvalidAudioError` / `ReferenceLengthError` / `InputTooLongError` / `InferenceError`，各自固定稳定且两两不同的 `code`（`MODEL_INTEGRITY` / `UNSUPPORTED_MODEL` / `INVALID_AUDIO` / `REFERENCE_LENGTH` / `INPUT_TOO_LONG` / `INFERENCE`），消息带可复核的 cause 上下文。
- `src/model.ts`：解析模型包 `metadata.json` 与 `sha256sums`（测试可指向临时 fixture 目录）：包缺失/哈希不符/metadata 非法抛 `ModelIntegrityError`；`family` 不在 WeSep 支持范围抛 `UnsupportedModelError`。不联网、不隐式下载。
- `src/audio.ts`：`validateAudio` 校验 16 kHz、单声道、非空、全部为有限值（拒绝 NaN/Infinity），失败抛 `InvalidAudioError`。
- `src/extractor.ts`：`WeSepExtractor.load({ modelDir, runtime })` 走模型校验；`extract({ mixture, reference })` 先校验音频，再检查 `reference` 是否落在 `[referenceMinSeconds, referenceMaxSeconds]`（`ReferenceLengthError`）、`mixture` 是否超过 `maxInputSeconds`（`InputTooLongError`），最后调用 runtime；runtime 抛错或返回长度不符/含非有限值的输出统一映射为 `InferenceError`。任何失败都直接 reject：不切片截断、不吞错、不返回原 mixture、不返回“已过滤但未处理”的回退值。
- `src/runtime/types.ts`：`Runtime` 推理接口（`run(input)`）；生产绑定另行实现，测试注入确定性 fake runtime 制造失败与非法输出。
- `src/index.ts`：公共导出（六类错误、`WeSepExtractor`、`validateAudio`、`loadModelPackage`）。
- `package.json` + `tsconfig.json`：`npm test` 用 Node 内置 test runner（经 `tsx` 运行 TS），devDependencies 固定 `tsx`、`typescript`、`@types/node`。
- `test/errors.test.ts`、`test/validation.test.ts`：六类错误各有真实执行的负向用例（断言 `instanceof` 与 `code`），并断言超长输入不触发 runtime（截断=0 次调用）、推理失败不返回回退音频。

非目标：不实现真实 onnxruntime-node 推理、不做 parity、不发布 npm、不写用户目录。测试只用临时目录 fixture 与 fake runtime，不联网。

## AC

- [ ] `npm test` 退出码 0（在任务分支 worktree 先 `npm install`，`npm test` 全绿）。
- [ ] 六类错误均从 `src/index.ts` 导出且 `code` 两两不同：`npx tsx -e "import * as m from './src/index.ts'; const want=['ModelIntegrityError','UnsupportedModelError','InvalidAudioError','ReferenceLengthError','InputTooLongError','InferenceError']; const codes=new Set(); for (const n of want){const C=m[n]; if(typeof C!=='function') throw new Error('missing export '+n); const c=new C('x'); if(!c.code) throw new Error('missing code '+n); codes.add(c.code);} if(codes.size!==6) throw new Error('codes not distinct'); console.log('ok')"` 退出码 0。
- [ ] 六类错误各有实际执行的负向用例：对每个类名 N 执行 `node --import tsx --test --test-name-pattern "$N" test/errors.test.ts`，输出含 `# pass` 且计数 ≥1、`# fail 0`；用例断言 `err instanceof N` 且 `err.code` 等于约定值（单跑不得因零匹配而假绿）。
- [ ] 静默截断臂：`test/validation.test.ts` 断言超过 `maxInputSeconds` 的 mixture 以 `InputTooLongError` reject，且注入的 fake runtime 调用次数为 0；`node --import tsx --test --test-name-pattern 'InputTooLongError does not truncate' test/validation.test.ts` 输出 `# pass 1`、`# fail 0`。
- [ ] 不回退原音频臂：`test/validation.test.ts` 断言 runtime 抛错/返回非有限或长度不符输出时 `extract()` reject 为 `InferenceError`，且不会 resolve 出输入 mixture；`node --import tsx --test --test-name-pattern 'InferenceError does not fall back' test/validation.test.ts` 输出 `# pass 1`、`# fail 0`。
- [ ] `npx tsc --noEmit` 退出码 0。

## DoD

- [ ] 任务分支 worktree 中真实执行 `npm install && npm test`，贴出测试数（pass/fail）与 exit 0；不是只靠 `task check` 或计划声明。
- [ ] `git ls-files` 含 `package.json`、`tsconfig.json`、`src/errors.ts`、`src/model.ts`、`src/audio.ts`、`src/extractor.ts`、`src/runtime/types.ts`、`src/index.ts`、`test/errors.test.ts`、`test/validation.test.ts`，且全部已提交（fresh worktree 可复跑）。
- [ ] `test/errors.test.ts` 六类覆盖可数：每类至少 1 条断言 `instanceof` + `code` 的用例；用 `--test-name-pattern` 单跑证明匹配数 ≥1（非空跑）。
- [ ] 成功路径由机制确认：一个用例用 fake runtime 返回合法输出并断言 `extract()` resolve 目标波形；全程无网络、无模型下载，fixture 只写临时目录。
- [ ] `src/index.ts` 的公共导出与 `docs/PLAN.md` §4.2/§5 的错误分类逐字一致（六个类名不改名、不新增第七类）。

## Touches

- package.json (new)
- tsconfig.json (new)
- src/errors.ts (new)
- src/index.ts (new)
- src/model.ts (new)
- src/audio.ts (new)
- src/extractor.ts (new)
- src/runtime/types.ts (new)
- test/errors.test.ts (new)
- test/validation.test.ts (new)
- tasks/gap-six-fail-closed-error-classes.md