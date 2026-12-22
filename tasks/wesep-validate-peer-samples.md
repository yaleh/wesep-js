---
id: wesep-validate-peer-samples
title: 用对端确认的音频样本验证 CLI 与 Web demo（输出一致性 + 可选 Python 对比）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-cli-tse
  - wesep-demo-web-node
---
## Proposal

在 `wesep-cli-tse` 与 `wesep-demo-web-node` 落地后，用消费方确认的 **voice-tse-round1** 样本对两个入口做端到端验证。对端 2026-12-22 明确：

- 权威样本根：`/home/yale/.local/share/claudecodeui/voice-tse-round1/`；manifest=`manifest.json`；
  SHA-256=`e89dff7e648908c69140dbea68e3eeebd2955151d717417a2ed0ac2a0b603b54`；
  sampleSetId=`voice-tse-round1/same-corpus-v1`。目录当前为 `0700`，只读使用。
- 结构：5 个 clean target + 20 条 mix（每 target −5/0/+5/+10 dB）+ 2 条精确 3 s enrollment WAV
  （`audio/enrollment/02e8fa2d-reference__3s.wav`、`0524db17-reference__3s.wav`）。全部 16 kHz mono。
- 混合输入用 `audio/mix/<target>__snr<±N>.wav`，**不得**拿 full source 当 mixture。
- 8 条 user 样本为跨录音注册（reference 来自独立 voice-store 录音）；librispeech 5 个 target 为
  same-recording reference（manifest 的 `enrollment.source_path` + `window_start_sample` + 3 s）。
- Python WeSep 已落盘：`/home/yale/.local/share/claudecodeui/voice-tse-model-compare/same-corpus-v1/wesep/`
  下 `outputs/<id>.wav`（试听）、`signals/<id>.npy`（float64 raw，`output_norm:false`）、
  `samples/<id>.json`（receipts）；共 20 条。baseline SI-SDRi 均值：20 条 +15.705 dB、
  8 条 user 跨录音 +16.580 dB、12 条 corpus +15.122 dB。
- 输出目录（我方写）：`/home/yale/.local/share/claudecodeui/voice-tse-cli-demo/`，`0700`/`0600`；
  ⛔ 不把任何音频复制进 `/home/yale/work/wesep-js`，仓库只提交 JSON 报告与哈希。

验证范围：**8 条 user 跨录音为必做**（与已完成的 A4 dry run 同源）；12 条 librispeech 为可选
（需按 manifest 的 enrollment 窗口派生 3 s reference，派生文件只写输出目录）。

步骤：
1. 校验 manifest SHA 与结构（5 samples / 20 mixtures / 8 跨录音），逐条核对 references；
2. CLI：对每条 pair 执行 `extract`，输出写到输出目录，记录输入/输出 SHA-256、帧数、退出码、耗时；
3. Web demo：对同一 pair 调 `POST /api/extract`，记录 HTTP 状态、content-type、输出 SHA-256、帧数；
4. **同一 pair 的 CLI 与 demo 输出 SHA-256 必须相等**；
5. 与 Python 侧 `wesep/outputs/<id>.wav` 做 WAV-to-WAV 比较（两侧均 16-bit PCM）：逐样本
   `maxAbsDiff <= 1` LSB（量化级）并记录 SI-SDRi 差；需要严格数值时对 `signals/<id>.npy`
   做 float64 比较，但 CLI 输出为 WAV，量化误差必须显式披露，不混同 raw parity；
6. 证据只写 JSON（含 manifest/输入/输出哈希与耗时），不提交音频。

## AC

