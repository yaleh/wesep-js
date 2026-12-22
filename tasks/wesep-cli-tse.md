---
id: wesep-cli-tse
title: CLI：node 端 info/extract，失败 fail-closed 且不写输出
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-b2-extractor
goal_ac: AC-007
---
## Proposal

实现 `src/cli.ts`：`info` 读模型身份并以人类可读或 `--json` 输出；`extract` 读 mixture/reference 两个 16 kHz mono WAV，调用 `WeSepExtractor.load/extract`，把目标音频编码为 WAV 写到 `--out`。参数：`--model`（绝对路径）、`--mixture`、`--reference`、`--out`、`--threads`、`--json`。复用 `src/audio.ts` 的 `decodeWav`/`encodeWav` 与 `src/extractor.ts`，不复制推理逻辑。错误按 §5 六类映射为稳定 `code`，写 stderr（`--json` 时写 JSON），非零退出；失败路径不得创建或留下输出文件。开发期通过 `package.json` 的 `cli` 脚本用 tsx 运行；发布期 `bin` 由 B6 构建产物提供。新增 fixture WAV 与 stub runtime 单测；真实模型运行产出 `evidence/cli/extract-run.json`（模型哈希、输出哈希、帧数、退出码）。

## AC

- [x] `npm test -- --test-name-pattern 'cli'` 退出 0
- [x] `node --import tsx src/cli.ts --help` 退出 0，输出同时含 `info` 与 `extract`
- [x] `node --import tsx src/cli.ts extract --model /nonexistent-wesep-model --mixture test/fixtures/audio/mixture-1s.wav --reference test/fixtures/audio/reference-3s.wav --out /tmp/wesep-cli-fail.wav` 非零退出，输出含 `MODEL_INTEGRITY`，且 `/tmp/wesep-cli-fail.wav` 不存在
- [x] `node --import tsx src/cli.ts info --model "$WESEP_MODEL_DIR" --json` 退出 0，JSON 含 `modelSha256`/`modelRevision`/`opset`/`threads`/`runtimeVersion`（待外部：需真实模型目录）
- [x] `node tools/evidence/run-cli.mjs --model "$WESEP_MODEL_DIR" --mixture test/fixtures/audio/mixture-1s.wav --reference test/fixtures/audio/reference-3s.wav --out /tmp/wesep-cli-out.wav` 退出 0，并写出 `evidence/cli/extract-run.json`（待外部：需真实模型目录）
- [x] `node -e 'const p=require("./package.json");if(!p.scripts||!p.scripts.cli)throw new Error("CAUSE=cli-script-missing — package.json 缺 scripts.cli");if(!p.bin||!p.bin["wesep-js"])throw new Error("CAUSE=cli-bin-missing — package.json 缺 bin.wesep-js")'` 退出 0

## DoD

用真实模型包实际跑一次 `extract`，输出 WAV 可被 `decodeWav` 读回且帧数与证据一致；`evidence/cli/extract-run.json` 入库且记录模型/输出 SHA-256、前后耗时与退出码；失败路径在真实调用中复现六类 code 且无输出文件；`docs/CLI.md` 给出可复跑命令。

## Touches

- `src/cli.ts` (new)
- `test/cli.test.ts` (new)
- `test/fixtures/audio/mixture-1s.wav` (new)
- `test/fixtures/audio/reference-3s.wav` (new)
- `tools/evidence/run-cli.mjs` (new)
- `evidence/cli/extract-run.json` (new)
- `docs/CLI.md` (new)
- `package.json`
- `README.md`
- `tasks/wesep-cli-tse.md`

## 验证记录

- 复核日期 2026-12-22；任务分支 `task/wesep-cli-tse`，实现提交 `f5b18ac`。真实模型包 `/tmp/wesep-model-pkg`：`model.onnx` SHA-256 `257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`，`sourceRevision=4c899c49c300a83f9cfd0d06a4acde7894abae0c`，opset 17，onnxruntime-node 1.20.1。
- AC1 `npm test -- --test-name-pattern 'cli'` → exit 0；47 tests / 0 fail（含新增 `test/cli.test.ts` 7 条：help、用法错误、info、extract 成功、子进程缺模型、`--json` 结构化错误、六类 code 全覆盖）。
- AC2 `node --import tsx src/cli.ts --help` → exit 0，输出同时含 `info` 与 `extract`。
- AC3 逐字执行缺失模型命令 → exit 1，stderr 含 `MODEL_INTEGRITY`，`/tmp/wesep-cli-fail.wav` 不存在。
- AC4 `node --import tsx src/cli.ts info --model "$WESEP_MODEL_DIR" --json` → exit 0；JSON 含 `modelSha256=257d6c0c…00712`、`modelRevision=4c899c49…`、`opset=17`、`threads=1`、`runtimeVersion=1.20.1`。（原标注「待外部：需真实模型目录」：已用本机真实模型包实际执行，读数如上。）
- AC5 `node tools/evidence/run-cli.mjs --model "$WESEP_MODEL_DIR" …` → exit 0；写出 `evidence/cli/extract-run.json`：`exitCode=0`、`modelSha256=257d6c0c…`（= `evidence/model/metadata.json` 的 `onnxSha256`）、`outputFrames=16000`、`sampleRate=16000`、`channels=1`、`outputSha256=2327941ea63887762dc36e2ad5d359d755e68998d426e8a2aec980a2a39b31ae`、`timings.totalMs≈1275.7`、`cliWallMs≈1393.7`。（同上，真实模型目录已具备。）
- AC6 `node -e '…scripts.cli/bin.wesep-js…'` → exit 0（`scripts.cli=node --import tsx src/cli.ts`，`bin.wesep-js=./dist/cli.js`，发布期由 B6 构建产物提供）。
- DoD：
  - 真实 `extract`（1 s mixture）输出 WAV 经 `decodeWav` 回读：16000 帧、16 kHz、mono、全有限值（peak≈0.0545），与证据 `outputFrames=16000` 一致。
  - `evidence/cli/extract-run.json` 入库，记录模型/输出 SHA-256、分段耗时（load/decode/infer/write/total）与 exitCode。
  - 六类 code 以真实 CLI 各复跑一次，均 `exit=1` 命中对应 code 且 `--out` 不存在：MODEL_INTEGRITY（缺模型）、UNSUPPORTED_MODEL（改 family 的克隆包）、INVALID_AUDIO（mixture 不可读）、REFERENCE_LENGTH（1 s 参考）、INPUT_TOO_LONG（61 s mixture）、INFERENCE（合成 `model.onnx` 会话创建失败）。
  - `docs/CLI.md` 给出 info / extract / 证据工具 / 六类错误 的可复跑命令。

## ADR-007 暗轴记录

该轴仍暗,理由:本任务新增 src/cli.ts 与证据工具，仅引用既有 audio/extractor/runtime 模块，不改变模块依赖方向，未运行 ArchGuard 图轴测量。
