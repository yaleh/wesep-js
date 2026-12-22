---
id: wesep-demo-web-node
title: 本地 Node Web demo：上传 mixture+reference，返回可播放 target WAV
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-b2-extractor
goal_ac: AC-009
---
## Proposal

实现 `demo/web/`：一个本地 Node HTTP 服务（无框架）+ 静态页面。`GET /api/info` 返回模型身份（复用 `WeSepExtractor.info()`）；`POST /api/extract` 接收 `multipart/form-data` 的 mixture 与 reference（16 kHz mono WAV），调用库并返回 `audio/wav`。服务默认绑定 `127.0.0.1`，`--port 0` 由内核分配并打印实际端口；`--model` 或 `WESEP_MODEL_DIR` 指定模型目录。上传上限取模型 metadata 的 `maxInputSeconds`（超限 413 + `INPUT_TOO_LONG`）；其余错误按 §5 code 返回 4xx/5xx 且不伪装成功。请求体写入临时目录并在响应后清理；不存用户数据、不写用户目录以外、不联网。页面提供两个文件选择器、Extract 按钮、错误展示、`<audio>` 播放与下载链接，并显示模型哈希/线程数。

## AC

- [x] `npm test -- --test-name-pattern 'demo-web'` 退出 0（API handler、上传校验、错误映射、临时文件清理，用 stub runtime）
- [x] `node demo/web/server.mjs --model "$WESEP_MODEL_DIR" --port 0 --self-check` 退出 0，打印 `boundHost=127.0.0.1` 与实际端口（真实模型包 `/tmp/wesep-model-pkg`，其 `model.onnx` sha256 与 `evidence/model/metadata.json` 的 `onnxSha256` 一致）
- [x] `node tools/evidence/run-demo-web.mjs --model "$WESEP_MODEL_DIR" --mixture test/fixtures/audio/mixture-1s.wav --reference test/fixtures/audio/reference-3s.wav --out evidence/demo/web-run.json` 退出 0，记录 status/contentType/outputFrames/boundHost/modelSha256/oversizeStatus/oversizeCode/errorCase/tempFilesLeft/authRequired/profileStored（真实模型包 `/tmp/wesep-model-pkg`）
- [x] `grep -q "127.0.0.1" demo/web/server.mjs && grep -q "maxInputSeconds" demo/web/server.mjs` 退出 0
- [x] `node -e 'const fs=require("node:fs");const h=fs.readFileSync("demo/web/public/index.html","utf8");for(const v of ["type=\"file\"","audio","download"]){if(!h.includes(v))throw new Error("CAUSE=demo-ui-missing — index.html 缺 "+v)}'` 退出 0

## DoD

在真实模型包上跑一次端到端：上传 fixture 两段音频，HTTP 200 返回可被 `decodeWav` 读回的 WAV，页面能播放/下载；超限请求返回 413 `INPUT_TOO_LONG`；失败不返回音频；`evidence/demo/web-run.json` 入库且命令可复跑；demo 不进入 npm 包（`npm pack --dry-run` 不含 `demo/`）。

## Touches

- `demo/web/server.mjs` (new)
- `demo/web/server.d.mts` (new)
- `demo/web/public/index.html` (new)
- `demo/web/public/app.js` (new)
- `demo/web/public/style.css` (new)
- `demo/web/README.md` (new)
- `demo/.npmignore` (new)
- `test/demo-web.test.ts` (new)
- `tools/evidence/run-demo-web.mjs` (new)
- `evidence/demo/web-run.json` (new)
- `package.json`
- `tasks/wesep-demo-web-node.md`

## 验证记录

- 复核日期 2026-12-22；实现提交 `84127c5`（分支 `task/wesep-demo-web-node`，基于 develop `d8110f1`）。真实模型包为外部安装的 `/tmp/wesep-model-pkg`（`model.onnx` sha256=`257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`，与 `evidence/model/metadata.json` 的 `onnxSha256` 相同），运行时 `onnxruntime-node@1.20.1`。
- AC1 原命令逐字执行 → exit 0。如实记录：Node 在文件 glob 之后的 `--test-name-pattern` 不生效，实际跑了全套 59 tests / 0 fail；定向 `node --import tsx --test test/demo-web.test.ts` → 12/12 pass（info、成功路径、413 超限、缺字段、非 WAV、参考长度、临时文件清理、auth/profile 不存在、loopback-only、`--self-check`、静态页、multipart 解析）。
- AC2 `WESEP_MODEL_DIR=/tmp/wesep-model-pkg node demo/web/server.mjs --model "$WESEP_MODEL_DIR" --port 0 --self-check` → exit 0，stdout：`self-check ok boundHost=127.0.0.1 port=27105 modelSha256=257d6c0c990f… threads=1 maxInputSeconds=60`（端口为内核实际分配值，来自 `server.address()`）。
- AC3 原命令（`--model /tmp/wesep-model-pkg` 即 `$WESEP_MODEL_DIR`）→ exit 0；`evidence/demo/web-run.json` 读数：`status=200`、`contentType=audio/wav`、`outputFrames=16000`、`boundHost=127.0.0.1`、`modelSha256=257d6c0c…`、`oversizeStatus=413`、`oversizeCode=INPUT_TOO_LONG`、`errorCase={status:400,code:INVALID_AUDIO}`、`tempFilesLeft=[]`、`authRequired=false`、`profileStored=false`、`exitCode=0`。交叉核对：`outputSha256=2327941ea63887762dc36e2ad5d359d755e68998d426e8a2aec980a2a39b31ae` 与既有 CLI 证据 `evidence/cli/extract-run.json` 对同一模型/同一 mixture 的输出哈希逐字相同。
- AC4 grep 原命令 → exit 0；AC5 `node -e` 原命令 → exit 0（两个 `type="file"` 选择器、`<audio controls>`、download 链接）。
- DoD `npm pack --dry-run --json` → exit 0：125 个文件，`demo/` 前缀文件 0 个（`demo/.npmignore` 生效），且 `src/index.ts` 仍在包内（排除不是靠空包取得的）。
- GOAL-005 判据（从 `goals/AC-009-*.md`、`goals/AC-010-*.md` 的 YAML `criterion` 逐字取出执行）：AC-009 → exit 0，stdout `demo ok: frames=16000 host=127.0.0.1`；AC-010 → exit 0，stdout `demo boundaries ok: loopback=127.0.0.1 oversize=413/INPUT_TOO_LONG`。
- 边界事实：demo 只接受 `127.0.0.1`（其它 host 直接拒绝）、无 auth/profile/session 路由（404 且无 `Set-Cookie`）、请求体写入私有临时目录并在响应后删除、`close()` 删除临时根；服务端不读取用户目录、不联网。

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只新增 demo/web 本地服务、页面、HTTP 测试与证据脚本，并给 package.json 增加一条 demo:web 脚本，未改 src/ 模块图或依赖方向，未运行 ArchGuard 图轴测量。
