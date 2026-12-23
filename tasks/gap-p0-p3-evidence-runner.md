---
id: gap-p0-p3-evidence-runner
title: 固化 P0–P3 目标缺席与重叠评估 evidence runner
status: todo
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

- [ ] `node --import tsx --test test/target-absent-evidence.test.ts` 退出 0，并覆盖 P1 无目标时不计算 SI-SDRi、P2 分区指标、P3 等 RMS overlap 构造和 polarity 字段。
- [ ] `node tools/evidence/run-target-absent.mjs --help` 退出 0，并列出 manifest、model、reference、out 和 audio-dir 参数；缺少必需身份参数时以非零码并输出稳定 `CAUSE=` 原因退出。
- [ ] `node tools/evidence/run-target-absent.mjs --manifest "$WESEP_TARGET_ABSENT_MANIFEST" --model "$WESEP_MODEL_DIR" --out evidence/cli/target-absent-evaluation.json --audio-dir "$WESEP_PRIVATE_AUDIO_DIR"` 退出 0，并生成包含 `P0_C_ONLY`、`P1_B_ONLY`、`P2_B_TO_C`、`P3_SYNTHETIC_OVERLAP` 四臂及其模型/输入/参考 SHA 的 JSON（待外部）。
- [ ] `node -e 'const r=require("./evidence/cli/target-absent-evaluation.json");for(const k of ["P0_C_ONLY","P1_B_ONLY","P2_B_TO_C","P3_SYNTHETIC_OVERLAP"])if(!r.arms?.[k])throw new Error(k);if(r.arms.P1_B_ONLY.siSdriDb!=null)throw new Error("P1 must not report SI-SDRi");if(r.arms.P1_B_ONLY.falseKeep!==true)throw new Error("P1 falseKeep missing");if(r.arms.P3_SYNTHETIC_OVERLAP.synthetic!==true)throw new Error("P3 must be synthetic")'` 退出 0。
- [ ] `npm run typecheck` 退出 0，且 `git ls-files evidence | grep -E '\\.(wav|npy|flac)$'` 无输出（退出码 1 代表通过），证明仓库证据不携带私有音频。

## DoD

真实模型上实际运行过 P0–P3 runner，并留下包含 provenance、分臂指标、构造说明和输出哈希的 JSON；P1 明确以 false-keep/residual energy 验收而非 SI-SDRi，P2 明确记录 B 抑制、C 保留和 boundary/gap 读数，P3 明确区分 synthetic overlap 与 round1 corpus。清理私有音频后，在另一个私有输出目录复跑仍能重现相同的关键指标；仓库中只落地可执行工具、测试和不含音频的证据。

## Touches

- `tools/evidence/target_absent.mjs` (new)
- `tools/evidence/run-target-absent.mjs` (new)
- `test/target-absent-evidence.test.ts` (new)
- `evidence/cli/target-absent-evaluation.json` (new)
- `tasks/gap-p0-p3-evidence-runner.md` (new)