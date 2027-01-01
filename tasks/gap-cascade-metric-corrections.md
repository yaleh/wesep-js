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

- [ ] `node --import tsx --test test/cascade-metrics.test.ts` 退出 0，四个具名子测实际执行、0 skip。
- [ ] 离线复算命令退出 0 并写出 `evidence/cascade/metric-corrections.json`；同一次运行断言 `evidence/cascade/real-cascade-evaluation.json` 的字节 SHA-256 前后完全一致（不重推理、不改写已批准报告）。
- [ ] 新报告对 `return-source-1`、`return-source-2` 给出 `siSdriDb: null` 与显式 `exclusionReason`，并给出 `keptTargetSeconds` / `mutedWithinTargetSeconds`；对 4 条 `overlap-snr-*` 给出 GT 重叠窗口内 SI-SDRi。
- [ ] 新报告独立复现三处实测（容差内）并在同一段并列旧值：`return-source-2` 上 B2 `mutedWithinTargetSeconds ≤ 0.25`、`SI-SDR(output,mixture) ≥ 30 dB`；B0/B1 输出/输入 RMS 比落在 0.085–0.20；旧报告的 −50.43 / −73.57 明标为伪影。
- [ ] `node tools/experiments/cascade/check-metric-corrections.mjs --report evidence/cascade/metric-corrections.json` 退出 0；对被篡改 fixture（删 `exclusionReason`、或给无干扰记录塞数值 `siSdriDb`）非零拒绝。同一断言下 `node tools/experiments/cascade/check-real-cascade.mjs --report evidence/cascade/real-cascade-evaluation.json` 仍 exit 0（旧报告语义未被改变）。
- [ ] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-metrics.test.ts` 退出 0，确认仓内无音频/嵌入/逐帧分数。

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