- [x] manifest 身份与结构：`node -e 'const fs=require("fs"),cp=require("node:child_process");const p="/home/yale/.local/share/claudecodeui/voice-tse-round1/manifest.json";const sha=cp.execFileSync("sha256sum",[p],{encoding:"utf8"}).split(/\s+/)[0];if(sha!=="e89dff7e648908c69140dbea68e3eeebd2955151d717417a2ed0ac2a0b603b54")throw new Error("CAUSE=peer-manifest-sha-mismatch — "+sha);const m=JSON.parse(fs.readFileSync(p,"utf8"));if(m.samples.length!==5)throw new Error("CAUSE=peer-target-count — "+m.samples.length);const mixes=m.samples.reduce((a,s)=>a+(s.mixtures||[]).length,0);if(mixes!==20)throw new Error("CAUSE=peer-mix-count — "+mixes);const cross=m.samples.filter(s=>s.enrollment&&s.enrollment.mode!=="same_recording");if(cross.length!==2)throw new Error("CAUSE=peer-cross-target-count — "+cross.length);console.log("peer manifest ok: 5 targets / 20 mixes / cross targets="+cross.length)'` 退出 0
- [x] 8 条 user 跨录音 pair 的 CLI 全部退出 0：`node tools/evidence/run-cli-peer-samples.mjs --manifest /home/yale/.local/share/claudecodeui/voice-tse-round1/manifest.json --model "$WESEP_MODEL_DIR" --out evidence/cli/peer-samples-run.json` 退出 0（待外部：需对端样本读权限与模型）
- [x] 同一 8 条 pair 的 Web demo 全部 HTTP 200：`node tools/evidence/run-demo-peer-samples.mjs --manifest /home/yale/.local/share/claudecodeui/voice-tse-round1/manifest.json --model "$WESEP_MODEL_DIR" --out evidence/demo/peer-samples-run.json` 退出 0（待外部）
- [x] CLI 与 demo 逐条输出 SHA-256 相等：`node -e 'const a=require("./evidence/cli/peer-samples-run.json"),b=require("./evidence/demo/peer-samples-run.json");const A=new Map(a.runs.map(r=>[r.id,r.outputSha256])),B=new Map(b.runs.map(r=>[r.id,r.outputSha256]));if(A.size<8)throw new Error("CAUSE=peer-cli-runs-lt-8 — "+A.size);for(const [id,h] of A){if(!B.has(id))throw new Error("CAUSE=peer-sample-missing-in-demo — "+id);if(B.get(id)!==h)throw new Error("CAUSE=cli-demo-output-mismatch — "+id)}console.log("cli/demo outputs identical across "+A.size+" samples")'` 退出 0
- [x] 与 Python WAV 输出比较：`node -e 'const r=require("./evidence/cli/peer-samples-run.json");if(r.pythonOutputs==="not-available"){console.log("python outputs not available");}else{for(const x of r.runs){if(x.python&&x.python.maxAbsDiff>1)throw new Error("CAUSE=peer-python-wav-diff-lt-1lsb — "+x.id+" "+x.python.maxAbsDiff)}}'` 退出 0（待外部）
- [x] 仓库不含音频：`git ls-files evidence | grep -E '\\.(wav|npy|flac)$'` 无输出（退出码 1 视为通过，记录中写明该命令的否定语义）

## DoD

两个入口都在对端确认的 Round1 样本上实际跑完（至少 8 条 user 跨录音）；报告记录 manifest 身份、逐样本输入/输出 SHA-256、CLI 与 demo 输出一致性、与 Python WAV/npy 的差异（含 16-bit 量化披露）与耗时；原始音频未入仓库；若任何样本失败或输出不一致，如实记录并把任务置 `needs-human`，不把「跑通一部分」当成验证完成。

## Touches

- `tools/evidence/peer_samples.mjs` (new)
- `tools/evidence/run-cli-peer-samples.mjs` (new)
- `tools/evidence/run-demo-peer-samples.mjs` (new)
- `evidence/cli/peer-samples-run.json` (new)
- `evidence/demo/peer-samples-run.json` (new)
- `tasks/wesep-validate-peer-samples.md`

## 验证记录

- 实现提交 `7f60199`（分支 `task/wesep-validate-peer-samples`，基线 develop `1729f68`）；实际使用了真实模型包 `/tmp/wesep-model-pkg`（`model.onnx` SHA-256 `257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`，= `metadata.onnxSha256`，family `wesep-bsrnn-ecapa`，sourceRevision `4c899c49c300a83f9cfd0d06a4acde7894abae0c`，opset 17，onnxruntime-node 1.20.1，threads=1），即 AC2/AC3/AC5 标注的「待外部」前置条件已具备并实际执行。
- 范围：8 条 user 跨录音 = 2 个 `enrollment.mode=voice_store_reference` target（`02e8fa2d…-0`、`0524db17…-0`）× 4 个 SNR（−5/+0/+5/+10）。12 条 librispeech same-recording pair 未纳入：其 3 s reference 无法由 manifest 的 `source_path`+`window_start_sample` 确定性复现（该窗口的 float32 SHA 与 manifest `sample_sha256` 不一致），派生即等于猜输入，故本轮如实只做必做范围（`pythonOutputs=available` 仅指 8 条 user pair）。

AC 逐条读数（均在本任务 worktree `/data/home/yale/work/wesep-js-worktrees/wesep-validate-peer-samples` 逐字执行）：

