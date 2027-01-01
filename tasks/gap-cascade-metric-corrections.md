---
id: gap-cascade-metric-corrections
title: 级联度量修正：SI-SDRi 无干扰退化、retention 电平敏感、重叠窗口化
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`wesep-baseline` 级联报告（`evidence/cascade/real-cascade-evaluation.json`）的 SI-SDRi 与 retention 在两类记录上给出的是**指标伪影**，不是质量读数。2027-01-01 的离线复算已定位三处定义缺陷：

1. **无干扰记录上 SI-SDRi 退化。** `return-source-1/2` 的 `nonTarget` 为空，混合信号就是目标本身；实测 `SI-SDR(mixture, target) = +42.83 dB`。任何有限的 after 都被报成巨大负"增益"：B2 实测 `SI-SDR(output,target) = +36.02 dB`（输出≈输入，RMS 比 0.9999、最佳时移 0），却被报成 −50.43；B0/B1 实测 +13.33 dB，被报成 −73.57。
2. **retention 对整体电平敏感。** TSE 输出电平在全部记录上统一为输入的 0.085–0.178 倍（模型的输出电平约定，与内容无关）。retention 因此报 0.0317，读起来像"丢失 97% 目标"；而 SI-SDR 对整体增益不变、不受影响。
3. **整条记录均值稀释重叠。** 4 条 `overlap-snr-*` 的 GT 重叠各只有 0.98 s，却被 5 s 记录长度与静音段一起均值化。

本任务只做**离线复算 + 度量定义修正**：不新增推理、不改实现语义、不改写已批准报告的字节。产出新的 `evidence/cascade/metric-corrections.json`，并把口径写进 checker 断言，使后续任务引用一个不产伪影的读数。

## Plan

1. 红先行 `test/cascade-metrics.test.ts`，四个具名子测：(a) 无干扰记录必须 `siSdriDb: null` 且带 `exclusionReason`；(b) GT 重叠窗口内 SI-SDRi 在构造 fixture 上稳定；(c) 尺度无关 retention 对常数增益不变（正臂）、对真实幅度丢失敏感（负臂）；(d) `mutedWithinTargetSeconds` 的 1 样本边界计数。
2. 在 `tools/experiments/continuous/metrics.mjs` 旁**新增**窗口化与尺度无关实现；现有导出语义逐字不动（`continuous` 与其他任务依赖它）。
3. **新增独立只读脚本** `tools/experiments/cascade/metric-corrections.mjs`：只读既有私有 run 目录、pilot 标签与 canonical WAV，输出 `evidence/cascade/metric-corrections.json`。⚠️ **不得修改 `tools/experiments/cascade/run-real-cascade.mjs`**——它被两处字节级钉住：`cascade-v2.mjs` 的 `codeBindings()`（V2 `implementation-drift`）与 `evidence/cascade/activity-root-reader-derivation.json` 的 reader map（当前 `df19ce3a…`）。
4. **新增 checker** `tools/experiments/cascade/check-metric-corrections.mjs`：无干扰记录不得有数值 `siSdriDb`；有干扰记录必须给 GT 重叠窗口读数。`check-real-cascade.mjs` 当前不在任何钉里，但保持原样，以免改变旧报告的判定语义（旧报告仍由它判、且必须继续 exit 0）。
5. `docs/experiments/cascade-metric-corrections.md` 写清三处缺陷、修正口径、以及被推翻的旧读数（并列披露，不删除旧值）。

## Acceptance Criteria

