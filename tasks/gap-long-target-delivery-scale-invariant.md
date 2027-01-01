---
id: gap-long-target-delivery-scale-invariant
title: 长目标交付改尺度无关判据：固定 0.01 RMS 阈值把 WeSep 的 0.18× 输出增益误判成丢 85% 目标
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`gap-long-continuous-target-delivery-probe`（done, 7/7）的交付判据是**固定阈值 20 ms 帧 RMS ≥ 0.01**，而 WeSep 的输出电平恒为输入的约 **0.18×**（−14.5 dB，pilot 上成对输入/输出实测：`source-window-source-2` 0.211→0.0387、`overlap-snr--5` 0.060→0.0110）。因此凡走 TSE 的样本大面积跌破固定阈值，报告出的 B0 交付率（13.3% / 16.5% / 27.0%）是**输出增益约定的产物，不是质量结论**；B2 走直通（比值 1.000）所以看起来高。

这与 `gap-cascade-metric-corrections` 修掉的 retention 尺度敏感性是同一类缺陷，但该任务没有覆盖本探针的交付判据。

本任务**不重跑推理**：既有的 343 个 block WAV（195 MB，已复制到本仓库 `.quay/long-target-outputs/`，随报告以 SHA-256 绑定）足以离线重算。任务只替换判据并**并列保留旧读数**。

## Plan

1. 红先行 `test/long-target-scale-invariant.test.ts`，五个具名子测：(a) 常数增益不变——把整条输出乘以任意正标量，`inputReferencedSurvival` 不变；(b) 真实丢失敏感——把一半目标帧置零，该指标按比例下降；(c) `gainNormalizedDelivery` 对常数增益不变；(d) 输入目标帧本身低于 0.01 的不得计入分母（与旧口径的可比性说明）；(e) 两套判据在合成 fixture 上给出一致方向、且旧口径在新测试里必须复现报告里的旧值。
2. 新增只读模块 + 新 runner 入口，从既有 block WAV 与 placement 标签重算两条判据：
   - **主判据 `inputReferencedSurvival`**：目标帧内 `outputRms / inputRms ≥ 0.5` 且 `inputRms ≥ 0.01` 的帧占比——按构造尺度不变。
   - **次判据 `gainNormalizedDelivery`**：按该臂的中位增益归一化后再套原 0.01 阈值。
3. 报告同表并列**旧判据（固定阈值）**读数，并显式标注其为增益伪影；分桶沿用 `≥20 s`(n=2) / `8–12 s`(n=4) / `<8 s`(n=10)，每桶写 n，`n<3` 不得单独推断。
4. 新增 checker：拒绝不含旧判据对照列的报告、拒绝把两套判据合并成单值的报告、拒绝被篡改的归一化增益（把某条臂的增益改成 1.0 去抹平差异）。
5. ⚠️ **不得修改任何钉住文件**（`codeBindings()` 的 18 文件 + reader map 的 20 文件），也不得修改已 done 任务及其报告字节；实现全部落新增文件。

## Acceptance Criteria

- [x] `node --import tsx --test test/long-target-scale-invariant.test.ts` 退出 0，五个具名子测实际执行、0 skip。
- [x] 重算命令退出 0，写出 `evidence/cascade/long-target-delivery-scale-invariant.json`，并断言 `newInferenceCalls = 0`（只读既有 block WAV）。
- [x] 报告逐条复现旧判据读数（B0 13.3% / 16.5% / 27.0%；B2 83.4% / 85.6% / 85.5%，容差 ±0.5 个百分点），并并列给出新判据的 B0 / B2 读数；三档分桶的 n 与 `populationInferenceAllowed=false` 齐备。
- [x] 报告给出每条臂的实测增益（中位 `outputRms/inputRms`），B0 应落在 0.15–0.22、B2 应落在 0.95–1.05（容差外即 fail，防止把增益换算错）。
- [x] `node tools/experiments/cascade/check-long-target-scale-invariant.mjs --report evidence/cascade/long-target-delivery-scale-invariant.json` 退出 0；把 B0 增益改为 1.0、或删掉旧判据对照列的 fixture 必须非零拒绝。
- [x] `node --import tsx --test --test-name-pattern='scope-and-privacy' test/long-target-scale-invariant.test.ts` 退出 0；仓内无音频/嵌入/逐帧分数/私有绝对路径。
- [x] `npm run typecheck` 退出 0；`evidence/cascade/long-target-probe.json` 与 `long-target-probe` 任务正文字节 SHA-256 前后不变。

