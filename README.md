# wesep-js

TypeScript/JavaScript 运行时库，用于 **WeSep** 目标说话人提取（target speaker extraction）模型。

- 目标形态：npm 库（library-first），不是独立进程或服务
- 支持范围：WeSep 及其支持的模型（BSRNN + ECAPA 等）
- 推理后端：ONNX Runtime（`onnxruntime-node` 优先，浏览器可选 `onnxruntime-web`）
- 上游：https://github.com/wenet-e2e/wesep（Python / PyTorch）
- 运行环境：Node.js >= 22（包内提供预构建 ESM 与类型定义）

设计方案见 [docs/PLAN.md](docs/PLAN.md)。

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

`0.1.0` 目前**尚未发布到 npm**。发布前仍有两项需要人处理：

- 许可裁定：`voxceleb1-checkpoint` 权重再分发许可未确认（见 `docs/LICENSE-AUDIT.md` 的发布门），按任务 DoD 阻止发布；
- 发布授权与仓库地址：对外发布需人授权；本仓库尚未配置公开 `git remote`，`package.json` 的 `repository` 字段待仓库地址确定后补充。

npm 包本身只含加载与校验代码、README/CHANGELOG 与 `THIRD_PARTY_NOTICES`，不含任何模型权重。

> 本项目是独立的非官方 JavaScript 运行时，不隶属于上游 WeSep 项目。
