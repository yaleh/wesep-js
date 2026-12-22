# wesep-js 设计方案

- 状态：proposal（2026-12-22）
- 定位：WeSep 模型族的 TypeScript/JavaScript 运行时库
- 上游：https://github.com/wenet-e2e/wesep
- npm 包名：`wesep-js`
- 仓库名：`wesep-js`

## 1. 背景

在 claudecodeui 的语音输入目标说话人过滤选型中，我们以同一批冻结样本比较了多个 TSE 模型。
其中 **WeSep 2024 BSRNN + ECAPA（VoxCeleb1 checkpoint）** 在「显式注册参考 + 另一条录音作为目标」
这一真实条件下表现最稳定：20 条受控混音平均 SI-SDRi +15.71 dB，其中用户跨录音注册子集 8 条平均
+16.58 dB，且 8 条全部为正改善。

当前生产候选实现是 Python/PyTorch：需要解释器、torch、模型 checkpoint 与一段自定义 CLI。
这给 Node 服务部署带来显著负担：Python 版本、wheel 兼容、进程守护、内存与线程控制。
本项目的目标是把 WeSep 的**推理运行时**收敛为一个纯 TypeScript 库，在保留数值行为的前提下
消除生产环境的 Python/PyTorch 依赖。

## 2. 名称

采用 `wesep-js`：

- 同时体现 WeSep 与 JavaScript；
- `-js` 后缀是 npm 生态中「端口/绑定库」的通行约定；
- 明确不是官方上游（上游为 `wesep`），避免名字混淆；
- 名字本身表达「库」而非「服务」；
- 对收窄的支持范围（仅 WeSep 模型族）是准确的，不承诺通用 TSE。

2026-12-22 查询 npm registry，`wesep-js` 等候选名均返回 404（未占用）。
404 不是预留；正式开发早期应先发布占位版本并绑定仓库地址。备选名：`wesep-tse`、`wesep-onnx`
（不推荐把 runtime 写进名字）、`@<scope>/wesep-js`（需要 scope 归属）。

## 3. 目标与非目标

### 目标

1. **Library-first**：`import { WeSepExtractor } from 'wesep-js'`，无守护进程、无本地端口、无自建协议。
2. **仅 WeSep 模型族**：BSRNN + ECAPA 等 WeSep 支持的分离器与说话人编码器组合；
   不覆盖 USEF、REAL-TSE、SoloSpeech、VoxLock 等其它模型。
3. **显式目标参考**：输入为 `mixture` + `reference`（用户注册音频），不实现自动 enrollment、
   不实现「从前 N 秒猜目标人」。
4. **数值对等**：ONNX 输出与上游 Python 推理在冻结样本上可复核地一致，差异有明确容差与报告。
5. **可发布**：npm 可安装，模型资产与代码分离（模型体积大，不入包）。
6. **自带 Node.js CLI**（2026-12-22 人裁定）：`wesep-js` 提供 `info` / `extract` 命令，
   直接对两段 16 kHz mono WAV 产出目标 WAV；错误以 §5 的稳定 `code` + 非零退出码表达。
7. **自带本地 Web demo**（2026-12-22 人裁定）：`demo/web/` 提供浏览器 UI + 本机
   `onnxruntime-node` 推理，默认只绑定 `127.0.0.1`；仅用于试听/验收，不入 npm 包。
8. **浏览器 demo（Phase C）**（2026-12-22 人裁定）：`onnxruntime-web` 独立子路径与纯前端 demo，
   与 Node 侧做独立 parity；不改变主入口的 Node 语义。

### 非目标

- 不做 Voice Input、Settings、用户 profile 存储或权限校验（由调用方应用负责）；
- ⛔ 库本身仍是 library-first：第 6–8 项是仓库自带的独立入口/示例，不改变 `wesep-js` 主入口的
  Node 语义，也不提供守护进程、对外服务或 SLA；Web demo 只承诺本机单用户试听；
- 消费方（claudecodeui）集成暂缓（2026-12-22 人裁定）：先完成本项目自带的 CLI 与 demo。
- 不做流式/低延迟实时推理承诺。WeSep 是整段模型；本库只做整段推理。
  流式方案属于另立的 causal 模型与实验。