## DoD

新报告合入 develop，且**明确回答**：按尺度无关判据，B0 与 B2 在长连续目标上的交付率各是多少（给读数）；若 B0 的差距在归一化后基本消失，报告须写明"旧读数是增益伪影"；若归一化后 B0 仍然明显偏低，报告须给出 VAD 覆盖率与 TSE 增益之外的解释证据。两种结果都必须保留旧判据对照，不得只留新值。

## Touches

- `tools/experiments/cascade/long-target-scale-invariant.mjs` (new)
- `tools/experiments/cascade/run-long-target-scale-invariant.mjs` (new)
- `tools/experiments/cascade/check-long-target-scale-invariant.mjs` (new)
- `test/long-target-scale-invariant.test.ts` (new)
- `docs/experiments/long-target-scale-invariant.md` (new)
- `evidence/cascade/long-target-delivery-scale-invariant.json` (new)
- `tasks/gap-long-target-delivery-scale-invariant.md`

## Verification

实现提交 `9e1efca`。以下为 assigned implementation worker 实测并由协调者转交的证据，详见 `docs/experiments/long-target-scale-invariant.md`；本次 ABI 记录者只读核对该文档，未自行重跑测试。仅勾 AC2、AC3、AC4、AC5、AC7；AC1、AC6 保持未勾，原 Proposal/Plan/AC 措辞/DoD/Touches 未改，不声称完成或合入。

- 只读 runner `node tools/experiments/cascade/run-long-target-scale-invariant.mjs` exit 0，写出 `evidence/cascade/long-target-delivery-scale-invariant.json`：`status=blocked-contract`、`newInferenceCalls=0`、`taskAcceptance=false`。
- AC5 原样 checker 命令 exit 0，模式 `raw-cache-rederivation`，显式 `taskAcceptance=false`；这是阻塞报告的数值复算通过，不是任务验收通过。CLI 负控：B0 gain 改成 1.0 或 0.2、删除旧判据列、合并两套指标列、把 status 改成 complete、缺失 cache，均 exit 1 拒绝。
- 全部 32 条 per-file/arm 旧读数与 6 条分组旧读数精确复现。各桶 n=2/4/10，均 `populationInferenceAllowed=false`，n=2 不作独立总体推断。以下均为百分比，两套新指标分列保留；literal primary 不是尺度无关判据。

| Bucket | n | Old B0 / B2 (%) | Literal primary B0 / B2 (%) — NOT invariant | Secondary normalized B0 / B2 (%) |
| --- | ---: | --- | --- | --- |
| ≥20 s | 2 | 16.452442 / 85.604113 | 0 / 84.943077 | 85.934631 / 85.604113 |
| 8–12 s | 4 | 13.286250 / 83.359082 | 0 / 83.337012 | 64.820128 / 83.359082 |
| <8 s | 10 | 27.017702 / 85.463546 | 0 / 84.683468 | 75.922592 / 85.463546 |

