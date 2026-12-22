---
id: wesep-browser-playback-evidence
title: 浏览器 demo 可播放 WAV + 两次运行复跑证据
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-demo-web-browser
goal_ac: AC-015
---
## Proposal

补 GOAL-006 / AC-015 的「可播放音频 + 可复跑」证据：扩展 `tools/evidence/run-browser-demo.mjs`，在 headless Chromium 中对同一对 fixture 音频运行**两次**：

1. 第一次把页面产出的 target WAV 保存到 `evidence/demo/browser-output.wav`；
2. 第二次保存到 `evidence/demo/browser-output-rerun.wav`；
3. 在 `evidence/demo/browser-run.json` 中记录 `outputWav`/`rerunWav`、`runtime`（含 `onnxruntime-web`）、`headless`、
   `modelSha256`、`command`、`exitCode`，以及 `runs[]`：每次 `runAt`、`exitCode`、`outputWavSha256`、帧数；
4. 两次运行的输出都用仓库解码器读回，逐样本 `maxAbsDiff` 不超过 `evidence/parity/parity-criteria.json` 的
   `thresholds.maxAbsDiff`，且帧数一致。

AC-015 判据只从磁盘读两份 WAV 并自行解码/比较，不信任 JSON 自报的差值。

## AC

- [x] `node tools/evidence/run-browser-demo.mjs --model "$WESEP_MODEL_DIR" --runs 2 --out evidence/demo/browser-run.json --output-dir evidence/demo` 退出 0（待外部：需 Playwright 与真实模型）
- [x] `test -s evidence/demo/browser-output.wav && test -s evidence/demo/browser-output-rerun.wav` 退出 0
- [x] AC-015 判据（两份 WAV 可解码、SHA 与 runs 一致、逐样本 maxAbsDiff 在阈值内、runs>=2）退出 0（待外部）
- [x] `npm test -- --test-name-pattern 'browser-demo'` 退出 0
- [x] `git ls-files evidence | grep -E '\.(wav|npy)$'` 无输出（不提交音频；仅在本地生成并在提交前忽略）

## DoD

在 headless 浏览器中完成两次真实推理并落盘两份可解码 WAV；`browser-run.json` 记录 runtime/headless/model/command/exitCode 与两次运行的 SHA/时间；两次输出逐样本差在预注册阈值内；页面除同源资源外零网络请求的既有断言不回归；原始音频不入仓库。

## Touches

- `tools/evidence/run-browser-demo.mjs`
- `evidence/demo/browser-run.json`
- `evidence/demo/browser-demo.png`
- `evidence/demo/browser-output.wav`
- `evidence/demo/browser-output-rerun.wav`
- `test/browser-demo.test.ts`
- `tasks/wesep-browser-playback-evidence.md`

## Verification

2026-12-22 实现会话内逐条执行（worktree 分支 `task/wesep-browser-playback-evidence`，基线 develop 6733b3d；Playwright 1.63.0 / chromium 153.0.8010.12 与本机模型包 `dist/hf/wesep-bsrnn-ecapa-onnx` 本轮可用，故 AC1/AC3 的「待外部」条件已实际满足并取得读数）：

- AC1 `WESEP_MODEL_DIR=/data/home/yale/work/wesep-js/dist/hf/wesep-bsrnn-ecapa-onnx node tools/evidence/run-browser-demo.mjs --model "$WESEP_MODEL_DIR" --runs 2 --out evidence/demo/browser-run.json --output-dir evidence/demo` → exit 0；`runs=2`、`outputFrames=16000`、`maxAbsDiff=0`、`outputSha256=845c21d16bea…`、`runtime=onnxruntime-web@1.20.1`、`threads=1`、`requests=10 externalRequests=0`、`browser=chromium@153.0.8010.12`、`playwright=1.63.0`；模型 SHA-256 `257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712` 与 `metadata.onnxSha256` 一致。
- AC2 `test -s evidence/demo/browser-output.wav && test -s evidence/demo/browser-output-rerun.wav` → exit 0；两份均为 32044 字节、16000 帧、16 kHz mono、可被仓库 `decodeWav` 解码。
- AC3 从 goal 文件取 AC-015 的 criterion 原文在 worktree 内执行 → exit 0：`browser audio ok: frames=16000 dur=1.00s maxAbsDiff=0 sha=845c21d16bea runs=2`；判据从磁盘重新解码两份 WAV，核对磁盘 SHA 与 `runs[].outputWavSha256` 一致、`runs[0].outputWav === outputWav`、`runs[1].outputWav === rerunWav`、逐样本差 0 ≤ 预注册阈值 1e-4。
- AC4 `npm test -- --test-name-pattern 'browser-demo'` → exit 0；该 flag 位于文件 glob 之后，Node 照跑全量套件 89/89 通过，其中 `test/browser-demo.test.ts` 6/6（新增两条两次运行复跑的静态断言）。
- AC5 `git ls-files evidence | grep -E '\.(wav|npy)$'` → 无输出；两份 WAV 由 `.gitignore` 的 `evidence/**/*.wav` 覆盖，仅本地生成，未入库。
- DoD：两次真实 headless 推理均完成并各自落盘 WAV；`browser-run.json` 记录 `runtime/runtimeVersion/headless/modelSha256/command/exitCode` 与 `runs[]` 的 `runAt/outputWav/outputFrames/outputWavSha256`（两次 `runAt` 不同）；`reproducibility.maxAbsDiff=0` 且 Runner 自身在超过阈值时以 `CAUSE=browser-output-not-reproducible` 失败、不写成功报告；`externalRequests=0` 的既有零外部请求断言保留且两次运行均检查。
- 复跑输入：`browser-run.json` 的 `command` 与 `howToReproduce` 记录 `--runs 2 --out … --output-dir …`，可直接重放。
- 该轴仍暗,理由:本任务只扩展 tools/evidence/run-browser-demo.mjs 与 test/browser-demo.test.ts 的证据/断言面，不改变 src/ 模块依赖图，未运行 ArchGuard L_D/L_G 轴测量。