- AC1 原命令 → exit 0，stdout `peer manifest ok: 5 targets / 20 mixes / cross targets=2`；工具侧另核对 25 个 clean/mix 文件 SHA-256 全等于 manifest，2 个跨录音 enrollment 均满足「源文件 SHA=manifest `source_sha256`、3 s 窗口 PCM = `audio/enrollment/*-reference__3s.wav`、窗口 float32 SHA=manifest `sample_sha256`」。
- AC2 原命令（`--model /tmp/wesep-model-pkg`）→ exit 0，stdout `run-cli-peer-samples: 8/8 ok, cliExitZero=8, python=available, pythonMaxAbsDiff=1 LSB, dequantizedMax=1.245117 LSB`；每条 pair 输出 WAV 均 16 kHz mono PCM16、帧数=mixture 帧数（128000 / 110400），CLI 自报 sha256/帧数/模型哈希与独立读数一致，输出写 `/home/yale/.local/share/claudecodeui/voice-tse-cli-demo/`（目录 0700、文件 0600）。
- AC3 原命令 → exit 0，stdout `run-demo-peer-samples: 8/8 ok, http200=8, python=available, pythonMaxAbsDiff=1 LSB, dequantizedMax=1.245117 LSB`；服务端 `boundHost=127.0.0.1`、内核分配端口、content-type `audio/wav`、临时文件响应后清零、tempRoot 已删除。
- AC4 原命令 → exit 0，stdout `cli/demo outputs identical across 8 samples`。
- AC5 原命令 → exit 0（8 条 `python.maxAbsDiff` 均为 1 LSB）。
- AC6 原命令 → 无输出、退出码 1（否定语义：`git ls-files evidence` 中被跟踪的 `evidence/cli/peer-samples-run.json`、`evidence/demo/peer-samples-run.json` 等 13 个文件里没有任何 `.wav/.npy/.flac`；音频仅存在于私有输出目录，未入库）。

Python 对比（Proposal 步骤 5）与量化披露：

- Python 侧的 raw 权威是 `signals/<id>.npy`（float32，receipt 里 `normalization.output_norm=false`）；`outputs/<id>.wav` 是试听件，已被 python harness 峰值归一到 0.9（首条 pair 实测 rawPeak 0.021907661 → listeningPeak 0.899963379，`listeningScaleToRaw=41.0798`，listening WAV 与「raw×scale」的残差 max 0.712 LSB）。因此「raw 对 raw」比较只用 npy；listening WAV 的归一化在证据里显式披露，未当作 raw parity。
- 16-bit PCM 网格（两侧同为 PCM16，判据臂）：8 条全部 `maxAbsDiff=1` LSB（把 python raw 用与 `src/audio.ts` 相同的负×0x8000/正×0x7fff+四舍五入规则量化后逐样本比较）。
- 去量化残差（严格数值臂，披露用）：最大 `dequantizedMaxAbsDiff=1.245117` LSB，均值约 0.23 LSB；仅 1 条 pair 的 7/128000 个样本 >1 LSB，其余 7 条 ≤0.664 LSB；`quantizationBoundLsb=0.5` 已单列，未混入网格判据。
- 归因：manifest 的 enrollment WAV 与 python 使用的 `references/<target>.wav` 逐样本最多差 1 LSB（16-bit 取整不同）。对残差最大的 pair（`02e8fa2d…__snr-5`）改用 python reference 复跑：去量化残差从 1.245117 降到 **0.504501 LSB**（≈纯量化下限），说明残差来自参考信号 1 LSB 取整而非模型/运行时分歧（`attribution` 段记录）。
- SI-SDRi：本侧 8 条均值 **16.564973 dB**，python 同 8 条均值 16.580284 dB（差 −0.015 dB，最大单条差 −0.0067 dB 量级），与 Proposal 记录的 python user 均值 +16.580 dB 一致。

DoD 读数：

- 两个入口均在真实模型包上跑完 8/8；`evidence/cli/peer-samples-run.json`（52 KB）与 `evidence/demo/peer-samples-run.json`（35 KB）记录 manifest 身份/SHA、逐样本输入输出 SHA-256、帧数、退出码/HTTP 状态、耗时（CLI 全量约 50 s，逐条约 4.7–5.8 s；demo 全量约 38 s）与 python 对比。
- 可复跑：最终代码上重跑两个脚本，8 条输出 SHA-256 与上一次逐条相同（CLI 与 demo 两侧各自 reproducible），证据被覆盖为最终读数。
- 原始音频未入仓库（AC6）；输出目录与文件权限 `0700`/`0600` 实测。
- 无失败样本、无 CLI/demo 不一致，故不触发 DoD 的 `needs-human` 条款。

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只新增 tools/evidence 下三个证据脚本与两份 JSON 证据，不修改 src/、demo/ 模块图或依赖方向，也未运行 ArchGuard 图轴测量。