- 各臂 13920 个目标帧的实测中位增益：B0=`0.17797129749134313`，B2=`1`，分别在要求区间内。≥20 s 桶经次判据归一化后差距基本消失，针对该桶的臂间差异，旧读数是增益伪影；较短桶仍有差距，不据标量读数推断 VAD、身份、可懂度或质量因果。
- 五个 red-first 具名用例：4 pass / 1 fail / 0 skip，exit 1。扩展 focused 文件：10 tests、8 pass / 2 fail / 0 skip，exit 1。第一处失败是 literal primary 的输出单边常数增益不变断言：320 samples、input=0.125、output=0.125 时 survival=1；output×0.25=0.03125 时 survival=0；归一化次判据仍为 1。
- 第二处失败是 AC6 字面「仓内无音频」：baseline 已追踪 `test/fixtures/audio/mixture-1s.wav` 与 `test/fixtures/audio/reference-3s.wav`。原样 scoped privacy 命令 exit 1（`2 !== 0`）；虽未新增私有音频/嵌入/逐帧分数/私有绝对路径，仍不能勾 AC6，且 additive-only 范围不允许删除既有 fixture。
- `npm run typecheck` exit 0。旧报告 SHA-256 前后均为 `6bae6d687856eeb2ff338b47b66ab4bbe04cec33728bff7b82e8300cd6824908`；前序任务 SHA-256 前后均为 `44ee290958ecbbe4cc195bf6bb0d48eb9a5fa8f22dd523914b163e5089417d02`；全部 34 个 protected 文件字节一致，未修改任何 prior done task 或其报告。
- `verify-run` / `verify-rerun` wrapper 均 exit 0，但语义分别为 `not-evaluated: no-scoped-command-declared` / `not-evaluated: verify-state-missing`，不是 pass。Registry check 在 baseline 与 worktree 均 exit 1：缺失 quay-only known-sample carrier，实质 scan 为 0 refs / universe 0，校准 invalid；不是 pass，也不作为本任务停车原因。未运行 full suite，无已声明 scoped gate；未调用 lifecycle_complete 或 fan-in。

该轴仍暗,理由:未运行适用于本仓新增 mjs 的架构量测；本轮只记录离线数值复算与契约反例，不伪造 L_D/L_G 读数。

## Needs Human Adjudication

- 阻碍原因：原 Plan 的主判据 `outputRms/inputRms >= 0.5` 与「仅将输出乘任意正标量后不变」数学上不相容；另外 AC6 字面的仓库零音频要求与 baseline 已追踪的两个人工合成音频 fixture 冲突。需要 owner 裁定，而不是把 checker 的 exit 0 当任务通过。状态停为 `needs-human`，不是完成。
- 请 owner 明确主判据应改为 gain-normalized 公式（同时定义中位数样本总体及零值/空总体行为），还是保留 literal ratio 并撤回输出单边尺度不变要求；执行者不自行改公式或原 AC。
- 请 owner 明确 baseline 公共合成音频 fixture 是否例外，及 AC6 是否意指「无新增私有音频」。裁定前保留原文、保留两个红断言，AC1/AC6 不勾；澄清后再按批准契约复验，不自动完成或 fan-in。

## Review Follow-up

以下为协调者转交的最终实现与独立审计读数，本次 ABI 记录者未自行执行这些验证。最终实现提交 `00be660`（较早实现提交 `9e1efca`）；状态仍为 `needs-human`，保持相同 5/7 勾选，不改原 AC 措辞或停车裁定请求。

- 独立 Python stdlib 审计验证：48/48 input-output hashes、32/32 旧 per-file 读数、32/32 新 per-file 读数及 6/6 groups；B0 中位增益比较容差 `1.4e-16`。
- 审计发现两个可修复的实现问题，均已在退出前修复：(1) CLI 经 symlink alias 调用时 silent-success 的入口守卫现为 realpath-aware，并增加实际 child alias 测试；(2) 额外 plausible-gain 回归现通过 cache-independent 的 production comparison seam 验证。实际 raw CLI 的 gain=0.2 篡改仍非零拒绝，`CAUSE=long-target-scale-rederivation`。
- 修复后仅重新生成本任务的新报告以重绑 source hashes，全部 numeric records/groups 不变，没有新增推理。最终 focused 文件 12 tests、10 pass / 2 fail / 0 skip，exit 1；两个失败仍为原契约 primary `1 !== 0` 与 baseline audio `2 !== 0`，断言未改。checker exit 0、`status=blocked-contract`、`taskAcceptance=false`、模式 `raw-cache-rederivation`、`newInferenceCalls=0`；typecheck exit 0。
- 旧报告、前序任务和全部 34 个 protected pins 不变；请求的 verify wrappers 仍为前文记录的 not-evaluated，不记 pass。Hard Touches premerge gate 通过 6/6 implementation paths。未运行 full suite，未 fan-in，未完成任务。
- 独立 reviewer 的 narrow fix-confirmation 仍在运行；此处不声称该复核已完成。

