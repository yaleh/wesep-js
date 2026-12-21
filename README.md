# wesep-js

TypeScript/JavaScript 运行时库，用于 **WeSep** 目标说话人提取（target speaker extraction）模型。

- 目标形态：npm 库（library-first），不是独立进程或服务
- 支持范围：WeSep 及其支持的模型（BSRNN + ECAPA 等）
- 推理后端：ONNX Runtime（`onnxruntime-node` 优先，浏览器可选 `onnxruntime-web`）
- 上游：https://github.com/wenet-e2e/wesep（Python / PyTorch）

设计方案见 [docs/PLAN.md](docs/PLAN.md)。

> 本项目是独立的非官方 JavaScript 运行时，不隶属于上游 WeSep 项目。
