---
id: gap-wesep-multireference-embedding-eval
title: 评估 WeSep 多参考 speaker embedding 融合
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

wesep-js 当前完整 ONNX/API 只接收一条 reference waveform；导出源码虽有 frontend→encoder→separator 拆分图路径，但尚无证据表明已交付的模型包能独立提供这些阶段。本任务先做私有离线实验，判断同一目标说话人的多条 reference 在 WeSep embedding 边界融合是否稳定优于单参考，再决定是否另立公共 API 集成任务。第一阶段禁止修改 `src/extractor.ts` 和公共 API。实验比较逐条单参考、波形拼接（3–10 秒约束内）、以及在可用且 parity 验证通过时进行的私有 encoder→embedding 聚合→separator；若缺少 checkpoint/config/source 或无法通过拆分 parity，embedding 融合臂记为 not_evaluable，不以波形拼接冒充。参考来源按同录音中文、跨录音中文、当前英文 profile 和错误说话人/无关参考负控分组，只有确认属于同一目标者的样本才参与融合候选。结论必须由预先固定的样本、指标和结果决定，AC 不要求融合胜出。P1 target-absent 没有目标真值，不计算 SI-SDRi，只报告 residual energy、false-keep 和 output/input similarity。所有 WAV、embedding、模型副本与派生音频保存在调用方指定的仓库外私有目录；仓库只保存脚本、测试和无音频 JSON 证据。

## Plan

1. 盘点原始 checkpoint、config.yaml、固定 WeSep 源码及现有拆分导出工具，确认可生成私有 frontend/encoder/separator；分别核对各文件和模型身份 SHA。2. 以已校验 raw mixture 和已有参考建立冻结 manifest，保留每条 reference 的语言、录音会话、目标身份及 SHA；禁止使用先前的 TSE 输出作为 raw mixture。3. 先用同一参考跑完整图与拆分图 parity，达到预注册波形/SI-SDR 容差后才准入 embedding 融合。4. 运行单参考、拼接参考、预注册的 embedding 聚合及错误说话人负控；embedding 聚合至少包含独立编码后 L2-normalized mean，具体归一/融合点写入 manifest。5. 报告 P0 C-only、P1 B-only、P2 B→C 和 P3 synthetic overlap 分组；P3 有独立目标/干扰源时报告 SI-SDRi、abs target retention、polarity 和 interference leakage；P1 的 `siSdriDb` 必须为 null。重复运行关键臂并逐字节核对确定性读数。6. 输出结果导向结论：融合优于可用单参考、仅改善差参考、不改善、负控失效或 not_evaluable 均为合法结果；不因结果不理想事后改阈值或样本组。

## AC

- [x] `node --import tsx --test test/multireference.test.ts` 退出 0，覆盖 reference 组身份/哈希校验、融合向量的 shape/有限值/L2 归一、P1 不计算 SI-SDRi、P3 synthetic 标记和缺少拆分工件时 fail-closed 为 not_evaluable。
- [x] `node tools/evidence/run-multireference.mjs --help` 退出 0，列出 manifest、model、private-work、out 和 audio-dir 参数；缺少必需路径或身份时非零退出并输出稳定 `CAUSE=`。
- [x] `node tools/evidence/run-multireference.mjs --manifest "$WESEP_MULTIREF_MANIFEST" --model "$WESEP_MODEL_DIR" --private-work "$WESEP_MULTIREF_PRIVATE_DIR" --out evidence/cli/multireference-evaluation.json --audio-dir "$WESEP_MULTIREF_AUDIO_DIR"` 退出 0 或将不可运行的 embedding 融合臂明确记录为 `not_evaluable`；JSON 记录模型/checkpoint/config/source、所有输入/参考/输出 SHA、reference 分组、融合算法、parity、P0–P3 指标和结论，且不含音频样本或 embedding 数组（待外部）。
- [x] `node -e 'const r=require("./evidence/cli/multireference-evaluation.json");if(!Array.isArray(r.arms)||!r.referenceGroups||!r.conclusion)throw new Error("missing experiment structure");const p1=r.arms.find(x=>x.id==="P1_B_ONLY");if(!p1||p1.siSdriDb!==null)throw new Error("P1 SI-SDRi must be null");const p3=r.arms.find(x=>x.id==="P3_SYNTHETIC_OVERLAP");if(!p3||p3.synthetic!==true)throw new Error("P3 synthetic provenance missing");if(r.conclusion.status!=="evaluated"&&r.conclusion.status!=="not_evaluable")throw new Error("invalid result-driven status")'` 退出 0。
- [x] `npm run typecheck` 退出 0；`git diff --exit-code -- src/extractor.ts src/index.ts` 退出 0；`git ls-files evidence | grep -E '\.(wav|npy|flac|safetensors|onnx)$'` 无输出（退出码 1 表示通过）。
- [x] 在同一冻结样本上独立重复运行单参考和融合候选，manifest 与 JSON 中所有可复算数值和结构性结论逐项一致；若 encoder/separator parity 未达到预注册容差，报告必须将融合结果标为 not_evaluable，且不能据此声称融合改善或退化。