## Blocker

**2027-01-01T17:40:32.503Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 5/7，剩余未勾 2）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：33890de7-ee09-42d6-877d-879de664d901

## Author ruling — 主判据的数学矛盾与 AC6 的基线例外（任务作者，2027-01-02）

worker 的两条 red 都是对的，且都是我的缺陷：

**1. 主判据自相矛盾。** 我把主判据写成 `outputRms/inputRms >= 0.5`，又要求它「把输出乘任意正标量后不变」——这两个要求数学上不可能同时成立（比值本身就对输出的单边缩放敏感）。修正：

- **主判据改为 `gainNormalizedDelivery`**：先按该臂的中位增益 `g_arm` 归一化输出，再套原绝对阈值。`g_arm` = 在**本报告同一记录集、且 `inputRms >= 0.01` 的目标帧**上取 `outputRms/inputRms` 的**中位数**；总体为空或 `g_arm` 非有限正数时，该记录读数记 `null` 并带 reason（**不得记 0**）。判定：`outputRms_i / g_arm >= 0.01` 且 `inputRms_i >= 0.01`。此式对输出施加任意正标量不变。
- **`inputReferencedSurvival`（比值 ≥0.5）降级为描述性次判据**，仍须逐条报告，但**不再是 AC**，也不再要求它尺度不变。

**2. AC6 与基线 fixture 冲突。** AC6 字面写「仓内无音频」，而基线已追踪两个合成 fixture（`test/fixtures/audio/mixture-1s.wav`、`test/fixtures/audio/reference-3s.wav`），导致 scoped privacy 命令 `2 !== 0` 恒红。修正：AC6 的语义明确为**无「新增」私有音频/嵌入/逐帧分数/私有绝对路径**；上述两个基线合成 fixture 为**既有例外**，privacy 断言只统计新增文件，并把这两个路径在报告中列出以证明它们未被改动。

**不变**：不重跑推理（`newInferenceCalls=0`）、必须并列旧判据读数、B0 增益实测必须落在 0.15–0.22、B2 0.95–1.05、旧报告与钉住文件字节不变、无 `n<3` 推断。**不勾选任何 AC**，本次只修契约。

## Evidence — Current continuation after author ruling（2027-01-02）

当前实现提交 `6ec5fe0`，位于既有任务 worktree。本节记录协调者/parent worker 实际执行后转交的续做证据，以及其转交的独立只读复核结果；本次 ABI 记录者未自行运行这些实现验证，仅执行 task_get、task_check 与本次 ABI 写入/读回。实现遵循上方明确的 2027-01-02 author ruling，不是执行者单方面改写 AC。本次仅将此前未勾的 AC1、AC6 勾选，所有 AC 文本、原 Proposal/Plan、DoD、Touches、author ruling 与历史记录均保留。

**当前性说明：** 本节取代上方历史 `blocked-contract`、`needs-human`、5/7 与 reviewer 尚在运行等描述作为本轮证据状态；那些描述保留为当时的历史，不再代表本轮结果。任务状态保持 `ready`；不声称任务 done、实现已合入 develop 或已落地。报告的 `status=complete` 仅表示 measurement complete，不是任务生命周期完成，也不证明 DoD 的合入条件已满足。

