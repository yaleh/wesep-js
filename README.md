# wesep-js

TypeScript/JavaScript 运行时库，用于 **WeSep** 目标说话人提取（target speaker extraction）模型。

- 目标形态：npm 库（library-first），不是独立进程或服务
- 支持范围：WeSep 及其支持的模型（BSRNN + ECAPA 等）
- 推理后端：ONNX Runtime（`onnxruntime-node` 优先，浏览器可选 `onnxruntime-web`）
- 上游：https://github.com/wenet-e2e/wesep（Python / PyTorch）

设计方案见 [docs/PLAN.md](docs/PLAN.md)。模型权重与发布材料不在本仓库：见 [MODEL_ASSETS.md](MODEL_ASSETS.md)。

## CLI

仓库自带 `info` / `extract` 命令行（16 kHz mono WAV 输入输出，失败按稳定 `code` 非零退出且不写输出文件）：

```bash
npm run cli -- info    --model "$WESEP_MODEL_DIR" --json
npm run cli -- extract --model "$WESEP_MODEL_DIR" \
  --mixture mixture.wav --reference reference.wav --out out.wav --json
```

用法、六类错误码与可复跑证据见 [docs/CLI.md](docs/CLI.md)。

> 本项目是独立的非官方 JavaScript 运行时，不隶属于上游 WeSep 项目。
