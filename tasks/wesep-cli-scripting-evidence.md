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

- [ ] `node tools/evidence/run-cli-scripting.mjs --model "$WESEP_MODEL_DIR" --out evidence/cli/scripting.json` 退出 0，记录 `requestedThreads`/`measuredThreads` 与两条命令的原始 stdout（待外部：需真实模型目录）
- [ ] `node -e 'const s=require("./evidence/cli/scripting.json");const i=JSON.parse(s.info.jsonStdout),e=JSON.parse(s.extract.jsonStdout);if(i.modelSha256!==require("./evidence/model/metadata.json").onnxSha256)throw new Error("CAUSE=info-model-mismatch");if(!/^[0-9a-f]{64}$/.test(e.outputSha256||""))throw new Error("CAUSE=extract-output-sha — outputSha256 非 64 位 hex")'` 退出 0（待外部）
- [ ] AC-013 判据：`node -e 'const s=require("./evidence/cli/scripting.json");if(!(Number.isInteger(s.measuredThreads)&&s.measuredThreads>=1&&s.measuredThreads<=s.requestedThreads))throw new Error("CAUSE=threads-not-measured")'` 退出 0（待外部）
- [ ] `grep -q "scripting.json" docs/CLI.md` 退出 0（文档给出可复跑命令）
- [ ] `git ls-files evidence | grep -E '\\.(wav|npy)$'` 无输出（不提交音频）

## DoD

在真实模型包上实际跑两条 `--json` 命令，原始 stdout 入库且可 `JSON.parse`；info 身份与 metadata 一致；extract 输出 SHA 为 64 位 hex；`--threads` 的 requested/measured 都记录且 measured 在 1..requested 内；音频不进入仓库；文档给出复跑命令。

## Touches

- `tools/evidence/run-cli-scripting.mjs`
- `evidence/cli/scripting.json`
- `docs/CLI.md`
- `package.json`
- `tasks/wesep-cli-scripting-evidence.md`