- 不训练、不微调、不量化（除非未来作为可选导出选项并单独验证）；
- 不内置在线下载与网络访问；模型安装由调用方负责，本库只校验并加载本地模型包。

## 4. 架构

### 4.1 构建期（Python，仓库内工具链）

```text
tools/export/
  export_wesep_onnx.py     # 加载 WeSep checkpoint，导出完整推理图
  parity_report.py         # 与 Python 推理逐条对拍并输出报告
  requirements.txt         # 固定 torch / onnx / onnxruntime 版本
```

导出边界是**完整 wrapper**，而非只导出 BSRNN：

```text
输入：mixture Float32[1, N]，reference Float32[1, M]
输出：target  Float32[1, K]
```

wrapper 内部包含特征提取、ECAPA speaker encoder、BSRNN 分离器、ISTFT 与输出长度/增益处理。
这样 TypeScript 侧不复制 WeSep 的预处理细节，降低跨语言微小差异的风险。

若完整图无法导出，允许拆分为多个 ONNX 图，但每个图之间的边界都必须单独做 parity 测试。

导出时必须固定并记录：

- WeSep source revision；
- checkpoint SHA-256；
- torch / onnx / onnxruntime 版本；
- opset；
- 采样率（16 kHz）、声道（mono）；
- 输入长度约束与动态轴；
- 输出归一化行为（raw vs peak-normalized）；
- 模型与其依赖组件的许可证原文。

### 4.2 运行时（TypeScript）

```text
src/
  index.ts                 # 公共导出
  extractor.ts             # WeSepExtractor：加载模型、执行推理
  model.ts                 # 模型包解析与完整性校验
  audio.ts                 # Float32/PCM/WAV 转换与校验
  errors.ts                # 结构化错误类型
  runtime/
    node.ts                # onnxruntime-node 绑定（默认）
    types.ts               # 运行时接口，便于测试替身
```

关键约束：

- `InferenceSession` **按 model revision 懒加载并缓存**，不得每个音频段创建；
- 默认 `executionProviders: ['cpu']`，线程数可配置并记录实际值；
- 输入张量名、输出张量名与 shape 必须从导出图的 metadata 读取，不得硬编码猜测；
- 长度不匹配时按上游语义对齐或明确报错，不做静默截断；
- 不做网络访问，不写用户目录以外的文件。

### 4.3 模型包

模型与代码分离，由调用方（应用）安装到自有目录：

```text
wesep-bsrnn-ecapa/
  model.onnx
  metadata.json
  LICENSE
  THIRD_PARTY_NOTICES
  sha256sums
```

`metadata.json` 草案：

```json
{
  "family": "wesep-bsrnn-ecapa",
  "sourceRevision": "<wesep commit>",
  "checkpointSha256": "<avg_model.pt sha256>",
  "onnxSha256": "<model.onnx sha256>",
  "opset": 17,
  "sampleRate": 16000,
  "channels": 1,
  "referenceRequired": true,
  "referenceMinSeconds": 3,
  "referenceMaxSeconds": 10,
  "maxInputSeconds": 60,
  "outputNormalization": "raw",
  "inputNames": { "mixture": "...", "reference": "..." },
  "outputName": "..."
}
```

`sha256sums` 中的哈希是模型包授权给运行时的唯一身份来源；加载时逐个校验，不匹配即拒绝。

## 5. 公共 API 草案

```ts
import { WeSepExtractor } from 'wesep-js';

const extractor = await WeSepExtractor.load({
  modelDir: '/abs/path/to/wesep-bsrnn-ecapa',
  threads: 4,                 // 默认 1，实际值通过 extractor.info() 读回
});

const { audio, sampleRate } = await extractor.extract({
  mixture: mixtureFloat32,    // 16 kHz mono
  reference: referenceFloat32,// 16 kHz mono，>= 3 s
});
```

设计要点：

- `load()` 显式校验模型包完整性，失败抛出 `ModelIntegrityError`；
- `extract()` 校验采样率、声道、长度与非有限值，失败抛出结构化错误（见下方错误分类）；
- 不提供「自动选取参考」的入口，从 API 层杜绝误用；
- `info()` 返回实际运行时身份：模型哈希、模型 revision、opset、实际线程数、runtime 版本；
- 不吞错、不自动回退到原始音频；是否 fail-open 由调用方决定；
- `maxInputSeconds` 可配置（默认取 metadata 的 60），超限抛 `InputTooLongError`，**不静默截断**；
- 参考音频超出 `[referenceMinSeconds, referenceMaxSeconds]` 时抛 `ReferenceLengthError`，
  由调用方负责把注册音频裁剪/规范到合法区间后再传入。

