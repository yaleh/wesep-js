---
id: gap-ac002-consumer-dry-run-ranking-stable
title: AC-002 消费方 dry run：8 条跨录音参考上 ONNX 与 Python 模型排序不变（产出
  evidence/parity/consumer-dry-run.json）
status: todo
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-002
---
## Proposal

**问题（立案当轮实测）**：`goals/AC-002-消费方-dry-run-不改变模型排序-8-条跨录音参考.md`（status=active、goal=GOAL-001）的判据现为 fail（exit 1，`CAUSE=dryrun-artifact-unreadable`）——`evidence/parity/consumer-dry-run.json` 不存在。当前 task store 只有 `gap-six-fail-closed-error-classes`（goal_ac=AC-003），没有任何任务以顶层 `goal_ac: AC-002` 认领本 AC，故本 AC 结构性空洞：没有 todo/ready/needs-human 任务推进它。

**判据正本（直接引用，勿转述）**：AC-002 的 `criterion`（见 `goals/AC-002-*.md`）。它读两个 artifact：`evidence/parity/parity-criteria.json`（AC-001 的预注册产物，提供 `thresholds.sisdrDelta` 与 `sampleSetId`）与 `evidence/parity/consumer-dry-run.json`（本任务产物，须含 `referenceSamples` 为整数且 >=8、`crossRecording===true`、`orderChanged===false`、`|sisdrDelta|<=thresholds.sisdrDelta`、`sampleSetId` 与 criteria 一致）。

**语义前提（docs/PLAN.md §6 第 6 步）**：消费方在替换 Python sidecar 之前，必须用本库 ONNX 输出与 Python 输出在同一批冻结样本（含消费方 8 条跨录音参考）上分别计算 SI-SDRi / retention / leakage，确认 ONNX 不改变模型排序、SI-SDR 差在预注册阈值内。本 AC 就是这条替换前置条件。

**做法（单叶、可独立验收）**：

- 新增 `tools/parity/consumer-dry-run.mjs`：读 `evidence/parity/parity-criteria.json`（缺 `thresholds`/`sampleSetId` 即 fail-closed），读冻结样本 manifest（路径由 `WESEP_FROZEN_SAMPLES` 环境变量注入；每条含 mixture、跨录音 reference、Python 输出、ONNX 输出），逐条算 SI-SDRi，聚合 `sisdrDelta = max_i |sisdr_onnx_i - sisdr_python_i|`，判定 `orderChanged`（ONNX 与 Python 的样本 SI-SDRi 排序是否翻转），原子写出 `evidence/parity/consumer-dry-run.json`（含 referenceSamples、crossRecording、orderChanged、sisdrDelta、sampleSetId 与逐条明细）。
- 新增合成跨录音 fixture `tools/parity/fixtures/cross-recording-samples.json`（>=8 条，确定性、可复核），每条 mixture 与 reference 来自不同合成录音，带 Python/ONNX 两路输出，覆盖正臂。
- 新增 `tools/parity/consumer-dry-run.test.mjs`：负控五件套——排序翻转 ⇒ `CAUSE=model-order-changed`；sisdrDelta 超阈值 ⇒ `CAUSE=sisdr-delta-over-threshold`；sampleSetId 不符 ⇒ `CAUSE=sample-set-mismatch`；`referenceSamples<8` ⇒ `CAUSE=consumer-samples-missing`；`crossRecording!==true` ⇒ `CAUSE=not-cross-recording`。证明 AC-002 判据可失败、非恒真。
- 真实产物：在消费方私有冻结样本集（`WESEP_FROZEN_SAMPLES` 注入；PLAN §6 声明真实语音样本不入仓库）上跑出 `evidence/parity/consumer-dry-run.json`——该行只能由人提供私有冻结样本集后跑出（待外部）。

非目标：不做 ONNX 导出、不重实现 Python 推理、不改 AC-001 的 `parity-criteria.json`（只读）、不联网、不把真实语音样本入仓库。

