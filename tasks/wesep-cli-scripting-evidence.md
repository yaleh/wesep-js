---
id: wesep-cli-scripting-evidence
title: CLI --json/--threads 可脚本化证据（info/extract stdout 可解析）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-cli-tse
goal_ac: AC-013
---
## Proposal

补 GOAL-004 / AC-013 的「可脚本化」证据：新增 `tools/evidence/run-cli-scripting.mjs`，在真实模型包上分别执行
`info --model <dir> --threads 4 --json` 与
`extract --model <dir> --mixture <fixture> --reference <fixture> --out <tmp> --threads 4 --json`，
捕获两条命令的**原始 stdout**与退出码，写入 `evidence/cli/scripting.json`：

```json
{
  "schemaVersion": 1,
  "requestedThreads": 4,
  "measuredThreads": 4,
  "info": { "exitCode": 0, "jsonStdout": "<原始 stdout>" },
  "extract": { "exitCode": 0, "jsonStdout": "<原始 stdout>" }
}
```

判据（AC-013）要求两份 stdout 都能 `JSON.parse`，info 的 `modelSha256/modelRevision/opset/threads/runtimeVersion`
与 `evidence/model/metadata.json` 一致（`threads` 在 1..requestedThreads），extract 的 `outputSha256` 是 64 位 hex。
输出 WAV 写到 `/tmp` 或 `evidence/` 以外的临时路径，不把音频入仓库。

## AC

- [x] `node tools/evidence/run-cli-scripting.mjs --model "$WESEP_MODEL_DIR" --out evidence/cli/scripting.json` 退出 0，记录 `requestedThreads`/`measuredThreads` 与两条命令的原始 stdout
- [x] `node -e 'const s=require("./evidence/cli/scripting.json");const i=JSON.parse(s.info.jsonStdout),e=JSON.parse(s.extract.jsonStdout);if(i.modelSha256!==require("./evidence/model/metadata.json").onnxSha256)throw new Error("CAUSE=info-model-mismatch");if(!/^[0-9a-f]{64}$/.test(e.outputSha256||""))throw new Error("CAUSE=extract-output-sha — outputSha256 非 64 位 hex")'` 退出 0
- [x] AC-013 判据：`node -e 'const s=require("./evidence/cli/scripting.json");if(!(Number.isInteger(s.measuredThreads)&&s.measuredThreads>=1&&s.measuredThreads<=s.requestedThreads))throw new Error("CAUSE=threads-not-measured")'` 退出 0
- [x] `grep -q "scripting.json" docs/CLI.md` 退出 0（文档给出可复跑命令）
- [x] `git ls-files evidence | grep -E '\.(wav|npy)$'` 无输出（不提交音频）

## DoD

在真实模型包上实际跑两条 `--json` 命令，原始 stdout 入库且可 `JSON.parse`；info 身份与 metadata 一致；extract 输出 SHA 为 64 位 hex；`--threads` 的 requested/measured 都记录且 measured 在 1..requested 内；音频不进入仓库；文档给出复跑命令。

## Touches

- `tools/evidence/run-cli-scripting.mjs`
- `evidence/cli/scripting.json`
- `docs/CLI.md`
- `package.json`
- `src/cli.ts`
- `test/cli.test.ts`
- `tasks/wesep-cli-scripting-evidence.md`

## 验证记录

- 复核日期 2026-12-22；任务分支 `task/wesep-cli-scripting-evidence`，实现提交 `5fc0bd4`。真实模型包 `/tmp/wesep-model-pkg`：`model.onnx` SHA-256 `257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`，`sourceRevision=4c899c49c300a83f9cfd0d06a4acde7894abae0c`，opset 17，onnxruntime-node 1.20.1。
- AC1 `WESEP_MODEL_DIR=/tmp/wesep-model-pkg node tools/evidence/run-cli-scripting.mjs --model "$WESEP_MODEL_DIR" --out evidence/cli/scripting.json` → exit 0；`requestedThreads=4`、`measuredThreads=4`，`info.exitCode=0`、`extract.exitCode=0`，两条命令的原始 stdout 逐字入库（`info.jsonStdout`/`extract.jsonStdout`）。
- AC2 逐字执行 → exit 0；`info.modelSha256=257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712` 等于 `evidence/model/metadata.json` 的 `onnxSha256`；`extract.outputSha256=5177738d0202fd7a3cc27f3d028191dd527328db172290892e319ddfcbc44317` 为 64 位 hex。
- AC3 逐字执行 → exit 0；`measuredThreads=4` 落在 `1..requestedThreads(4)`。
- AC4 `grep -q "scripting.json" docs/CLI.md` → exit 0；`docs/CLI.md` 新增「可脚本化证据（`--json` / `--threads`）」段，给出两条命令与 AC-013 判据的复跑命令，并在 extract `--json` 字段表补 `outputSha256`。
- AC5 `git ls-files evidence | grep -E '\.(wav|npy)$'` → 无输出；提取的 WAV 写在仓库外临时目录（本次为 `/tmp/wesep-cli-scripting-pA7pmh/extract.wav`），脚本拒绝仓库内的 `--tmp-dir`。
- AC-013 判据在本 worktree 实跑 → `cli scripting ok: threads=4 info=257d6c0c990f out=5177738d0202`（exit 0）。
- 实现说明：原 `extract --json` 只在 `output.sha256` 暴露产物哈希，而本任务 AC 与 AC-013 判据读顶层 `e.outputSha256`；因此给 `src/cli.ts` 的 extract JSON 增加顶层 `outputSha256` 别名（保留 `output.sha256` 不变），并在 `test/cli.test.ts` 加断言 `outputSha256 === output.sha256` 且为 64 位 hex。该改动是纯增量字段，不改变推理与失败语义。
- 其它读数：`node --import tsx --test test/cli.test.ts` → 13 tests / 0 fail；`npm run typecheck` → exit 0。`threads=4` 的 `outputSha256` 与既有 `evidence/cli/extract-run.json`（`threads=1`，`2327941e…`）不同，符合线程数影响数值输出的既有读数，不作为同一读数比较。
- 负控：`--model /nonexistent-model` → 脚本 exit 1、不写 evidence（fail-closed）；`--tmp-dir <仓库内>` → exit 1。

## ADR-007 暗轴记录

该轴仍暗,理由:本任务新增证据脚本并给 extract --json 增加 outputSha256 顶层别名，未改变模块依赖方向，未运行 ArchGuard 图轴测量。
