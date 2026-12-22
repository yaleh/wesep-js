# Changelog

## [0.1.0] — 2026-12-22（未发布）

首个 npm 发布形态（`wesep-js@0.1.0`）。**尚未发布**：`voxceleb1-checkpoint` 权重许可待裁定，
对外发布需人授权，且仓库公开地址尚未绑定（见 README「发布状态」）。

### 新增

- `WeSepExtractor`：模型包校验、参考长度/输入长度检查与目标说话人提取。
- `loadModelPackage()`：按 `sha256sums` 逐文件复核模型包完整性，不做网络下载。
- `NodeRuntime`：`onnxruntime-node` 后端，session 按 revision 懒加载并缓存。
- `info()`：返回实测运行时身份（模型 revision、ONNX SHA-256、opset、线程数、运行时版本）。
- 六类 fail-closed 结构化错误：`ModelIntegrityError`、`UnsupportedModelError`、`InvalidAudioError`、
  `ReferenceLengthError`、`InputTooLongError`、`InferenceError`。
- 包内不含模型权重；测试夹具中的 `.onnx` 文件不进入 npm tarball。
