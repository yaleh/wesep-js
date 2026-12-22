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

- [ ] manifest 身份与结构：`node -e 'const fs=require("fs"),cp=require("node:child_process");const p="/home/yale/.local/share/claudecodeui/voice-tse-round1/manifest.json";const sha=cp.execFileSync("sha256sum",[p],{encoding:"utf8"}).split(/\s+/)[0];if(sha!=="e89dff7e648908c69140dbea68e3eeebd2955151d717417a2ed0ac2a0b603b54")throw new Error("CAUSE=peer-manifest-sha-mismatch — "+sha);const m=JSON.parse(fs.readFileSync(p,"utf8"));if(m.samples.length!==5)throw new Error("CAUSE=peer-target-count — "+m.samples.length);const mixes=m.samples.reduce((a,s)=>a+(s.mixtures||[]).length,0);if(mixes!==20)throw new Error("CAUSE=peer-mix-count — "+mixes);const cross=m.samples.filter(s=>s.enrollment&&s.enrollment.mode!=="same_recording");if(cross.length!==2)throw new Error("CAUSE=peer-cross-target-count — "+cross.length);console.log("peer manifest ok: 5 targets / 20 mixes / cross targets="+cross.length)'` 退出 0
- [ ] 8 条 user 跨录音 pair 的 CLI 全部退出 0：`node tools/evidence/run-cli-peer-samples.mjs --manifest /home/yale/.local/share/claudecodeui/voice-tse-round1/manifest.json --model "$WESEP_MODEL_DIR" --out evidence/cli/peer-samples-run.json` 退出 0（待外部：需对端样本读权限与模型）
- [ ] 同一 8 条 pair 的 Web demo 全部 HTTP 200：`node tools/evidence/run-demo-peer-samples.mjs --manifest /home/yale/.local/share/claudecodeui/voice-tse-round1/manifest.json --model "$WESEP_MODEL_DIR" --out evidence/demo/peer-samples-run.json` 退出 0（待外部）
- [ ] CLI 与 demo 逐条输出 SHA-256 相等：`node -e 'const a=require("./evidence/cli/peer-samples-run.json"),b=require("./evidence/demo/peer-samples-run.json");const A=new Map(a.runs.map(r=>[r.id,r.outputSha256])),B=new Map(b.runs.map(r=>[r.id,r.outputSha256]));if(A.size<8)throw new Error("CAUSE=peer-cli-runs-lt-8 — "+A.size);for(const [id,h] of A){if(!B.has(id))throw new Error("CAUSE=peer-sample-missing-in-demo — "+id);if(B.get(id)!==h)throw new Error("CAUSE=cli-demo-output-mismatch — "+id)}console.log("cli/demo outputs identical across "+A.size+" samples")'` 退出 0
- [ ] 与 Python WAV 输出比较：`node -e 'const r=require("./evidence/cli/peer-samples-run.json");if(r.pythonOutputs==="not-available"){console.log("python outputs not available");}else{for(const x of r.runs){if(x.python&&x.python.maxAbsDiff>1)throw new Error("CAUSE=peer-python-wav-diff-lt-1lsb — "+x.id+" "+x.python.maxAbsDiff)}}'` 退出 0（待外部）
- [ ] 仓库不含音频：`git ls-files evidence | grep -E '\\.(wav|npy|flac)$'` 无输出（退出码 1 视为通过，记录中写明该命令的否定语义）

## DoD

两个入口都在对端确认的 Round1 样本上实际跑完（至少 8 条 user 跨录音）；报告记录 manifest 身份、逐样本输入/输出 SHA-256、CLI 与 demo 输出一致性、与 Python WAV/npy 的差异（含 16-bit 量化披露）与耗时；原始音频未入仓库；若任何样本失败或输出不一致，如实记录并把任务置 `needs-human`，不把「跑通一部分」当成验证完成。

## Touches

- `tools/evidence/peer_samples.mjs` (new)
- `tools/evidence/run-cli-peer-samples.mjs` (new)
- `tools/evidence/run-demo-peer-samples.mjs` (new)
- `evidence/cli/peer-samples-run.json` (new)
- `evidence/demo/peer-samples-run.json` (new)
- `tasks/wesep-validate-peer-samples.md`
