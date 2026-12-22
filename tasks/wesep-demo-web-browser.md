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

- [ ] `npm test -- --test-name-pattern 'browser-demo'` 退出 0（页面静态断言：存在 file input、audio、download、无外部 fetch）
- [ ] `node -e 'const fs=require("node:fs");const h=fs.readFileSync("demo/browser/index.html","utf8");for(const v of ["type=\"file\"","<audio","download"]){if(!h.includes(v))throw new Error("CAUSE=browser-ui-missing — index.html 缺 "+v)};const a=fs.readFileSync("demo/browser/app.js","utf8");if(/https?:\/\//.test(a))throw new Error("CAUSE=browser-ui-network — app.js 含外部 URL")'` 退出 0
- [ ] `node tools/evidence/run-browser-demo.mjs --model "$WESEP_MODEL_DIR" --out evidence/demo/browser-run.json --screenshot evidence/demo/browser-demo.png` 退出 0（待外部：需 Playwright 与真实模型）
- [ ] 证据检查：`node -e 'const e=require("./evidence/demo/browser-run.json");if(e.pageLoaded!==true||e.modelSource!=="user-file"||!(e.outputFrames>0)||e.requests.some(u=>/^https?:\\/\\//.test(u)))throw new Error("CAUSE=browser-demo-not-met")'` 退出 0（待外部）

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
- `tasks/wesep-demo-web-browser.md`