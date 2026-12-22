# 纯浏览器 demo（GOAL-006 / docs/PLAN.md §11）

`demo/browser/` 是一个**纯静态页面**：没有框架、没有前端构建链、没有服务端。
用户用文件选择器加载：

| 文件 | 用途 |
| --- | --- |
| `model.onnx` | 已导出的 WeSep ONNX 权重（本地选择，**不下载**） |
| `metadata.json` | 模型包元数据；`onnxSha256` 必须等于所选 `model.onnx` 的实际 SHA-256 |
| mixture WAV | 16 kHz mono 含噪语音 |
| reference WAV | 16 kHz mono 目标说话人参考（长度见 metadata） |

页面通过 [`wesep-js/web`](../../src/index.web.ts) 子路径在浏览器内创建
`onnxruntime-web`（WASM）session，解码 WAV、推理，并把 target 编码为 16 kHz mono
WAV，用 `<audio>` 播放、用 `<a download>` 下载 `target.wav`。页面显示模型哈希、
family/revision、实际 WASM 线程数与内存限制；失败按 docs/PLAN.md §5 的 `code`
显示，绝不把 mixture 当结果返回。

页面除**同源静态资源**外没有任何网络请求：不下载模型、不调用后端、不引入 CDN。

## 运行（headless 证据，推荐）

仓库根目录执行：

```bash
node tools/evidence/run-browser-demo.mjs \
  --model "$WESEP_MODEL_DIR" \
  --out evidence/demo/browser-run.json \
  --screenshot evidence/demo/browser-demo.png
```

脚本会：

1. 读取 `$WESEP_MODEL_DIR/model.onnx` 与 `metadata.json`，在 Node 侧复算 SHA-256；
2. 用 `esbuild` 把 `src/index.web.ts` 打成同源 ES module（`./vendor/wesep-web.js`），
   并把 `node_modules/onnxruntime-web/dist` 映射为 `./vendor/ort/`；
3. 启动一个只绑定 `127.0.0.1` 的静态服务器，用 Playwright（headless Chromium）
   打开页面、注入四个本地文件、点击 Extract、等待结果；
4. 验证 `<audio>` 可播放、下载链接真的产出可解码的 16 kHz mono WAV；
5. 记录 `pageLoaded`/`modelSource`/`outputFrames`/`requests`/`screenshot`/
   `browserName`/`playwrightVersion` 等到 `--out`，并保存截图。

默认音频输入是仓库内可提交的 `test/fixtures/audio/mixture-1s.wav` 与
`reference-3s.wav`，可用 `--mixture` / `--reference` 覆盖。

`playwright-core` 是 devDependency；浏览器二进制由 Playwright 的常规方式提供
（`npx playwright-core install chromium`，本仓库已缓存的 revision 会被直接使用）。

## 手动打开

页面是静态的，但浏览器不能直接执行 `src/index.web.ts`。要让 import map 生效，
`demo/browser/vendor/` 下需要有：

- `wesep-web.js`：`src/index.web.ts` 的浏览器 ES module（esbuild bundle，外部化
  `onnxruntime-web`）；
- `ort/`：`node_modules/onnxruntime-web/dist/` 的副本（至少
  `ort.bundle.min.mjs` 与 `ort-wasm-simd-threaded.wasm`）。

最快的方式是直接跑上面的证据脚本：它会把这两项在服务器上就地提供，并在跑完后
关闭。若需要长期静态托管，按同样布局生成 `vendor/` 后，用任意静态服务器托管
`demo/browser/` 即可。

## 限制（如实记录）

- WASM 单线程：`>1` 线程需要 cross-origin isolation（COOP/COEP），静态托管不保证，
  因此页面固定 `threads=1` 并显示实际值。
- 内存限制来自浏览器：`performance.memory.jsHeapSizeLimit`（Chromium）与
  `navigator.deviceMemory`，不承诺与 Node 侧一致。
- 模型校验只覆盖 `metadata.onnxSha256` 与 `model.onnx` 的匹配；`sha256sums` 的
  整包校验由 Node 侧 `loadModelPackage` 负责（浏览器没有文件系统路径）。

## 测试

```bash
npm test -- --test-name-pattern 'browser-demo'
```

`test/browser-demo.test.ts` 做页面/脚本的静态断言（文件选择器、`<audio>`、
`download`、`wesep-js/web` 子路径、无外部 URL、证据字段），不启动浏览器；真实
浏览器推理由上面的证据脚本覆盖。
