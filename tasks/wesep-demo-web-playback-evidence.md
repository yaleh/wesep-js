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

- [ ] `node tools/evidence/run-demo-web.mjs --model "$WESEP_MODEL_DIR" --mixture test/fixtures/audio/mixture-1s.wav --reference test/fixtures/audio/reference-3s.wav --out evidence/demo/web-run.json --target-out evidence/demo/web-target.wav --info-out evidence/demo/web-info.json` 退出 0（待外部：需真实模型目录）
- [ ] `test -s evidence/demo/web-target.wav && test -s evidence/demo/web-info.json` 退出 0
- [ ] AC-014 判据（解码响应体 + 输入哈希 + 同进程身份）退出 0（待外部）
- [ ] `npm test -- --test-name-pattern 'demo-web'` 退出 0
- [ ] `git ls-files evidence | grep -E '\\.(wav|npy)$'` 无输出（不提交音频；响应体只在本地产出并在提交前按需忽略）

## DoD

真实服务同一次运行产出可解码回放的 16 kHz mono WAV，且响应体字节 SHA 与证据一致；两段上传输入的哈希与 fixture 文件一致；`/api/info` 来自同一 `serverPid` 且身份与 metadata 一致；`web-run.json` 更新后可被 AC-014 判据读取；原始音频不入仓库。

## Touches

- `tools/evidence/run-demo-web.mjs`
- `evidence/demo/web-run.json`
- `evidence/demo/web-target.wav`
- `evidence/demo/web-info.json`
- `test/demo-web.test.ts`
- `tasks/wesep-demo-web-playback-evidence.md`
