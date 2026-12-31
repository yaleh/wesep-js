---
id: gap-cascade-offline-diagnosis
title: 级联离线诊断：重叠触发率、嵌入漂移、输出侧SV上限与重叠污染
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

T2 三臂与真实级联的既有读数把瓶颈指得很明确，但它们都停在聚合层，没有回答"哪一层该改"：

- 级联 B2（diarization 路由 + 单人直通）recall .916 / P0 .971，但 severe wrong-person 11 例、false-keep 5.24 s（8 事件），duty 仅 4.95%；13 条 heldout 约 121 s 音频里真正送进 WeSep 的只有 **1.8 s**，即"重叠→TSE"这条通路事实上几乎未被行使。
- 同一批 4 条合成重叠上，WeSep 是唯一给出正增益的模型（SI-SDRi **+4.277 dB**），USEF −9.286、Laura −24.041；而 B1（单人目标也跑 WeSep）recall 仅 .718，低于 B2 直通的 .916，说明对干净单人目标做分离是净损失。
- 误收与 severe 主要来自"聚类判错 → 整段直通"，不是分离残留。

本任务只做**离线复算**，不跑新的 TSE 推理，用四项测量把"下一步投 L1（输出侧 SV 校验）还是 L2（重叠决策）"变成可判定的数字：重叠检测器到底灵不灵、WeSep 输出会不会把嵌入带偏、输出侧 SV 能换来多少 severe 降幅、重叠段的 SV 分数被污染多少。

## Plan

1. 新增 `tools/experiments/cascade/diagnose-offline.mjs`，只读既有私有产物，四个子测量：
   - `overlap`：从 `heldout-overlap.json` 复算 7 类状态分布、overlap 帧占比，并用 4 条合成 P3 的已知 placement 算帧级 recall/precision。
   - `drift`：对 calibration P0 的 B0/B1/B2 输出与原始输入分别做 CAM++ 嵌入，比较与 ref3 的 cos 中位数差，量化 WeSep 自身引入的嵌入漂移。
   - `sv-gate`：对 13 条 heldout × 3 臂的逐 record 输出按 1.5 s 窗嵌入、段级取 median cos，扫 τ∈[0.15,0.70]，用冻结 labels 与 pilot-metrics 重算 recall / false-keep（秒与事件）/ severe / duty，产出 ROC 与帕累托表。
   - `contamination`：按已知 placement 把 window 分成 solo-target / solo-nonTarget / overlap 三类，比较 cos 分布；并统计 22 个目标簇的纯度分布。
2. 先写 `test/cascade-offline-diagnosis.test.ts` 具名红先行（缺私有产物、篡改一帧、伪造 placement、把 heldout 当 calibration 各一条负控）。
3. 产出私有逐项读数（0700/0600）与公开脱敏聚合 `evidence/cascade/cascade-offline-diagnosis.json`；公开件只含分布统计、分位与判定，不含路径索引、逐帧分数或音频。
4. 报告必须同时写明：这是**暴露诊断**（heldout 已被 T2 读过），曲线不得用于锁定 τ；τ 的锁定只能来自 calibration（现有 v3 EOT 集或将来中文素材）。

## Acceptance Criteria

- [ ] `node --import tsx --test test/cascade-offline-diagnosis.test.ts` 退出 0；具名子测实际执行：缺文件/篡改 overlap 状态/伪造 placement/把暴露 heldout 当作 calibration 四类负控均非零拒绝，真实缓存正控通过。
- [ ] `node tools/experiments/cascade/diagnose-offline.mjs --all --private-out "$WESEP_CASCADE_PRIVATE" --out evidence/cascade/cascade-offline-diagnosis.json` 退出 0，四个子测量全部实际执行（不得 skip），公开件含 overlap 触发率与 P3 帧级 recall/precision、B0/B1/B2 嵌入漂移中位数与差值、τ 扫描的完整帕累托表、三类窗口 cos 分布与簇纯度分布。
- [ ] `node tools/experiments/cascade/check-offline-diagnosis.mjs --report evidence/cascade/cascade-offline-diagnosis.json --private "$WESEP_CASCADE_PRIVATE"` 退出 0；checker 从私有产物**重算**至少 overlap 触发率与一段 SV 曲线的若干点，拒绝只回读公开件里的数字，并对篡改负控非零。
- [ ] 报告给出三项显式判定与阈值：重叠检测器 recall 是否 <0.5、嵌入漂移中位差是否 >0.15、是否存在 τ 使 severe ≤2 且 recall 损失 ≤3 个点；结论必须落到 "go-L1 / go-L2 / go-both / 都不足以解释" 四选一，并给出支撑数字。
- [ ] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-offline-diagnosis.test.ts` 退出 0；仓内无音频/embedding/逐帧分数/逐字稿/私有路径索引，未执行新 TSE 推理。

## DoD

四项测量在同一份冻结缓存上真实复算，公开件与私有件由 checker 双向绑定，判定按预注册阈值给出且不以"曲线好看"替代阈值事实。承认并写明这是暴露诊断：不接受据此锁定 τ，也不接受把 heldout 的上限当成泛化结果。若某项因缓存缺件无法计算，按该项 `not_evaluable` 具名停泊，不用其它项的绿掩盖。

## Touches

- tools/experiments/cascade/diagnose-offline.mjs (new)
- tools/experiments/cascade/check-offline-diagnosis.mjs (new)
- test/cascade-offline-diagnosis.test.ts (new)
- evidence/cascade/cascade-offline-diagnosis.json (new)
- docs/experiments/cascade-offline-diagnosis.md (new)
- tasks/gap-cascade-offline-diagnosis.md
