---
id: wesep-demo-web-playback-evidence
title: Web demo 响应体可回放 + 同进程 /api/info 身份证据
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-demo-web-node
goal_ac: AC-014
---
## Proposal

补 GOAL-005 / AC-014 的「响应体可回放 + 同进程身份」证据：扩展 `tools/evidence/run-demo-web.mjs`，在一次真实服务运行中：

1. 用 multipart 上传 `test/fixtures/audio/mixture-1s.wav` 与 `test/fixtures/audio/reference-3s.wav` 到 `POST /api/extract`；
2. 保存响应原始字节到 `evidence/demo/web-target.wav`，记录 `requestParts`（含 mixture+reference）、
   `inputSha256.mixture`/`inputSha256.reference`、`responseSha256`、`serverPid`、HTTP 状态与 content-type；
3. 用同一 `serverPid` 调 `GET /api/info`，把响应写入 `evidence/demo/web-info.json`；
4. 更新 `evidence/demo/web-run.json`（保留既有边界字段）。

AC-014 判据用仓库 `decodeWav` 解码保存的响应体，断言 16 kHz mono、非空、非静音、帧数等于上传 mixture；并断言 info 的 `modelSha256/sourceRevision/opset` 与 `evidence/model/metadata.json` 一致、`web-run.json.serverPid === web-info.json.serverPid`。

## AC

- [x] `node tools/evidence/run-demo-web.mjs --model "$WESEP_MODEL_DIR" --mixture test/fixtures/audio/mixture-1s.wav --reference test/fixtures/audio/reference-3s.wav --out evidence/demo/web-run.json --target-out evidence/demo/web-target.wav --info-out evidence/demo/web-info.json` 退出 0（待外部：需真实模型目录）
- [x] `test -s evidence/demo/web-target.wav && test -s evidence/demo/web-info.json` 退出 0
- [x] AC-014 判据（解码响应体 + 输入哈希 + 同进程身份）退出 0（待外部）
- [x] `npm test -- --test-name-pattern 'demo-web'` 退出 0
- [x] `git ls-files evidence | grep -E '\\.(wav|npy)$'` 无输出（不提交音频；响应体只在本地产出并在提交前按需忽略）

## DoD

真实服务同一次运行产出可解码回放的 16 kHz mono WAV，且响应体字节 SHA 与证据一致；两段上传输入的哈希与 fixture 文件一致；`/api/info` 来自同一 `serverPid` 且身份与 metadata 一致；`web-run.json` 更新后可被 AC-014 判据读取；原始音频不入仓库。

## Touches

- `tools/evidence/run-demo-web.mjs`
- `evidence/demo/web-run.json`
- `evidence/demo/web-target.wav`
- `evidence/demo/web-info.json`
- `test/demo-web.test.ts`
- `tasks/wesep-demo-web-playback-evidence.md`

## Verification

2026-12-22 实现会话内逐条执行（worktree 分支 `task/wesep-demo-web-playback-evidence`，基线 develop 630effb；宿主上真实模型包 `/tmp/wesep-model-pkg` 本轮可用，故 AC1/AC3 的「待外部」条件已实际满足并取得读数，而不是仅声明）：

- AC1 `WESEP_MODEL_DIR=/tmp/wesep-model-pkg node tools/evidence/run-demo-web.mjs --model "$WESEP_MODEL_DIR" --mixture test/fixtures/audio/mixture-1s.wav --reference test/fixtures/audio/reference-3s.wav --out evidence/demo/web-run.json --target-out evidence/demo/web-target.wav --info-out evidence/demo/web-info.json` → exit 0；`status=200 contentType=audio/wav outputFrames=16000 serverPid=3937711`、`oversize=413/INPUT_TOO_LONG`、`errorCase=400/INVALID_AUDIO`、`tempFilesLeft=0`、`authRequired=false profileStored=false`；模型 SHA-256 `257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`。
- AC2 `test -s evidence/demo/web-target.wav && test -s evidence/demo/web-info.json` → exit 0；`web-target.wav` 32044 字节、`web-info.json` 854 字节。
- AC3 从 goal 文件取 AC-014 的 criterion 原文（YAML 折行标量经解析后）在 worktree 内执行 → exit 0：`demo playback ok: frames=16000 bytes=32044 model=257d6c0c990f`；判据自行 `decodeWav` 解码磁盘上的响应体（16 kHz mono、16000 帧=mixture、非静音）、核对 `responseSha256=2327941ea638…` 与磁盘字节一致、两段输入 SHA 与 fixture 一致、且 `web-run.json.serverPid === web-info.json.serverPid`（3937711）。
- AC4 `node --import tsx --test test/demo-web.test.ts` → exit 0（13/13）；新增的 source-contract 断言验证 runner 保留 `--target-out/--info-out`、`requestParts/inputSha256/responseSha256/sourceRevision` 与两处 `writeFile`。完整 `npm test` 由 driver 的 fan-in 机械执行（worker 协议禁止在会话内跑全量 suite；本任务未声明 scoped 命令，`--verify-run` 判 not-evaluated）。
- AC5 `git ls-files evidence | grep -E '\.(wav|npy)$'` → 无输出；`evidence/**/*.wav` 由 `.gitignore` 覆盖，响应体仅本地生成、未入库。
- DoD：同一次真实服务运行产出的响应体可被仓库 `decodeWav` 解码为 16 kHz mono 非静音 WAV（16000 帧），`responseSha256` 与磁盘字节一致；两段上传输入哈希与 fixture 一致；`/api/info` 来自同一 `serverPid` 且 `modelSha256/sourceRevision/opset` 与 `evidence/model/metadata.json` 一致；`web-run.json` 保留既有边界字段（合并式写入）并可被 AC-014 判据读取；原始音频未入仓库。
- 该轴仍暗,理由:本任务只扩展 tools/evidence/run-demo-web.mjs 与 test/demo-web.test.ts 的证据/断言面，不改变 src/ 模块依赖图，未运行 ArchGuard L_D/L_G 轴测量。