错误分类（互斥、可按 `code` 判别）：

```text
ModelIntegrityError   包缺失 / 哈希不符 / metadata 不合法
UnsupportedModelError family 不在 WeSep 支持范围
InvalidAudioError     采样率/声道/空音频/非有限值
ReferenceLengthError  参考短于 3 s 或长于上限
InputTooLongError     mixture 超过 maxInputSeconds
InferenceError        推理失败（含输出长度/非有限输出）
```

### 5.1 与消费方（claudecodeui）的集成契约

以下条款经消费方确认，属于本库与调用方的边界：

1. **注册数据是原始波形，不是 embedding。** 消费方保存 16 kHz mono 的 reference WAV
   （3–10 s），按认证用户隔离；embedding 不能替代。
2. **混音输入长度**：消费方 Voice Input 的默认分段上限是 60 s（relay 路径 20 s），
   因此本库不得把 8 s 当作隐含上限。长段由消费方决定是否切片；切片与拼接是调用方职责，
   本库只要求显式超限报错。
3. **归一化**：本库输出 raw 波形，默认不做 peak-normalize；消费方 ASR 侧不依赖 0.9 峰值
   （其 WAV 编码只是把 float clamp 到 `[-1,1]`）。若输出峰值 > 1，由调用方做一次性增益
   后再写 WAV；评分与回归必须使用 raw Float32。
4. **安装与路径**：模型包由消费方的服务端安装器写入实例目录并校验哈希，
   默认位于 `~/.local/share/cloudpit/models/wesep-bsrnn-ecapa/<modelRevision>/`；
   本库只接受绝对路径、不联网、不写用户目录。
5. **隔离**：模型是实例级共享；reference/profile 是用户级，由调用方鉴权，本库不收 user id、
   不做权限判断。
6. **失败语义**：消费方在过滤开启时 fail-closed——本库任何错误都不得被当作「已过滤」。

## 6. Parity 验收

以固定离线样本集（mixture + reference 对）逐条比较：

```text
Python WeSep output
  vs
ONNX Runtime output（同一输入）
```

至少报告：

- `max_abs_diff` / `mean_abs_diff`；
- 输出长度与 dtype 一致性；
- SI-SDR（Python vs ONNX）；
- target retention 与 interferer leakage 的差值。

验收门槛在 Phase A 开始前写入仓库（阈值 + 样本身份 + 代码/模型哈希），不得在看到结果后再放宽。
ASR 文本一致性只作为辅助指标，不能替代波形级比较。

样本集本身涉及真实语音，不入仓库；仓库只保存合成/脱敏 fixture 与生成脚本，私有样本集路径由环境变量注入。

### 6.1 消费方 dry run（A4）

`tools/parity/consumer_dryrun.py` 把 Phase A 第 6 步落成可复跑的工具，报告 schema 为
`tools/parity/consumer-dryrun.schema.json`：

```bash
export WESEP_SAMPLES=/path/to/consumer-dryrun-samples   # 私有样本根，不入仓库
python3 tools/parity/consumer_dryrun.py \
  --samples "$WESEP_SAMPLES" \
  --onnx /tmp/wesep-export/model.onnx \
  --criteria evidence/parity/parity-criteria.json \
  --out evidence/parity/consumer-dry-run.json
```

样本根包含 `samples.json` 与它引用的文件（`audio/<id>.mixture.wav`、`reference.wav`、
`target.npy`、`interferer.npy`，以及 `python/<id>.npy`）。Python 侧**不重新实现**消费方
sidecar，而是读取其已落盘的输出；ONNX 侧在相同 mixture/reference 上现场执行。两侧都用
`tools/parity/metrics.py` 的同一套闭式公式计算 SI-SDRi / retention / leakage，因此差值只
来自模型执行本身。

