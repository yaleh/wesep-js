---
id: wesep-demo-web-browser
title: 纯前端浏览器 demo：本地选模型与音频，headless 证据
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-web-runtime
goal_ac: AC-012
---
## Proposal

实现 `demo/browser/`：纯静态页面（无构建链），用户用文件选择器加载 `model.onnx`、`metadata.json`、mixture WAV、reference WAV；页面通过 `wesep-js/web` 子路径在浏览器内创建 session、解码 WAV、推理，并用 `<audio>` 播放/下载 target WAV。模型与音频都在浏览器本地，不发网络请求；显示模型哈希、实际线程数与内存限制；错误按 §5 code 显示。新增 headless 浏览器证据运行器（Playwright）：加载页面、注入本地文件、点击 Extract、等待结果，记录 `pageLoaded`/`modelSource`/`outputFrames`/`requests`/`screenshot`/`browserName`/`playwrightVersion` 到 `evidence/demo/browser-run.json`；截图存档。

## AC

- [x] `npm test -- --test-name-pattern 'browser-demo'` 退出 0（页面静态断言：存在 file input、audio、download、无外部 fetch）
- [x] `node -e 'const fs=require("node:fs");const h=fs.readFileSync("demo/browser/index.html","utf8");for(const v of ["type=\"file\"","<audio","download"]){if(!h.includes(v))throw new Error("CAUSE=browser-ui-missing — index.html 缺 "+v)};const a=fs.readFileSync("demo/browser/app.js","utf8");if(/https?:\/\//.test(a))throw new Error("CAUSE=browser-ui-network — app.js 含外部 URL")'` 退出 0
- [x] `node tools/evidence/run-browser-demo.mjs --model "$WESEP_MODEL_DIR" --out evidence/demo/browser-run.json --screenshot evidence/demo/browser-demo.png` 退出 0（待外部：需 Playwright 与真实模型）
- [x] 证据检查：`node -e 'const e=require("./evidence/demo/browser-run.json");if(e.pageLoaded!==true||e.modelSource!=="user-file"||!(e.outputFrames>0)||e.requests.some(u=>/^https?:\\/\\//.test(u)))throw new Error("CAUSE=browser-demo-not-met")'` 退出 0（待外部）

## DoD

在 headless Chromium 中实际完成一次「本地选模型 → 上传两段音频 → 播放/下载 target」并留下截图与 JSON 证据；页面除同源静态资源外零网络请求；不下载模型；主入口 Node 语义与测试不变；若浏览器 WASM 限制导致无法运行，如实记录阻塞与所需条件，不把页面能打开当成可用。

## Touches

- `demo/browser/index.html` (new)
- `demo/browser/app.js` (new)
- `demo/browser/README.md` (new)
- `test/browser-demo.test.ts` (new)
- `tools/evidence/run-browser-demo.mjs` (new)
- `evidence/demo/browser-run.json` (new)
- `evidence/demo/browser-demo.png` (new)
- `package.json`
- `package-lock.json`
- `tasks/wesep-demo-web-browser.md`

## Verification

2026-12-22 实现会话内逐条执行（worktree `wsep-demo-web-browser`，基线 develop 7b30588；真实模型包 `/tmp/wesep-model-pkg`，其 `model.onnx` sha256=257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712 与 `evidence/model/metadata.json.onnxSha256` 一致）：

- AC1 `npm test -- --test-name-pattern 'browser-demo'` → exit 0；套件 88/88 通过（该 flag 位于文件 glob 之后，Node 照跑全量套件——同样 exit 0；其中 5 条 `browser-demo` 页面/runner 静态断言全绿）。
- AC2 原命令 → exit 0（`index.html` 含 `type="file"`、`<audio`、`download`；`app.js` 无 `http(s)://`）。
- AC3 原命令（`WESEP_MODEL_DIR=/tmp/wesep-model-pkg`）→ exit 0；Playwright 1.63.0 驱动 headless Chromium 153.0.8010.12，页面由 esbuild 生成的同源 `wesep-js/web` ES module + `onnxruntime-web@1.20.1`（WASM，threads=1）真实推理；`evidence/demo/browser-run.json` 读数：`pageLoaded=true`、`modelSource=user-file`、`modelSha256=257d6c0c…`、`runtime=onnxruntime-web@1.20.1`、`headless=true`、`outputFrames=16000`、`outputBytes=32044`、`outputSampleRate=16000`、`outputChannels=1`、`playback.played=true`（currentTime=0.30 s、duration=1 s、readyState=4）、`download.suggestedFilename=target.wav`、下载字节重新解码为 16000 Hz mono、32044 bytes、sha256=845c21d16bea70dbe90d92fd75dc981f83b9eaac8e7906a4630e7975a638e7de；连续两次运行输出 sha256 逐字相同（可复跑）。
- AC4 原命令 → exit 0；`requests` 仅 5 条同源记录（`/`、`/app.js`、`/vendor/wesep-web.js`、`/vendor/ort/ort.bundle.min.mjs`、`/vendor/ort/ort-wasm-simd-threaded.wasm`），`externalRequests=[]`，页面除同源静态资源外零网络请求；模型只从文件输入读入（不下载）。
- 截图存档：`evidence/demo/browser-demo.png`（169 KB，full page；可见模型哈希、四个已选文件、播放中的 `<audio>`、`下载 target.wav` 与 frames 摘要）。
- 浏览器限制如实记录：`crossOriginIsolated=false`、`performance.memory.jsHeapSizeLimit≈3586 MiB`、`navigator.deviceMemory=32 GiB`、`hardwareConcurrency=128`；页面固定 `threads=1` 并显示该读数，不承诺与 Node 侧线程/内存等价。主入口 Node 语义与既有测试不变（88/88）。
- 该轴仍暗,理由:本任务只新增纯静态 demo/browser 页面、Playwright 证据运行器与静态测试，未改 src/ 模块图或依赖方向，未运行 ArchGuard 图轴测量，无可测的 L_D/L_G 数值读数。