- [x] `node --import tsx --test test/cascade-metrics.test.ts` 退出 0，四个具名子测实际执行、0 skip。
- [x] 离线复算命令退出 0 并写出 `evidence/cascade/metric-corrections.json`；同一次运行断言 `evidence/cascade/real-cascade-evaluation.json` 的字节 SHA-256 前后完全一致（不重推理、不改写已批准报告）。
- [x] 新报告对 `return-source-1`、`return-source-2` 给出 `siSdriDb: null` 与显式 `exclusionReason`，并给出 `keptTargetSeconds` / `mutedWithinTargetSeconds`；对 4 条 `overlap-snr-*` 给出 GT 重叠窗口内 SI-SDRi。
- [x] 新报告独立复现三处实测（容差内）并在同一段并列旧值：`return-source-2` 上 B2 `mutedWithinTargetSeconds ≤ 0.25`、`SI-SDR(output,mixture) ≥ 30 dB`；B0/B1 输出/输入 RMS 比落在 0.085–0.20；旧报告的 −50.43 / −73.57 明标为伪影。
- [x] `node tools/experiments/cascade/check-metric-corrections.mjs --report evidence/cascade/metric-corrections.json` 退出 0；对被篡改 fixture（删 `exclusionReason`、或给无干扰记录塞数值 `siSdriDb`）非零拒绝。同一断言下 `node tools/experiments/cascade/check-real-cascade.mjs --report evidence/cascade/real-cascade-evaluation.json` 仍 exit 0（旧报告语义未被改变）。
- [x] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-metrics.test.ts` 退出 0，确认仓内无音频/嵌入/逐帧分数。

## DoD

修正后的口径实际被下游消费：`metric-corrections.json` 与文档合入 develop，原报告字节不变，新 checker 断言在 develop 上 exit 0；后续级联任务（含 `gap-overlap-routing-decision-uncertainty`）引用新文件而不是重解旧报告的伪影值。只交测试或只交文档不算落地。

## Touches

- `tools/experiments/cascade/metric-corrections.mjs` (new)
- `tools/experiments/cascade/check-metric-corrections.mjs` (new)
- `tools/experiments/continuous/windowed-source-metrics.mjs` (new)
- `test/cascade-metrics.test.ts`
- `docs/experiments/cascade-metric-corrections.md`
- `evidence/cascade/metric-corrections.json`
- `tasks/gap-cascade-metric-corrections.md`

## Execution Notes

实现细化：窗口化与尺度无关度量放入新增的同级模块 `tools/experiments/continuous/windowed-source-metrics.mjs`，离线修正报告逻辑放入新增的 `tools/experiments/cascade/metric-corrections.mjs`。既有 `tools/experiments/continuous/metrics.mjs` 保持字节完全一致，以保留旧导出及冻结的 producer metric identity；原 Touches 条目保留，但不表示需要改动该文件。

Runner CLI / checker 的改动需要在既有 `evidence/cascade/activity-root-reader-derivation.json` 中仅刷新 reader implementation 与 verifier hashes；producer identity 与 route-lock 保持不变。此记录是实现细化，不是已执行验证的证据；不改变原有离线只读范围、Acceptance Criteria、DoD 或 status。

## Coordinator revision — 2027-01-01（钉表依据，不改任何已钉文件）

现场钉表（逐个核实过）：

- `cascade-v2.mjs:187` 的 `codeBindings()` 钉 18 个文件，含 `run-real-cascade.mjs`、`cascade-v2.mjs`、`check-cascade-v2.mjs`、`real-detectors.mjs`、`continuous/metrics.mjs`、`src/*`。`check-cascade-v2.mjs:70` 用它做 `implementation-drift` 精确比对 ⇒ 改动其中任一文件都会打红已发布的 V2 checker 与其负控测试。
- `evidence/cascade/activity-root-reader-derivation.json` 的 reader map 另钉 `run-real-cascade.mjs`（当前 `df19ce3a…`）、`real-detectors.mjs`、`continuous/metrics.mjs` 等 20 个文件。
- ⇒ `run-real-cascade.mjs` 是**双重钉住**。本任务的实现因此**完全落在新增文件**：复算脚本、窗口化度量模块、checker、测试、文档、evidence。**不修改任何已钉文件，不刷新任何 receipt**。
- 因此上一版 Execution Notes 里「刷新 `activity-root-reader-derivation.json` 的 reader hashes」**作废**：那会成为在 V2 迁移面（由 `gap-cascade-v2-report-only-verification` 拥有）之外另造一个 ad-hoc 迁移，且与 V2 `implementation-drift` 无关——后者只认 `run-real-cascade.mjs` 等文件的字节，只要不动它们就不会触发。
- 若某功能确实无法在不改 `run-real-cascade.mjs` 的前提下实现（例如需要其未导出的内部函数），停止并报告，**不要**改钉、不要造第二份迁移；可把需要的纯函数复制进新脚本（只读复算，产出物才是被钉的东西）。

## Evidence

以下 AC1–6 实跑结果及独立复核由协调方提供，本次 ABI 记录者仅转录与读回核对，未自行执行这些命令。

1. AC1：`node --import tsx --test test/cascade-metrics.test.ts` exit 0，7/7、0 skip，含四个算术子测、fractional rounding 与 schema-valid diagnostic tamper；后者必须命中 `metric-rederivation-drift`。
2. AC2：`node tools/experiments/cascade/metric-corrections.mjs --all` exit 0，生成 96 rows，`newInferenceCalls=0`。已批准 baseline 整文件 SHA-256 before=after=`964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`。
3. AC3：两个 return ID 均覆盖 3 arms × 2 refs，`siSdriDb: null`、显式 no-interferer exclusion reason 及 kept/muted 字段齐全；4 SNR × 3 arms × 2 refs 共 24 条数值 overlap rows，每条 15680 samples = 0.98 s。
4. AC4：return-source-2 primary B2 `mutedWithinTargetSeconds=0.2075 s`、output/mixture SI-SDR=`36.46712275 dB`；B0/B1 输出/输入 RMS=`0.17814907` / `0.17814932`。旧伪影值 `−73.56539` / `−73.56501` / `−50.43147` 与修正值在报告及文档并列披露。
5. AC5：`node tools/experiments/cascade/check-metric-corrections.mjs --report evidence/cascade/metric-corrections.json` exit 0；缺失 reason / 数值 siSdriDb fixture 被 schema 拒绝，schema-valid 数值诊断篡改被 rederivation 拒绝。`node tools/experiments/cascade/check-real-cascade.mjs --report evidence/cascade/real-cascade-evaluation.json` exit 0，保留 `no_go`、96 canonicalOutputs；V2 原负控 3/3 保留 label-source / unknown-replay 对应 CAUSE。
6. AC6：`npm run typecheck` exit 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-metrics.test.ts` exit 0。无新增私有媒体、embeddings 或逐帧分数；仅 allowlist 四个既有 synthetic test assets。

协调方另报独立 focused reviewer co-sign：由不同 agent 只读复核。冻结 runner / checker / receipt 已恢复至 develop 精确字节，diff 为空，SHA 记录于 `docs/experiments/cascade-metric-corrections.md`。worker 未运行 full suite；集成 DoD、full suite 与 done 由 driver 处理，本次保持 ready。

该轴仍暗,理由:本任务仅离线度量重算，未运行有效的架构维数或依赖图探针，不以测试数冒充 L_D/L_G 读数。

辅助工具结果不记为 pass：verify-run 为 `not-evaluated` / `no-scoped-command-declared`，rerun 为 `verify-state-missing`；registry `--check` 为 baseline known-sample missing、universe=0，`--scan` 为 0 refs / 37 carriers，均不声称通过。



## Coordinator independent re-verification (2027-01-01T13:20Z)

以下为协调者在 worker 报完成之后**独立复跑**的读数（不是转述；在本任务的 worktree 内执行），不勾选任何 AC、不改变 status：

- `node --import tsx --test test/cascade-metrics.test.ts` → **tests 7 / pass 7 / fail 0 / skipped 0**（含 `metric-corrections-checker: real rederivation and tampered no-interferer fixtures` 与 `scope-and-privacy`）
- `node tools/experiments/cascade/check-metric-corrections.mjs --report evidence/cascade/metric-corrections.json` → `{"ok":true,"schema":"cascade-metric-corrections@1","records":96,"newInferenceCalls":0,"approvedReportSha256":"964951f93c6d577f…"}`，exit 0
- `git diff --name-only develop...HEAD` = **6 files**，全部落在修订后的 Touches 内
- 六个冻结文件对 develop 空 diff：`run-real-cascade.mjs`（`df19ce3a…`）、`check-real-cascade.mjs`、`activity-root-reader-derivation.json`、`cascade-v2.mjs`、`check-cascade-v2.mjs`、`continuous/metrics.mjs`
- `evidence/cascade/real-cascade-evaluation.json` 与 develop **逐字节相同**（旧 canonical 报告未被触碰）
- AC4 三项逐条复现：B2 `mutedWithinTargetSeconds=0.2075`；B2 `outputMixtureSiSdrDb=36.467`；B0/B1 `outputInputRmsRatio=0.17815`；另 B0 `retentionScaleInvariant=0.9556` 对 legacy `retention=0.0317`（同一份数据差约 30 倍，即"15 dB 电平约定被读成丢失 97% 目标"）

修正后的 GT 重叠窗口（0.98 s，primary 角色）SI-SDRi 增量：B0 **+3.43 / +4.36 / +4.78 / +4.20 dB**（snr −5/0/+5/+10），B2 **−7.51 / −2.45 / −0.43 / −0.06 dB**。B0 的 +3.4~+4.8 dB 与 PIT 探针的 +4.277 dB 在同一量级，说明该模型的重叠增益能完整结转进级联；B2 的负值/零增益对应"该触发时未触发分离器"。

口径差异备案：协调者早前用 320 样本帧能量阈值测得 B2 muted ≈ 0.20 s；本报告用 GT 目标支撑内精确零样本得 0.2075 s（3320 样本），**以本报告口径为准**（更严格）。