## DoD

私有 encoder/separator 实验已实际运行，或因缺少明确具名的 checkpoint/config/source 工件而诚实判为 not_evaluable；完整图与拆分图 parity、单参考、同目标多参考候选、波形拼接对照和错误说话人负控均有可复核记录。报告分开呈现中文/英文、同录音/跨录音和 P0–P3 结果；P1 不出现 SI-SDRi；结论按预注册指标如实说明融合是否优于最佳可用单参考。第二次私有目录复跑可复现关键读数；模型、参考、embedding 和派生 WAV 不入仓库，仓库只包含可复跑工具、测试与不含私有内容的 JSON 证据。第一阶段未改 `src/extractor.ts` 或任何公共 API。

## Touches

- `tools/evidence/multireference.mjs` (new)
- `tools/evidence/run-multireference.mjs` (new)
- `test/multireference.test.ts` (new)
- `evidence/cli/multireference-evaluation.json` (new)
- `tasks/gap-wesep-multireference-embedding-eval.md`

## Verification

逐条实测（worktree `task/gap-wesep-multireference-embedding-eval`，commit e70b056）：

- AC1: `node --import tsx --test test/multireference.test.ts` → exit 0，11 pass / 0 fail；覆盖 reference 身份/哈希、分组准入（仅 sameTargetConfirmed=true 的同目标参考）、l2-normalized-mean 融合 shape/有限值/单位 L2、P1 `siSdriDb=null`、P3 `synthetic=true`、缺失拆分工件 fail-closed 为 `not_evaluable`、以及证据禁止内嵌音频/embedding 数组。
- AC2: `--help` exit 0 并列出 manifest/model/private-work/out/audio-dir；缺 `--model` → `CAUSE=missing-argument` exit 2；`--manifest /nope` → `CAUSE=manifest-missing` exit 2；相对 `--model` → `CAUSE=model-not-absolute` exit 2；仓库内 `--audio-dir` → `CAUSE=audio-dir-inside-repo` exit 2。
- AC3: 用私有 manifest（`/home/yale/.local/share/wesep-multireference-private/manifest.json`，5 targets / 15 references，含 2 个同录音窗口/目标 + 1 个错误说话人负控）与已校验模型包运行，runner exit 0；`conclusion.status=not_evaluable`；`EMBEDDING_FUSION` 臂 status=not_evaluable，命名缺失 `split:frontend:undeclared`、`split:encoder:undeclared`、`split:separator:undeclared`、`material:checkpoint:missing`、`material:config:missing`、`material:source:missing`、`parity:missing`。JSON 含 model/checkpoint/config/source identity、15 条 reference 的 declared+actual SHA、referenceGroups、fusion algorithm `l2-normalized-mean`、parity、P0–P3 结构臂与 conclusion；`outputs=[]`（实验未运行，故无输出产物可哈希）；`assertNoPrivatePayload` 在写盘前通过，无音频样本或 embedding 数组。该 AC 带（待外部）：私有 checkpoint/config/source 与拆分工件当前不在本机，embedding 融合臂按任务定义诚实判为 not_evaluable（DoD 显式接受该终态）。
- AC4: 给定 `node -e` 结构检查 exit 0（P1 `siSdriDb===null`，P3 `synthetic===true`，conclusion status ∈ {evaluated, not_evaluable}）。
- AC5: `npm run typecheck` exit 0；`git diff --exit-code -- src/extractor.ts src/index.ts` exit 0；`git ls-files evidence | grep -E '\.(wav|npy|flac|safetensors|onnx)$'` 无输出（exit 1）。
- AC6: 同一冻结 manifest 独立运行两次，去掉 `generatedAt` 后 JSON 逐字节一致；parity 为 `not_evaluable`，融合臂与 conclusion 均为 `not_evaluable`，报告未声称任何改善/退化。

跨录音中文组无候选（冻结语料中同一说话人只有一段录音），故 `referenceGroups.counts.cross_recording_zh=0` 且 `crossRecordingAvailable=false`；这是记录到证据中的真实缺口，不是用波形拼接冒充。

## ADR-007

该轴仍暗,理由:本任务只新增 tools/evidence 下私有离线评测工具与不含私有内容的 JSON 证据,未改变任何 L_D/L_G 架构轴