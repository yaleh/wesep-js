---
id: gap-p0-p3-evidence-runner
title: 固化 P0–P3 目标缺席与重叠评估 evidence runner
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

当前 wesep-js 已有目标存在的 round1 CLI/Python 对拍，但缺少一条仓库内可复跑、分场景的 P0–P3 评估链。将新增 evidence runner，消费仓库外的私有 manifest 与已校验模型，分别执行 C-only（P0）、B-only target-absent（P1）、B→C sequential（P2）和明确标注为 synthetic 的等 RMS simultaneous overlap（P3）。P1 不计算 SI-SDRi，而记录 residual energy、false-keep 和 output/input similarity；P2 记录 B 抑制、C 保留、B/C 分区和 gap/boundary 读数；P3 记录 target SI-SDRi、target retention、interference leakage、polarity，并把 source window、构造方式、模型/输入/参考 SHA 写入 JSON。音频只写到调用方提供的私有目录，仓库只保存脚本、schema/测试和不含音频的可复核 JSON 证据。

## Plan

先把纯指标与 overlap 构造做成无外部依赖的可测试函数，再接入真实 wesep-js CLI 和私有 manifest。runner 必须拒绝缺少 source/reference/model 身份的输入，禁止把 P1 的无目标臂伪装成 SI-SDRi；synthetic overlap 必须在报告中带 `synthetic: true` 和完整缩放规则。最终用一组脱敏 fixture 验证计算逻辑，并在具备私有样本时运行真实 P0–P3，比较两次运行的输入/输出哈希与关键指标。

## AC

- [x] `node --import tsx --test test/target-absent-evidence.test.ts` 退出 0，并覆盖 P1 无目标时不计算 SI-SDRi、P2 分区指标、P3 等 RMS overlap 构造和 polarity 字段。
- [x] `node tools/evidence/run-target-absent.mjs --help` 退出 0，并列出 manifest、model、reference、out 和 audio-dir 参数；缺少必需身份参数时以非零码并输出稳定 `CAUSE=` 原因退出。
- [x] `node tools/evidence/run-target-absent.mjs --manifest "$WESEP_TARGET_ABSENT_MANIFEST" --model "$WESEP_MODEL_DIR" --out evidence/cli/target-absent-evaluation.json --audio-dir "$WESEP_PRIVATE_AUDIO_DIR"` 退出 0，并生成包含 `P0_C_ONLY`、`P1_B_ONLY`、`P2_B_TO_C`、`P3_SYNTHETIC_OVERLAP` 四臂及其模型/输入/参考 SHA 的 JSON（已用私有 manifest 与已校验模型实跑）。
- [x] `node -e 'const r=require("./evidence/cli/target-absent-evaluation.json");for(const k of ["P0_C_ONLY","P1_B_ONLY","P2_B_TO_C","P3_SYNTHETIC_OVERLAP"])if(!r.arms?.[k])throw new Error(k);if(r.arms.P1_B_ONLY.siSdriDb!=null)throw new Error("P1 must not report SI-SDRi");if(r.arms.P1_B_ONLY.falseKeep!==true)throw new Error("P1 falseKeep missing");if(r.arms.P3_SYNTHETIC_OVERLAP.synthetic!==true)throw new Error("P3 must be synthetic")'` 退出 0。
- [x] `npm run typecheck` 退出 0，且 `git ls-files evidence | grep -E '\\.(wav|npy|flac)$'` 无输出（退出码 1 代表通过），证明仓库证据不携带私有音频。

## DoD

真实模型上实际运行过 P0–P3 runner，并留下包含 provenance、分臂指标、构造说明和输出哈希的 JSON；P1 明确以 false-keep/residual energy 验收而非 SI-SDRi，P2 明确记录 B 抑制、C 保留和 boundary/gap 读数，P3 明确区分 synthetic overlap 与 round1 corpus。清理私有音频后，在另一个私有输出目录复跑仍能重现相同的关键指标；仓库中只落地可执行工具、测试和不含音频的证据。

## 执行记录（2026-12-23/24，task branch `task/gap-p0-p3-evidence-runner`）

实现落在四个文件：`tools/evidence/target_absent.mjs`（无外部依赖的纯指标与臂构造）、`tools/evidence/run-target-absent.mjs`（真实 extractor runner）、`test/target-absent-evidence.test.ts`（纯函数单测）、`evidence/cli/target-absent-evaluation.json`（真实运行证据，不含音频）。

