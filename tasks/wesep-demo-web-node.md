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

- [ ] `npm test -- --test-name-pattern 'demo-web'` 退出 0（API handler、上传校验、错误映射、临时文件清理，用 stub runtime）
- [ ] `node demo/web/server.mjs --model "$WESEP_MODEL_DIR" --port 0 --self-check` 退出 0，打印 `boundHost=127.0.0.1` 与实际端口（待外部：需真实模型目录）
- [ ] `node tools/evidence/run-demo-web.mjs --model "$WESEP_MODEL_DIR" --mixture test/fixtures/audio/mixture-1s.wav --reference test/fixtures/audio/reference-3s.wav --out evidence/demo/web-run.json` 退出 0，记录 status/contentType/outputFrames/boundHost/modelSha256/oversizeStatus/oversizeCode/errorCase/tempFilesLeft/authRequired/profileStored（待外部：需真实模型目录）
- [ ] `grep -q "127.0.0.1" demo/web/server.mjs && grep -q "maxInputSeconds" demo/web/server.mjs` 退出 0
- [ ] `node -e 'const fs=require("node:fs");const h=fs.readFileSync("demo/web/public/index.html","utf8");for(const v of ["type=\"file\"","audio","download"]){if(!h.includes(v))throw new Error("CAUSE=demo-ui-missing — index.html 缺 "+v)}'` 退出 0

## DoD

在真实模型包上跑一次端到端：上传 fixture 两段音频，HTTP 200 返回可被 `decodeWav` 读回的 WAV，页面能播放/下载；超限请求返回 413 `INPUT_TOO_LONG`；失败不返回音频；`evidence/demo/web-run.json` 入库且命令可复跑；demo 不进入 npm 包（`npm pack --dry-run` 不含 `demo/`）。

## Touches

- `demo/web/server.mjs` (new)
- `demo/web/public/index.html` (new)
- `demo/web/public/app.js` (new)
- `demo/web/public/style.css` (new)
- `demo/web/README.md` (new)
- `test/demo-web.test.ts` (new)
- `tools/evidence/run-demo-web.mjs` (new)
- `evidence/demo/web-run.json` (new)
- `package.json`
- `tasks/wesep-demo-web-node.md`
