# 本地 Node Web demo（GOAL-005 / docs/PLAN.md §11）

一个**仅本机**的小型 HTTP 服务 + 静态页面：选择两段 16 kHz mono WAV（mixture 与
reference），得到提取后的目标语音，可在浏览器 `<audio>` 中播放并下载 `target.wav`。

- 没有框架、没有前端构建链；服务端只依赖 `node:http` 与本库（`WeSepExtractor`）。
- 默认只绑定 `127.0.0.1`；`--port 0` 让内核分配端口，启动时打印**实际**端口。
- 上传上限来自模型 metadata 的 `maxInputSeconds`；超限返回 `413 INPUT_TOO_LONG`
  （本库拒绝，绝不截断）。
- 任何失败返回 JSON `{ ok: false, code, message }` 且 4xx/5xx；**不会**把 mixture
  当结果返回，也不会返回 `audio/wav`。
- 请求体写入系统临时目录下的私有目录，响应结束即删除；不存用户数据、不提供
  auth/profile、不联网。
- demo 不进入 npm 包（`demo/.npmignore`）。

## 运行

```bash
# 模型包：已验证目录（含 model.onnx / metadata.json / sha256sums / LICENSE / THIRD_PARTY_NOTICES）
export WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa

node demo/web/server.mjs --model "$WESEP_MODEL_DIR" --port 0
# 打印：wesep-js demo listening on http://127.0.0.1:<实际端口>/ (boundHost=127.0.0.1 port=<实际端口>)

# 只做绑定自检（加载并校验模型、绑定 127.0.0.1:0、打印实际地址、退出 0）：
node demo/web/server.mjs --model "$WESEP_MODEL_DIR" --port 0 --self-check
```

浏览器打开打印出的地址即可。`--threads N` 可指定推理线程数（默认 1）。

## HTTP 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/info` | 模型身份：family、revision、sha256、opset、threads、runtime、长度限制；`authRequired=false`、`profileStored=false` |
| `POST` | `/api/extract` | `multipart/form-data`，字段 `mixture`、`reference`（16 kHz mono WAV）；成功 `200 audio/wav`，带 `content-disposition: inline; filename="target.wav"` 与 `x-wesep-*` 头 |
| `GET` | `/`、`/app.js`、`/style.css` | 静态页面 |

错误映射（docs/PLAN.md §5）：

| `code` | HTTP |
| --- | --- |
| `INVALID_AUDIO`、`REFERENCE_LENGTH` | 400 |
| `INPUT_TOO_LONG` | 413 |
| `MODEL_INTEGRITY`、`UNSUPPORTED_MODEL`、`INFERENCE` | 500 |
| `BAD_REQUEST`（缺少字段、非 multipart、非 WAV 头） | 400 / 415 |
| `METHOD_NOT_ALLOWED`、`NOT_FOUND`、`BUSY` | 405 / 404 / 503 |

## 端到端证据

```bash
node tools/evidence/run-demo-web.mjs \
  --model "$WESEP_MODEL_DIR" \
  --mixture test/fixtures/audio/mixture-1s.wav \
  --reference test/fixtures/audio/reference-3s.wav \
  --out evidence/demo/web-run.json
```

该脚本启动真实服务与真实 `onnxruntime-node` 后端，逐项请求并记录
`status`/`contentType`/`outputFrames`/`boundHost`/`modelSha256`/`oversizeStatus`/
`oversizeCode`/`errorCase`/`tempFilesLeft`/`authRequired`/`profileStored`。

## 测试

```bash
npm test -- --test-name-pattern 'demo-web'
```

测试使用 `test/fixtures/model-pkg` 与确定性 stub runtime（不下载权重），通过真实
`http.Server` + `fetch` 覆盖成功、超限、缺字段、非 WAV、参考长度、临时文件清理与
auth/profile 不存在等臂。