`referenceSamples` 是实际评估的参考样本数；`crossRecording` 仅当每个样本的
`referenceMode` 都是跨录音注册（`cross_recording` / `voice_store_reference`）时为 true。
样本根必须声明 `criteriaSampleSetId`，且与 `--criteria` 的 `sampleSetId` 相等——报告里的
`sampleSetId` 记录这一预注册绑定，dry run 样本根本身的身份记录在 `dryRunSampleSetId`。
报告还记录 `host` / `runAt` / `runtimeVersion` / `modelSha256` 与逐样本读数，便于在消费方
主机按同一命令复跑。

退出码：`0` 全部闸通过；`1` 已算出但为 red（排序改变、SI-SDR 差超阈值、跨录音参考少于 8 条）；
`2` 输入或身份漂移（样本根未绑定 criteria、ONNX/checkpoint 哈希不符）。red 状态如实入库，
不把「跑完」当成通过，也不在事后放宽阈值。2026-12-22 的消费方私有冻结样本结果见
`evidence/parity/consumer-dry-run.json`。

## 7. 许可

- WeSep 源码与 VoxCeleb1 checkpoint 的许可证需在导出时逐项核实并写入 `THIRD_PARTY_NOTICES`
  （上游模型卡声明 Apache-2.0，但需现场复核）；
- ECAPA speaker encoder 的上游许可独立于 WeSep，不得默认继承；
- 发布 npm 包时不包含权重，只包含加载与校验代码；
- 若任一组件许可无法确认，停止发布并记录阻塞原因。

## 8. 里程碑

### Phase A：ONNX 导出与 parity

1. 固定上游 revision 与 checkpoint；
2. 导出完整 wrapper，记录 metadata；
3. 在冻结样本上与 Python 输出对拍；
4. 若某些 op 无法可靠导出，按「完整图 → 多图拆分 → 明确实现的前后处理」逐级降级，并逐条记录；
5. 产出 parity 报告与最终门槛判定；
6. **消费方 dry run**：用本包的 ONNX 输出与 Python 输出在同一批冻结样本（含消费方 8 条
   跨录音参考样本）上分别计算 SI-SDRi / retention / leakage，确认差值不改变模型排序，
   之后才讨论替换消费方的 Python sidecar。

**通过条件**：波形级差异在预注册容差内，且 SI-SDR / retention / leakage 差值不改变比较结论。

### Phase B：库实现

1. `WeSepExtractor.load/extract/info`；
2. 模型包校验与结构化错误（`ModelIntegrityError` / `UnsupportedModelError` / `InvalidAudioError` /
   `ReferenceLengthError` / `InputTooLongError` / `InferenceError`）；
3. Node 绑定 + 测试替身；
4. 单元测试覆盖：篡改模型、采样率/声道错误、参考过短/过长、输入超长、非有限值、长度不匹配；
5. 发布 `0.1.0` 到 npm，绑定仓库与文档（不含权重）。

### Phase C（可选）：浏览器

`onnxruntime-web` 绑定作为独立子路径导出，不改变 `wesep-js` 主入口的 Node 语义。
浏览器侧需要自行处理模型资产获取与线程/内存限制。2026-12-22 人裁定：本阶段不再只是「可选」，
由 GOAL-006 跟踪，先 Node demo 后浏览器 demo。

### Phase D：Node.js CLI（GOAL-004）

1. `src/cli.ts`：`info` 与 `extract`，参数 `--model` / `--mixture` / `--reference` / `--out` /
   `--threads` / `--json`；
2. 复用 `src/audio.ts` 的 WAV 编解码与 `src/extractor.ts`，不复制推理逻辑；
3. 六类错误映射为稳定 `code` 与非零退出码；失败不写输出文件；
4. 开发期 `npm run cli --` 可运行；发布期 `bin` 由 B6 的构建产物提供。

### Phase E：本地 Web demo（GOAL-005）

1. `demo/web/`：小 HTTP 服务（默认 `127.0.0.1`，端口 0 由内核分配）+ 静态页面；
2. `GET /api/info` 返回模型身份；`POST /api/extract` 接收 mixture + reference，返回 WAV；
3. 上传上限来自 metadata `maxInputSeconds`；错误按 §5 `code` 返回 4xx/5xx；
4. 不存用户数据、不写用户目录、不联网；demo 不入 npm 包。