- AC1：`node --import tsx --test test/target-absent-evidence.test.ts` ⇒ `tests 6 / pass 6 / fail 0`，覆盖 P1 记录 `siSdriDb: null` 且带 false-keep/residual energy、P2 B/gap/C 分区与 boundary step、P3 等 RMS 构造（含 `synthetic: true`、双 gain、peak ceiling）与 polarity（positive/negative/zero）。
- AC2：`--help` 退出 0 并列出 `--manifest`、`--model`、`--reference`、`--out`、`--audio-dir`。缺参/缺身份实跑读数：缺 `--manifest`/`--model`/`--out`/`--audio-dir` ⇒ `CAUSE=missing-argument` exit 2；manifest 不存在 ⇒ `CAUSE=manifest-missing`；`--reference` 未带 `--reference-sha256` ⇒ `CAUSE=reference-sha-missing`；未知参数 ⇒ `CAUSE=unknown-argument`；audio-dir 落在仓库内 ⇒ `CAUSE=audio-dir-inside-repo`，全部 exit 2。
- AC3：用 `WESEP_TARGET_ABSENT_MANIFEST=/home/yale/.local/share/claudecodeui/voice-tse-round1/manifest.json`、`WESEP_MODEL_DIR=/home/yale/.local/share/wesep-model-release/staging/v1.0.0`、`WESEP_PRIVATE_AUDIO_DIR=<私有目录>` 实跑字面命令，exit 0；生成 JSON 含四臂与模型/输入/参考 SHA。manifest sha256=`e89dff7e648908c69140dbea68e3eeebd2955151d717417a2ed0ac2a0b603b54`（`voice-tse-round1/manifest@1`, status=complete）；模型 family=`wesep-bsrnn-ecapa`、sourceRevision=`4c899c49c300a83f9cfd0d06a4acde7894abae0c`、onnx sha256=`257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`。身份复核：2/2 clean sha、8/8 interferer source sha、2/2 enrollment `sample_sha256` 与 manifest 一致；每条臂输入另有 float32 sha256。
- AC4：字面 `node -e` 检查在最终证据上 exit 0（四臂存在、`P1_B_ONLY.siSdriDb=null`、`P1_B_ONLY.falseKeep=true`、`P3_SYNTHETIC_OVERLAP.synthetic=true`）。
- AC5：`npm run typecheck` exit 0；`git ls-files evidence | grep -E '\\.(wav|npy|flac)$'` 无输出（exit 1）。另按单反斜杠意图口径 `git ls-files evidence | grep -E '\.(wav|npy|flac)$'` 同样 exit 1。
- 真实读数（2 个 cross-recording target，共 20 个 arm sample）：
  - P0_C_ONLY n=2：target SI-SDR mean=23.563 dB，output/input Pearson mean=-0.992，least-squares gain mean=-0.178，polarity 2/2 negative。
  - P1_B_ONLY n=8（全部 target-absent interferer 窗口）：`falseKeep=true`, count=1, rate=0.125，max residual RMS ratio=0.1143（false-kept: `0524db17-…__snr-5`），mean residual ratio=0.01562，mean suppression=-52.152 dB；`siSdriDb` 恒为 null（无目标时不计算 SI-SDRi）。阈值在代码中预注册为 residual ratio ≥ 0.1（约 20 dB 抑制）。
  - P2_B_TO_C n=2：B suppression mean=25.738 dB，C retention Pearson mean=-0.9936、C-region SI-SDR mean=22.724 dB，gap energy fraction mean=6.44e-8，B/gap/C 分区与 B→gap、gap→C boundary step 均逐样本记录。
  - P3_SYNTHETIC_OVERLAP n=8：`synthetic=true` 且 `scalingRule` 写明双 gain/源 RMS/peak-safe level；target SI-SDRi mean=16.440 dB，target retention Pearson mean=-0.9820，interference leakage |cos| mean=0.05549，polarity 8/8 negative。P3 明确不是 round1 corpus（round1 用预注册 SNR，P3 用等 RMS 合成）。
- 复现：第一次运行证据（私有 audio 目录 `voice-tse-p0-p3-evidence`）保存后删除该目录，换到另一个私有目录 `voice-tse-p0-p3-evidence-rerun` 以 `--repeat 2` 复跑；两轮 `float32ShaMatch=true`、`keyMetricsMatch=true`、`mismatches=[]`，且首轮证据与复跑证据的四臂（去掉 `wavFile`/`generatedAt`）逐字节 JSON 相同。音频目录 0700、WAV 0600，仓库内仅有 JSON。
- 范围：仅纳入有独立 enrollment reference WAV 的 2 个 cross-recording target；3 个 same-recording target 被排除并写入 `scope.excluded`（manifest 未发布可独立复现的 reference WAV）。
- 观察：P0/P2/P3 的模型输出与目标均为约 -0.98 Pearson、polarity 全 negative（反相且幅度衰减），这是本轮读数而非任务失败；P1 平均抑制约 52 dB，但 `0524db17 snr-5` 保留了 11.4% RMS，按预注册阈值记为一次 false-keep。
- 预合并扫描：`registry-bare-filename-scan.js --check --root <worktree>` 报 `known-sample supervisor-bus-identity.sh not found ... carrier plugin/scripts/quay-deliver.ts drifted` exit 1；同一命令在未改动的 pristine 主检出上同样 exit 1（该工作区没有 `plugin/`），属非 quay-shaped root 的环境性 known-sample 自检红，不是本 delta 的 bare-pinned 脚本。

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只新增 evidence runner、纯指标测试与不含音频的 JSON 证据，未改动模块分层、包依赖或生产执行路径，没有可读的 L_D/L_G 数值。

## Touches

- `tools/evidence/target_absent.mjs` (new)
- `tools/evidence/run-target-absent.mjs` (new)
- `test/target-absent-evidence.test.ts` (new)
- `evidence/cli/target-absent-evaluation.json` (new)
- `tasks/gap-p0-p3-evidence-runner.md`