# wesep-js CLI

`src/cli.ts` 是仓库自带的命令行入口（docs/PLAN.md §8 Phase D / §11）：`info` 与
`extract`。它只是 `WeSepExtractor` 的薄封装——WAV 编解码复用 `src/audio.ts`，
推理复用 `src/extractor.ts`，不复制任何推理逻辑。

- 输入/输出均为 **16 kHz mono WAV**（PCM16 或 float32 可读，输出统一 PCM16）。
- 成功时打印摘要；`--json` 时为机器可读 JSON。
- 失败按 docs/PLAN.md §5 的六类稳定 `code` 返回，**非零退出**，且**绝不写/留下 `--out` 文件**。

## 开发期运行

```bash
# 通过 package.json 的 cli 脚本（等价于 node --import tsx src/cli.ts）
npm run cli -- info  --model "$WESEP_MODEL_DIR" --json
npm run cli -- extract --model "$WESEP_MODEL_DIR" \
  --mixture test/fixtures/audio/mixture-1s.wav \
  --reference test/fixtures/audio/reference-3s.wav \
  --out /tmp/wesep-cli-out.wav --json

# 或直接调用源文件
node --import tsx src/cli.ts --help
```

发布期 `bin`（`package.json` 的 `bin.wesep-js` → `./dist/cli.js`）由发布任务的构建产物提供；
开发期无需构建，直接用 `tsx` 运行 `.ts` 源文件。

## 命令

### `info`

校验模型包并打印实测运行时身份。

```
wesep-js info --model <modelDir> [--threads N] [--json]
```

- `--model`：模型包目录（`model.onnx` + `metadata.json` + `sha256sums` + 许可证文件）。
- `--threads`：请求线程数，默认 1；实际生效值通过 `threads` 读回（≤ 请求值）。
- `--json`：输出 JSON，含 `modelSha256` / `modelRevision` / `opset` / `threads` / `runtimeVersion` 等。

示例（真实模型，实测）：

```json
{
  "ok": true,
  "command": "info",
  "modelSha256": "257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712",
  "modelRevision": "4c899c49c300a83f9cfd0d06a4acde7894abae0c",
  "opset": 17,
  "threads": 1,
  "requestedThreads": 1,
  "runtimeName": "onnxruntime-node",
  "runtimeVersion": "1.20.1",
  "limits": { "referenceMinSeconds": 3, "referenceMaxSeconds": 10, "maxInputSeconds": 60 },
  "exitCode": 0
}
```

### `extract`

读取 mixture 与 reference 两段 WAV，调用 `WeSepExtractor.load/extract`，把目标音频编码为
WAV 写到 `--out`。

```
wesep-js extract --model <modelDir> --mixture <wav> --reference <wav> --out <wav> \
  [--threads N] [--json]
```

- mixture ≤ metadata `maxInputSeconds`（默认 60 s）；reference 落在
  `[referenceMinSeconds, referenceMaxSeconds]`（默认 3–10 s）。超限即报错，**不截断**。
- 输出帧数与 mixture 相同（模型契约：target 长度 = mixture 长度）。
- 写出后 CLI 会用 `decodeWav` 回读自检（帧数/采样率/声道），不一致即失败。

`--json` 成功输出字段：`modelSha256`、`modelRevision`、`opset`、`threads`、
`runtimeVersion`、`outputSha256`（`output.sha256` 的顶层别名，便于脚本直接读取）、
`output.{path,frames,sampleRate,channels,sha256}`、`readback.{frames,sampleRate,channels}`、
`timings.{modelLoadMs,decodeMs,inferenceMs,writeMs,totalMs}`、`exitCode: 0`。

## 失败语义：六类 code

失败时 stderr 首行为 `wesep-js: <CODE>: <message>`（`--json` 时为 stderr 上的 JSON
对象，含 `ok:false`、`code`、`name`、`message`、`details`）。退出码：域错误 `1`，
用法错误 `2`。`--out` 仅在成功后才通过「临时文件 + 原子 rename」落盘，失败路径不创建、不留存输出文件。

| code | 触发 | 复跑命令（cwd = 仓库根，`WESEP_MODEL_DIR` 指向真实模型包） |
|---|---|---|
| `MODEL_INTEGRITY` | 包缺失/哈希不符/metadata 非法 | `node --import tsx src/cli.ts extract --model /nonexistent-wesep-model --mixture test/fixtures/audio/mixture-1s.wav --reference test/fixtures/audio/reference-3s.wav --out /tmp/wesep-cli-fail.wav` |
| `UNSUPPORTED_MODEL` | family 不在支持范围 | 用克隆包（改 `metadata.family` 并重算 `sha256sums`）作为 `--model`；见下文脚本 |
| `INVALID_AUDIO` | WAV 不可读 / 采样率/声道/非有限值/空 | 同上，但 `--mixture /nonexistent-mixture.wav` |
| `REFERENCE_LENGTH` | reference < 3 s 或 > 10 s | 同上，但 `--reference test/fixtures/audio/mixture-1s.wav`（1 s） |
| `INPUT_TOO_LONG` | mixture > 60 s | 用一段 61 s 的 16 kHz mono WAV 作为 `--mixture`；见下文脚本 |
| `INFERENCE` | 运行时失败 / 输出长度或数值非法 | `--model test/fixtures/model-pkg`（哈希自洽但 `model.onnx` 为合成字节，ONNX 会话创建失败） |

克隆一个「不支持 family」的包用于复现 `UNSUPPORTED_MODEL`：

