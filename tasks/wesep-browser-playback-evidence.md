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

- [ ] `node tools/evidence/run-browser-demo.mjs --model "$WESEP_MODEL_DIR" --runs 2 --out evidence/demo/browser-run.json --output-dir evidence/demo` 退出 0（待外部：需 Playwright 与真实模型）
- [ ] `test -s evidence/demo/browser-output.wav && test -s evidence/demo/browser-output-rerun.wav` 退出 0
- [ ] AC-015 判据（两份 WAV 可解码、SHA 与 runs 一致、逐样本 maxAbsDiff 在阈值内、runs>=2）退出 0（待外部）
- [ ] `npm test -- --test-name-pattern 'browser-demo'` 退出 0
- [ ] `git ls-files evidence | grep -E '\\.(wav|npy)$'` 无输出（不提交音频；仅在本地生成并在提交前忽略）

## DoD

在 headless 浏览器中完成两次真实推理并落盘两份可解码 WAV；`browser-run.json` 记录 runtime/headless/model/command/exitCode 与两次运行的 SHA/时间；两次输出逐样本差在预注册阈值内；页面除同源资源外零网络请求的既有断言不回归；原始音频不入仓库。

## Touches

- `tools/evidence/run-browser-demo.mjs`
- `evidence/demo/browser-run.json`
- `evidence/demo/browser-output.wav`
- `evidence/demo/browser-output-rerun.wav`
- `test/browser-demo.test.ts`
- `tasks/wesep-browser-playback-evidence.md`
