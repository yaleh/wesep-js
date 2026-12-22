---
id: gap-cli-six-error-codes-fail-closed
title: CLI 六类错误 code 逐类覆盖：非零退出、失败不写 --out，test/cli.test.ts 覆盖六类 code
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-cli-tse
goal_ac: AC-008
---
## Proposal

背景：GOAL-004 的 AC-008 要求 CLI 把六类错误映射为稳定 `code`、非零退出、失败不写输出文件，且 `test/cli.test.ts` 覆盖全部六个 `code`。2026-12-22 立案时现场重跑 AC-008 判据（主检出 `/data/home/yale/work/wesep-js`，HEAD=`f1c639c`）→ exit 1，`CAUSE=cli-error-code-missing — stderr/JSON 未见 MODEL_INTEGRITY`；`src/cli.ts` 与 `test/cli.test.ts` 均不存在，store 中无任何任务以顶层 `goal_ac: AC-008` 承载该判据。

<!-- dedup-ref --> 相关但独立的既有任务：`wesep-cli-tse`（`goal_ac: AC-007`，ready）创建 `src/cli.ts`、`test/cli.test.ts` 与 `test/fixtures/audio/mixture-1s.wav`、`reference-3s.wav`，其中含「缺失模型 → MODEL_INTEGRITY、非零退出、不写 --out」这一臂。本任务单独立案：`goal_ac` 单值，AC-007 与 AC-008 必须由不同任务承载；本任务在该 CLI 上补全并逐类验收六类 `code` 的 fail-closed 契约。granularity 决定 = separate（peer 已 ready 且即将派发，合并会改写其已定稿正文；两条 AC 的判据与验收面不同）。

实现范围：

- 在 `test/cli.test.ts` 中为六类 `code` 各写至少一条真实执行 CLI 的失败用例：`MODEL_INTEGRITY`（模型目录不存在 / 哈希不符）、`UNSUPPORTED_MODEL`（`family` 不在支持集，或 metadata 声明非 16 kHz mono）、`INVALID_AUDIO`（采样率 / 声道 / 非有限值非法）、`REFERENCE_LENGTH`（reference 短于 3 s 或长于 10 s）、`INPUT_TOO_LONG`（mixture 超过 `maxInputSeconds=60`）、`INFERENCE`（完整性校验通过但 runtime 必失败的 `model.onnx`）。每条用例实际 spawn CLI 进程或调用 CLI 的同一入口路径，断言三层：退出码非 0、stderr 文本（`--json` 时为 JSON 的 `error.code`）含该 `code`、执行前后 `--out` 目标均不存在。
- 若 `src/cli.ts` 的映射缺失或某类 `code` 走形，则补映射：直接复用 `src/errors.ts` 六个子类的 `code`（不新增第七类、不改库主入口语义），失败一律非零退出，且写盘发生在全部校验成功之后；失败路径不创建、不截断、不残留 `--out` 文件（临时文件也不得遗留）。
- 测试夹具全部在 `mkdtemp` 临时目录内由确定性脚本生成（含 16 kHz mono 合法 WAV、超长 mixture、过短 reference、非法采样率/声道、伪造 metadata/sha256sums 与完整性通过但 runtime 必失败的 onnx 字节），不联网、不下载模型、不读用户真实音频；不新增入库夹具文件。
- 非目标：不改 AC-007 的成功路径契约（`info`/`extract` 正常产 WAV）；不做真实推理数值对等或 parity；不发布 npm；不做 Web demo。

## AC

- [ ] `npm test -- --test-name-pattern 'cli'` 退出 0。
- [ ] `node -e 'const cp=require("node:child_process");for(const c of ["MODEL_INTEGRITY","UNSUPPORTED_MODEL","INVALID_AUDIO","REFERENCE_LENGTH","INPUT_TOO_LONG","INFERENCE"]){const r=cp.spawnSync("node",["--import","tsx","--test","--test-reporter=tap","--test-name-pattern",c,"test/cli.test.ts"],{encoding:"utf8",timeout:180000});const o=String(r.stdout||"")+String(r.stderr||"");if(r.status!==0)throw new Error(c+" exit="+r.status);if(!/# pass [1-9]/.test(o))throw new Error(c+" zero-match");if(!/# fail 0/.test(o))throw new Error(c+" fail>0");}console.log("six codes each >=1 pass")'` 退出 0。
- [ ] `node --import tsx src/cli.ts extract --model /nonexistent-wesep-model --mixture test/fixtures/audio/mixture-1s.wav --reference test/fixtures/audio/reference-3s.wav --out /tmp/wesep-cli-fail-check.wav` 退出码非 0，stdout+stderr 含 `MODEL_INTEGRITY`，且 `/tmp/wesep-cli-fail-check.wav` 不存在。
- [ ] `node -e 'const fs=require("node:fs");const t=fs.readFileSync("test/cli.test.ts","utf8");for(const c of ["MODEL_INTEGRITY","UNSUPPORTED_MODEL","INVALID_AUDIO","REFERENCE_LENGTH","INPUT_TOO_LONG","INFERENCE"]){if(!t.includes(c))throw new Error("CAUSE=missing-"+c)}console.log("six codes covered")'` 退出 0。
- [ ] `npx tsc --noEmit` 退出 0。

## DoD

- [ ] 在任务分支 worktree 真实执行 `npm install && npm test`，贴出 `tests / pass / fail` 与 exit 0；另在一个干净的 fresh worktree 复跑同一命令仍为 exit 0（证明可复跑）。
- [ ] 在任务分支上按 AC-008 判据原文实跑（从 `goals/AC-008.md` 的 `criterion` 取值，不自行改写），exit 0 且 stdout 含 `cli fail-closed ok`；贴出判据来源、命令与输出。
- [ ] 六类用例逐一实跑并以单条 `--test-name-pattern` 证明匹配非空：每类输出 `# pass` ≥1、`# fail 0`；贴出六组读数与用例名（用例名必须含对应 `code`）。
- [ ] 六次失败直跑后逐一检查各自的 `--out` 路径不存在（`test ! -e`）；另做一次「`--out` 预置内容后失败」实测，记录失败前后文件哈希一致（失败不覆盖、不截断）。
- [ ] `git diff --name-only develop...HEAD` 只含声明的 Touches 文件；`git status --short` 无测试期残留；全程无网络、无模型下载，测试夹具均为临时目录内确定性生成。

## Touches

- `src/cli.ts` (modified)
- `test/cli.test.ts` (modified)
- `tasks/gap-cli-six-error-codes-fail-closed.md`