- Author-ruling red-first 实测为 8 pass / 4 fail。修复后 `node tools/experiments/cascade/run-long-target-scale-invariant.mjs --refresh` exit 0；随后原样 `node tools/experiments/cascade/run-long-target-scale-invariant.mjs` exit 0，验证幂等复跑。报告 schema=`long-target-delivery-scale-derivation@2`、`status=complete`（measurement only）、`newInferenceCalls=0`，无新增推理。
- AC5 原样命令 `node tools/experiments/cascade/check-long-target-scale-invariant.mjs --report evidence/cascade/long-target-delivery-scale-invariant.json` exit 0，模式 `raw-cache-rederivation`，`measurementVerified=true`、`files=16`。
- AC1 原样 `node --import tsx --test test/long-target-scale-invariant.test.ts` exit 0：focused 文件 12 tests / 12 pass / 0 fail / 0 skip。AC6 原样 `node --import tsx --test --test-name-pattern='scope-and-privacy' test/long-target-scale-invariant.test.ts` exit 0：选中 1 test / 1 pass / 0 fail / 0 skip。`npm run typecheck` 最终 exit 0；最初出现的 TS2538 已在最终成功运行前修复，不隐去该失败，也不把早期运行记为 pass。
- 实际 CLI 负控：`gain-one=1` → exit 1、`CAUSE=long-target-scale-gain`；`gain-in-band=.2` → exit 1、`CAUSE=long-target-scale-rederivation`；`missing-old` 与 `missing-new` columns 各 → exit 1、`CAUSE=long-target-scale-metric-columns`。
- 按 author ruling，主判据为 `gainNormalizedDelivery`，使用报告同一记录集、`inputRms >= 0.01` 目标帧的 arm-global 中位增益；实测 B0=`0.17797129749134313`、B2=`1`。空支持总体、非有限或非正增益均返回 `null` 并附明确 reason，不伪记 0。`inputReferencedSurvival` 保留为描述性次判据，不再要求输出单边尺度不变。
- 全部历史 per-file/group numeric rates 保留。≥20 s 桶主判据读数不变：B0=`85.934631%`、B2=`85.604113%`；该桶归一化后臂间差距基本消失，旧读数是增益伪影。各桶 n 与 `populationInferenceAllowed=false` 保留，无 `n<3` 总体推断，不将较短桶剩余差距归因为未经证实的 VAD、身份、可懂度或质量因果。
- Privacy 按 author ruling 校验相对 frozen task base `c5ada664ef976857688d9c035bef036029e6668a` 的新增文件；报告列出批准的两个既有合成 fixture `test/fixtures/audio/mixture-1s.wav`、`test/fixtures/audio/reference-3s.wav` 及其 SHA-256，验证它们未被修改。测试拒绝新增 media、embedding、frame-score data，以及 fixture pin mutation；适用要求为无新增私有音频/嵌入/逐帧分数/私有绝对路径，而非删除批准的基线 fixture。
- 全部 34 个 protected pins 不变；旧报告 SHA-256 仍为 `6bae6d687856eeb2ff338b47b66ab4bbe04cec33728bff7b82e8300cd6824908`，前序任务 SHA-256 仍为 `44ee290958ecbbe4cc195bf6bb0d48eb9a5fa8f22dd523914b163e5089417d02`。
- Fresh read-only independent reviewer 复跑 focused 12/12、0 skip 与 checker exit 0，复核公式、pooling、privacy 和 refresh safeguards，未发现具体缺陷。成功执行 refresh 的是 parent worker；reviewer 未执行 refresh，不将 refresh 实测归给 reviewer。
- 请求的 `verify-run` / `verify-rerun` 语义仍为 `not-evaluated: no-scoped-command-declared` / `not-evaluated: verify-state-missing`，不是 passing gates。Registry `--check` exit 1，缺少 quay-only known-sample；`--scan` 为 0 refs / 41 carriers / universe 0、calibration invalid，不记 pass，也不作为本任务回归。Anti-drift 通过：6 implementation files / 7 Touches。
- 本轮 worker 未运行 full suite，未 fan-in，未翻 done；本次 ABI 记录也不进行任何 status/lifecycle、scope、goal 或 dependencies 变更。ABI 提交仍需单独传播到任务 worktree，不以 store 写入冒充 worktree 已同步。

该轴仍暗,理由:本轮未执行适用于新增 mjs 的数值架构量测；只记录作者裁定后的离线复算、测试和只读审计证据，不声称任何 L_D/L_G 数值读数。
