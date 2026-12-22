# Changelog

## [0.1.0] — 2026-12-22

首个 npm 发布形态（`wesep-js@0.1.0`）。`voxceleb1-checkpoint` 权重许可原文仍未取得，
项目所有者以书面风险接受批准发布（见 `docs/LICENSE-AUDIT.md` 与
`evidence/license-signoff.json`）；仓库地址已绑定到 <https://github.com/yaleh/wesep-js>。

### 新增

- `WeSepExtractor`：模型包校验、参考长度/输入长度检查与目标说话人提取。
- `loadModelPackage()`：按 `sha256sums` 逐文件复核模型包完整性，不做网络下载。
- `NodeRuntime`：`onnxruntime-node` 后端，session 按 revision 懒加载并缓存。
- `info()`：返回实测运行时身份（模型 revision、ONNX SHA-256、opset、线程数、运行时版本）。
- `wesep-js` 命令行（`dist/cli.js`）：`info` / `extract` 两个子命令，失败按稳定 `code` 非零退出。
- `wesep-js/web` 浏览器入口：`onnxruntime-web` 后端（与 Node 侧共享同一套校验/错误契约）。
- 六类 fail-closed 结构化错误：`ModelIntegrityError`、`UnsupportedModelError`、`InvalidAudioError`、
  `ReferenceLengthError`、`InputTooLongError`、`InferenceError`。
- 包内不含模型权重；测试夹具中的 `.onnx` 文件不进入 npm tarball。
