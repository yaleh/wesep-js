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

- [ ] `npm test -- --test-name-pattern 'cli'` 退出 0
- [ ] `node --import tsx src/cli.ts --help` 退出 0，输出同时含 `info` 与 `extract`
- [ ] `node --import tsx src/cli.ts extract --model /nonexistent-wesep-model --mixture test/fixtures/audio/mixture-1s.wav --reference test/fixtures/audio/reference-3s.wav --out /tmp/wesep-cli-fail.wav` 非零退出，输出含 `MODEL_INTEGRITY`，且 `/tmp/wesep-cli-fail.wav` 不存在
- [ ] `node --import tsx src/cli.ts info --model "$WESEP_MODEL_DIR" --json` 退出 0，JSON 含 `modelSha256`/`modelRevision`/`opset`/`threads`/`runtimeVersion`（待外部：需真实模型目录）
- [ ] `node tools/evidence/run-cli.mjs --model "$WESEP_MODEL_DIR" --mixture test/fixtures/audio/mixture-1s.wav --reference test/fixtures/audio/reference-3s.wav --out /tmp/wesep-cli-out.wav` 退出 0，并写出 `evidence/cli/extract-run.json`（待外部：需真实模型目录）
- [ ] `node -e 'const p=require("./package.json");if(!p.scripts||!p.scripts.cli)throw new Error("CAUSE=cli-script-missing — package.json 缺 scripts.cli");if(!p.bin||!p.bin["wesep-js"])throw new Error("CAUSE=cli-bin-missing — package.json 缺 bin.wesep-js")'` 退出 0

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