```bash
node --input-type=module -e '
import { link, mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const src=process.env.WESEP_MODEL_DIR, dst="/tmp/wesep-unsupported-pkg";
const sha=b=>createHash("sha256").update(b).digest("hex");
await mkdir(dst,{recursive:true});
await link(`${src}/model.onnx`,`${dst}/model.onnx`);
for (const f of ["LICENSE","THIRD_PARTY_NOTICES"]) await writeFile(`${dst}/${f}`, await readFile(`${src}/${f}`));
const m=JSON.parse(await readFile(`${src}/metadata.json`,"utf8")); m.family="not-a-wesep-family";
const t=`${JSON.stringify(m,null,2)}\n`; await writeFile(`${dst}/metadata.json`,t);
await writeFile(`${dst}/sha256sums`, [
  `${sha(await readFile(`${dst}/model.onnx`))}  model.onnx`,
  `${sha(Buffer.from(t))}  metadata.json`,
  `${sha(await readFile(`${dst}/LICENSE`))}  LICENSE`,
  `${sha(await readFile(`${dst}/THIRD_PARTY_NOTICES`))}  THIRD_PARTY_NOTICES`,
].join("\n")+"\n");
console.log(`wrote ${dst}`);
'
```

## 证据（可复跑）

`evidence/cli/extract-run.json` 由 `tools/evidence/run-cli.mjs` 生成：它 **spawn 真实 CLI**，
独立哈希模型与输出 WAV、解析输出 WAV 头（必须 16 kHz mono PCM16），并与 CLI 自报的
帧数/身份交叉核对。

```bash
export WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa   # 与 evidence/model/metadata.json 同源的真实模型包
node tools/evidence/run-cli.mjs \
  --model "$WESEP_MODEL_DIR" \
  --mixture test/fixtures/audio/mixture-1s.wav \
  --reference test/fixtures/audio/reference-3s.wav \
  --out /tmp/wesep-cli-out.wav
# -> evidence/cli/extract-run.json ; 顶层含 exitCode/modelSha256/outputSha256/outputFrames/sampleRate/channels
```

实测记录（2026-12-22，本任务 worktree）：

- `modelSha256 = 257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`
  （等于 `evidence/model/metadata.json` 的 `onnxSha256`；`sourceRevision=4c899c49c300…`，opset=17，onnxruntime-node 1.20.1）。
- `extract` 1 s mixture → `outputFrames=16000`、`sampleRate=16000`、`channels=1`、
  `outputSha256=2327941ea63887762dc36e2ad5d359d755e68998d426e8a2aec980a2a39b31ae`，`exitCode=0`。
- `decodeWav` 回读：16000 帧、16 kHz、mono、全有限值（peak≈0.0545）。
- 耗时记录在 `timings`（`modelLoadMs`/`decodeMs`/`inferenceMs`/`writeMs`/`totalMs`）与
  `cliWallMs`（含子进程启动的端到端耗时）。本次实测：load≈138.8 ms / decode≈1.7 ms /
  infer≈1131.0 ms / write≈4.2 ms / total≈1275.7 ms；`cliWallMs≈1393.7 ms`。
- 六类 code 用真实 CLI 复跑均在 `exit=1` 下命中对应 code 且 `--out` 不存在（见上表）。

## 可脚本化证据（`--json` / `--threads`）

`evidence/cli/scripting.json` 由 `tools/evidence/run-cli-scripting.mjs` 生成（GOAL-004 /
AC-013）：它 **spawn 真实 CLI** 依次执行

```bash
node --import tsx src/cli.ts info    --model "$WESEP_MODEL_DIR" --threads 4 --json
node --import tsx src/cli.ts extract --model "$WESEP_MODEL_DIR" \
  --mixture test/fixtures/audio/mixture-1s.wav \
  --reference test/fixtures/audio/reference-3s.wav \
  --out <tmp>/extract.wav --threads 4 --json
```

并记录每条命令的**原始 stdout**（`info.jsonStdout` / `extract.jsonStdout`，均可直接
`JSON.parse`）与 `exitCode`、请求线程数 `requestedThreads`、以及从 CLI 读回并交叉核对的
实测线程数 `measuredThreads`（必须落在 `1..requestedThreads`）。脚本还会独立哈希
`model.onnx` 与写出的 WAV，核对 info 的 `modelSha256/modelRevision/opset` 与
`metadata.json` 一致、extract 的 `outputSha256` 是所写文件的 64 位 hex。输出音频写到
仓库外的临时目录，不进入版本库。

复跑：

```bash
export WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa
node tools/evidence/run-cli-scripting.mjs --model "$WESEP_MODEL_DIR" \
  --out evidence/cli/scripting.json
# 或：npm run evidence:cli-scripting -- --model "$WESEP_MODEL_DIR"
# -> evidence/cli/scripting.json
```

判据（AC-013）实跑：

```bash
node -e 'const s=require("./evidence/cli/scripting.json");const i=JSON.parse(s.info.jsonStdout),e=JSON.parse(s.extract.jsonStdout);if(i.modelSha256!==require("./evidence/model/metadata.json").onnxSha256)throw new Error("CAUSE=info-model-mismatch");if(!/^[0-9a-f]{64}$/.test(e.outputSha256||""))throw new Error("CAUSE=extract-output-sha");if(!(Number.isInteger(s.measuredThreads)&&s.measuredThreads>=1&&s.measuredThreads<=s.requestedThreads))throw new Error("CAUSE=threads-not-measured")'
```

## 测试夹具

`test/fixtures/audio/mixture-1s.wav`（16000 帧）与 `reference-3s.wav`（48000 帧）是
确定性合成的 16 kHz mono PCM16 WAV（双音 mix 与单音 reference，振幅 0.15/0.25，无随机、无时钟），
用于 `test/cli.test.ts` 的 stub-runtime 单测与子进程失败路径测试。重建方法：用同样的
确定性正弦公式生成 float 样本后经 `encodeWav` 写出即可（无需外部素材）。