## 9. 风险与待决

| 风险 | 说明 | 处理 |
|---|---|---|
| ONNX 导出失败 | `torch.stft`、复数张量、LSTM/频带循环可能不可导出 | 多图拆分；仍失败则记录结论并考虑保留 Python sidecar |
| 动态长度 | 不同输入长度可能改变图行为 | 明确支持的长度范围；超范围显式报错 |
| 输入长度契约 | 消费方分段可达 60 s，若按 8 s 设计会拒绝大多数长句 | `maxInputSeconds` 可配置、默认 60；切片由调用方负责 |
| 参考长度契约 | 注册音频可能短于 3 s 或远长于 10 s | `referenceMinSeconds`/`referenceMaxSeconds` 显式校验；消费方负责规范化 |
| 输出归一化差异 | 上游默认可能 peak-normalize 到 0.9 | metadata 固定 `outputNormalization: "raw"`；调用方负责限幅/增益，parity 报告记录实际值 |
| 数值差异被 ASR 掩盖 | 文本相似但波形不同 | 以波形级指标为主验收 |
| 模型体积 | 数百 MB，不宜入 npm 包 | 模型与库分离，调用方安装 |
| 上游演进 | WeSep 分支与 checkpoint 会更新 | 固定 revision + 哈希；升级须重跑 parity |

## 10. 与现有项目的关系

claudecodeui 中的 Voice Input 过滤功能将作为本库的第一个消费方：

```text
segment finalized
  → wesep-js extract(mixture, profile.reference)
  → filtered audio
  → existing ASR
```

用户 profile 的存储、权限隔离、fail-closed 策略、Settings 界面均在应用侧实现，
不属于本库职责；本库只保证「给定合法的模型包与两段音频，输出确定的目标音频」。

已确认的消费方约束（详见 §5.1）：

- profile 保存的是 16 kHz mono reference WAV（3–10 s），不是 speaker embedding；
- Voice Input 分段上限 60 s（relay 20 s），因此本库 `maxInputSeconds` 默认 60 且可配置；
- ASR 侧不做峰值归一化，写 WAV 时仅 clamp 到 `[-1,1]`，故本库输出 raw 并交由调用方限幅；
- 模型包由消费方服务端安装到 `~/.local/share/cloudpit/models/wesep-bsrnn-ecapa/<revision>/`；
- 过滤开启时消费方 fail-closed：本库抛出的任何错误都不得被当作「已过滤」。

本库的接入不在本库 goal 内裁定；消费方拟登记独立的接入任务（待其用户确认），
并以 §6 的 parity 与消费方 dry run 作为替换 Python sidecar 的前置条件。

**2026-12-22 人裁定：消费方集成暂缓。** 先完成本项目自带的 CLI（GOAL-004）与
Node Web demo（GOAL-005）、再接浏览器 demo（GOAL-006）。GOAL-003 置为 `needs-human`，
`gap-consumer-adjudication-pointer` 保持 parked；待消费方登记并裁定接入任务后再恢复。

## 11. 自带接口（CLI 与 Web demo）

这三项是**仓库自带的消费入口/示例**，不是库的核心 API；它们不改变 `wesep-js` 主入口的
Node 语义，也不随 npm 包分发 demo 代码（CLI 的 `bin` 例外，由发布任务负责）。

- **CLI**（Phase D）：`wesep-js info` / `wesep-js extract`；输入输出均为 16 kHz mono WAV；
  成功写文件并打印摘要（`--json` 时为机器可读）；失败按 §5 `code` 非零退出且不产生输出文件。
- **Node Web demo**（Phase E）：`demo/web/` 本机服务 + 浏览器 UI；模型目录由 `--model`
  或环境变量指定；默认 `127.0.0.1`；上传上限取 metadata `maxInputSeconds`；无 auth/profile。
- **浏览器 demo**（Phase C/F）：`onnxruntime-web` 独立子路径；用户本地选择模型文件与两段 WAV；
  不下载模型、不联网；在冻结样本上与 Node 侧独立 parity。

验收证据分别落在 `evidence/cli/`、`evidence/demo/web-run.json`、`evidence/demo/browser-*.json`，
记录模型哈希、runtime 版本、输入输出哈希与退出码，命令可复跑。