<!-- dedup-ref -->
**去重 / 粒度**：store 只有 `gap-six-fail-closed-error-classes`（goal_ac=AC-003，Touches 为 src/、test/、package.json），与本任务 Touches（tools/parity/、evidence/parity/）不重叠；`task-granularity-advice.js` 返回 `peers: []`、`mentions: []`。无同机制任务，none found。

## AC

- [ ] `tools/parity/consumer-dry-run.mjs` 在合成跨录音 fixture 上运行，原子写出 `evidence/parity/consumer-dry-run.json`，字段齐全（`referenceSamples` 为整数且 >=8、`crossRecording===true`、`orderChanged===false`、`sisdrDelta` 为有限数、`sampleSetId` 为字符串）。
- [ ] 合成 fixture `tools/parity/fixtures/cross-recording-samples.json` 含 >=8 条样本，每条 mixture 与 reference 来自不同合成录音（`crossRecording` 声明为真），且带 Python/ONNX 两路输出。
- [ ] 负控 A（排序翻转）：篡改某样本 ONNX SI-SDRi 使排序翻转 ⇒ AC-002 判据以非 0 退出且 stderr 含 `CAUSE=model-order-changed`。
- [ ] 负控 B（差超阈值）：令 `sisdrDelta` 超 `thresholds.sisdrDelta` ⇒ 判据非 0 且含 `CAUSE=sisdr-delta-over-threshold`。
- [ ] 负控 C（样本集不符）：令 artifact 的 `sampleSetId` 与 criteria 不同 ⇒ 判据非 0 且含 `CAUSE=sample-set-mismatch`。
- [ ] 负控 D（样本不足 / 非跨录音）：`referenceSamples<8` ⇒ `CAUSE=consumer-samples-missing`；`crossRecording!==true` ⇒ `CAUSE=not-cross-recording`。
- [ ] `node --test tools/parity/consumer-dry-run.test.mjs` 退出码 0，输出含 `# pass` 且计数 >=5、`# fail 0`。
- [ ] 真实冻结样本集（消费方 8 条跨录音参考，`WESEP_FROZEN_SAMPLES` 注入）上跑出的 `evidence/parity/consumer-dry-run.json` —— **该行只能由人提供私有冻结样本集后跑出（待外部）**
- [ ] AC-002 判据原样 `node -e '…'` 退出码 0 —— **依赖上一行（待外部）**

## DoD

- [ ] 任务分支 worktree 中真实执行 `node --test tools/parity/consumer-dry-run.test.mjs`，贴出 pass/fail 与 exit 0；不是只靠 `task check` 或计划声明。
- [ ] `git ls-files` 含 `tools/parity/consumer-dry-run.mjs`、`tools/parity/consumer-dry-run.test.mjs`、`tools/parity/fixtures/cross-recording-samples.json`，且全部已提交（fresh worktree 可复跑）。
- [ ] 判据可失败（负控全绿）：五条负控各自触发对应 `CAUSE=` 且判据非 0——证明 AC-002 判据测的是真条件，不是恒真。
- [ ] 成功路径由机制确认：合成 fixture 上 harness 产出的 artifact 通过 AC-002 判据（exit 0）——证明「跨录音参考 + 排序不变 + delta 在阈值内」这条语义链真的被跑通。
- [ ] 真实私有冻结样本集上的 dry run 由人提供样本后跑出，artifact 的 `sampleSetId` 与 `parity-criteria.json` 一致（待外部；未跑出前本任务保持 ready/needs-human，不勾 done）。

## Touches

- tools/parity/consumer-dry-run.mjs (new)
- tools/parity/consumer-dry-run.test.mjs (new)
- tools/parity/fixtures/cross-recording-samples.json (new)
- evidence/parity/consumer-dry-run.json (new)
- tasks/gap-ac002-consumer-dry-run-ranking-stable.md