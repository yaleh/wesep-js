---
id: wesep-validate-peer-samples
title: 用对端确认的音频样本验证 CLI 与 Web demo（输出一致性 + 可选 Python 对比）
status: todo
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

在 `wesep-cli-tse` 与 `wesep-demo-web-node` 落地后，用消费方（sherpa-onnx 声纹注册与语音输入集成 会话）**已确认可用**的音频样本，对两个入口做同批端到端验证：

1. 从 `WESEP_PEER_SAMPLES` 指向的 manifest 读取样本根、样本集 SHA-256、每条 mixture/reference 的路径、时长、跨录音标记与（可选的）Python 输出路径；
2. CLI：对每条样本执行 `node --import tsx src/cli.ts extract --model ... --mixture ... --reference ... --out ... --json`，记录输入/输出 SHA-256、输出帧数/时长、退出码与耗时到 `evidence/cli/peer-samples-run.json`；
3. Web demo：对同一批样本调用 `POST /api/extract`，记录 HTTP 状态、content-type、输出 SHA-256/帧数与耗时到 `evidence/demo/peer-samples-run.json`；
4. **同一输入下 CLI 与 web demo 的输出 SHA-256 必须逐条相等**——若不等，记录差异并视为失败（同一库、同一 runtime，不应出现两套数值）；
5. 若 manifest 提供 Python/sidecar 输出，按 `evidence/parity/parity-criteria.json` 的阈值计算 `maxAbsDiff`/`meanAbsDiff`/SI-SDR 差；未提供则如实记录 `referenceOutputs: "not-provided"`，不得声称与 Python parity；
6. 原始音频不入仓库：`evidence/` 只提交 JSON 报告与哈希，不复制 wav/npy。

## 已知候选样本（来自我方 A4 证据，待对端确认同一批）

- 样本根：`/data/home/yale/.local/share/wesep-js-parity/consumer-dryrun-v1`
- 8 条，mixture 8 s / 6.9 s，reference 3 s，16 kHz mono 16-bit；`referenceMode=voice_store_reference`，`cross_recording`。
- 每条带 `python/<id>.npy`（消费方 sidecar 输出，`output_norm=false`）与 `pythonMetrics`。
- provenance：`/home/yale/.local/share/claudecodeui/voice-tse-model-compare/same-corpus-v1`（runId `same-corpus-v1`，contract SHA `3453…`）。
- 我方 A4 已在该集上完成 Python vs ONNX dry run：8/8 跨录音，平均 SI-SDRi 16.58 dB（13.17–22.26），sisdrDelta 均值 0，retention/leakage delta ≈0，`orderChanged=false`。
- 本任务要补的是 CLI 与 Web demo 的端到端（含两者输出逐样本 SHA 相等），不是重复 parity。

## AC

- [ ] manifest 可读且身份可核对：`node -e 'const fs=require("fs");const p=process.env.WESEP_PEER_SAMPLES;if(!p)throw new Error("CAUSE=peer-samples-not-provided — WESEP_PEER_SAMPLES 未设置");const m=JSON.parse(fs.readFileSync(p,"utf8"));if(!m.samples||!m.samples.length)throw new Error("CAUSE=peer-manifest-empty — manifest 无 samples");if(m.crossRecordingCount<8)throw new Error("CAUSE=peer-cross-recording-lt-8 — 实际 "+m.crossRecordingCount);console.log("peer manifest ok: samples="+m.samples.length+" sha="+m.manifestSha256)'` 退出 0（待外部：需对端 manifest）
- [ ] CLI 在 ≥8 条跨录音样本上全部退出 0：`node tools/evidence/run-cli-peer-samples.mjs --manifest "$WESEP_PEER_SAMPLES" --model "$WESEP_MODEL_DIR" --out evidence/cli/peer-samples-run.json` 退出 0（待外部：需对端样本与模型）
- [ ] Web demo 在同一批样本上全部 HTTP 200：`node tools/evidence/run-demo-peer-samples.mjs --manifest "$WESEP_PEER_SAMPLES" --model "$WESEP_MODEL_DIR" --out evidence/demo/peer-samples-run.json` 退出 0（待外部）
- [ ] CLI 与 web demo 逐条输出 SHA-256 相等：`node -e 'const a=require("./evidence/cli/peer-samples-run.json"),b=require("./evidence/demo/peer-samples-run.json");const A=new Map(a.runs.map(r=>[r.id,r.outputSha256])),B=new Map(b.runs.map(r=>[r.id,r.outputSha256]));for(const [id,h] of A){if(!B.has(id))throw new Error("CAUSE=peer-sample-missing-in-demo — "+id);if(B.get(id)!==h)throw new Error("CAUSE=cli-demo-output-mismatch — "+id+": "+h+" vs "+B.get(id))}console.log("cli/demo outputs identical across "+A.size+" samples")'` 退出 0
- [ ] 若 manifest 提供 Python 输出：所有样本 `maxAbsDiff<=criteria.thresholds.maxAbsDiff` 且 `|sisdrDelta|<=criteria.thresholds.sisdrDelta`；若未提供，证据 JSON 明确 `referenceOutputs: "not-provided"`（机械：`node -e 'const r=require("./evidence/cli/peer-samples-run.json");if(r.referenceOutputs==="not-provided"){console.log("python outputs not provided");}else if(!r.comparison||r.comparison.maxAbsDiff===undefined){throw new Error("CAUSE=peer-comparison-missing")}'`）
- [ ] 仓库不含原始音频：`git ls-files evidence | grep -E '\\.(wav|npy|flac)$'` 无输出（退出码 1 视为通过，需在记录中说明该命令的否定语义）

## DoD

两个入口都在对端确认的样本上实际跑完；报告记录 manifest 身份、逐样本输入/输出 SHA-256、CLI 与 demo 输出一致性、可选的 Python 对比与耗时；原始音频未入仓库；若任何样本失败或输出不一致，如实记录并把任务置 `needs-human`，不把「跑通一部分」当成验证完成。

## Touches

- `tools/evidence/run-cli-peer-samples.mjs`
- `tools/evidence/run-demo-peer-samples.mjs`
- `evidence/cli/peer-samples-run.json`
- `evidence/demo/peer-samples-run.json`
- `tasks/wesep-validate-peer-samples.md`
