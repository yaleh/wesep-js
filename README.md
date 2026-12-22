# wesep-js

TypeScript/JavaScript 运行时库，用于 **WeSep** 目标说话人提取（target speaker extraction）模型。

- 目标形态：npm 库（library-first），不是独立进程或服务
- 支持范围：WeSep 及其支持的模型（BSRNN + ECAPA 等）
- 推理后端：ONNX Runtime（`onnxruntime-node` 优先，浏览器可选 `onnxruntime-web`）
- 上游：https://github.com/wenet-e2e/wesep（Python / PyTorch）
- 运行环境：Node.js >= 22（包内提供预构建 ESM 与类型定义）

设计方案见 [docs/PLAN.md](docs/PLAN.md)。模型权重与发布材料不在本仓库：见 [MODEL_ASSETS.md](MODEL_ASSETS.md)。

## CLI

仓库自带 `info` / `extract` 命令行（16 kHz mono WAV 输入输出，失败按稳定 `code` 非零退出且不写输出文件）：

```bash
npm run cli -- info    --model "$WESEP_MODEL_DIR" --json
npm run cli -- extract --model "$WESEP_MODEL_DIR" \
  --mixture mixture.wav --reference reference.wav --out out.wav --json
```

用法、六类错误码与可复跑证据见 [docs/CLI.md](docs/CLI.md)。

## 安装

```sh
npm install wesep-js
```

模型权重**不包含**在 npm 包内；调用方自行安装模型包（含 `model.onnx`、`metadata.json`、`sha256sums` 等）并把绝对路径传给 `WeSepExtractor.load()`。

## 用法

```ts
import { WeSepExtractor } from 'wesep-js';

const extractor = await WeSepExtractor.load({ modelDir: '/abs/path/to/model-package' });
console.log(extractor.info()); // 实测运行时身份、模型 revision、opset、线程数

const { audio, sampleRate } = await extractor.extract({ mixture, reference });
```

失败时抛出六类结构化错误之一（`ModelIntegrityError`、`UnsupportedModelError`、
`InvalidAudioError`、`ReferenceLengthError`、`InputTooLongError`、`InferenceError`），
不会回退为输入混音或静默截断。

## 发布状态

`0.1.0` 发布到 npm：`npm install wesep-js@0.1.0`。安装后从包入口 `loadModelPackage()` +
`WeSepExtractor` 加载模型并调用 `info()`。

- 许可发布门：`voxceleb1-checkpoint` 组件的再分发许可原文仍未从发布方取得，
  `docs/LICENSE-AUDIT.md` 保留该组件 `unconfirmed` 的审计事实；项目所有者以书面风险接受
  （`evidence/license-signoff.json`，2026-12-22，签核人 Yale Huang）批准 npm 运行时包与
  该模型权重的公开发布，`python3 tools/export/license_check.py --gate` 在该记录有效时通过。
- 仓库地址：<https://github.com/yaleh/wesep-js>（`package.json` 的
  `repository` / `homepage` / `bugs` 均已绑定）。
- 模型权重不在 npm 包内：见 [MODEL_ASSETS.md](MODEL_ASSETS.md)。

npm 包本身只含加载与校验代码、README/CHANGELOG 与 `THIRD_PARTY_NOTICES`，不含任何模型权重。

> 本项目是独立的非官方 JavaScript 运行时，不隶属于上游 WeSep 项目。
