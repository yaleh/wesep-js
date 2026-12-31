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

- [x] `node --import tsx --test test/cascade-offline-diagnosis.test.ts` 退出 0；具名子测实际执行：缺文件/篡改 overlap 状态/伪造 placement/把暴露 heldout 当作 calibration 四类负控均非零拒绝，真实缓存正控通过。
- [x] `node tools/experiments/cascade/diagnose-offline.mjs --all --private-out "$WESEP_CASCADE_PRIVATE" --out evidence/cascade/cascade-offline-diagnosis.json` 退出 0，四个子测量全部实际执行（不得 skip），公开件含 overlap 触发率与 P3 帧级 recall/precision、B0/B1/B2 嵌入漂移中位数与差值、τ 扫描的完整帕累托表、三类窗口 cos 分布与簇纯度分布。
- [x] `node tools/experiments/cascade/check-offline-diagnosis.mjs --report evidence/cascade/cascade-offline-diagnosis.json --private "$WESEP_CASCADE_PRIVATE"` 退出 0；checker 从私有产物**重算**至少 overlap 触发率与一段 SV 曲线的若干点，拒绝只回读公开件里的数字，并对篡改负控非零。
- [x] 报告给出三项显式判定与阈值：重叠检测器 recall 是否 <0.5、嵌入漂移中位差是否 >0.15、是否存在 τ 使 severe ≤2 且 recall 损失 ≤3 个点；结论必须落到 "go-L1 / go-L2 / go-both / 都不足以解释" 四选一，并给出支撑数字。
- [x] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-offline-diagnosis.test.ts` 退出 0；仓内无音频/embedding/逐帧分数/逐字稿/私有路径索引，未执行新 TSE 推理。

## DoD

四项测量在同一份冻结缓存上真实复算，公开件与私有件由 checker 双向绑定，判定按预注册阈值给出且不以"曲线好看"替代阈值事实。承认并写明这是暴露诊断：不接受据此锁定 τ，也不接受把 heldout 的上限当成泛化结果。若某项因缓存缺件无法计算，按该项 `not_evaluable` 具名停泊，不用其它项的绿掩盖。

## Touches

- tools/experiments/cascade/diagnose-offline.mjs (new)
- tools/experiments/cascade/check-offline-diagnosis.mjs (new)
- test/cascade-offline-diagnosis.test.ts (new)
- evidence/cascade/cascade-offline-diagnosis.json (new)
- docs/experiments/cascade-offline-diagnosis.md (new)
- tasks/gap-cascade-offline-diagnosis.md

## Evidence

**V1 SUPERSEDED：本节全部内容仅保留为 v1 历史记录，不是当前证据。当前读数、审计状态及验证边界以文末 `## Audit correction and current v2 evidence` 为准。尤其 214 jobs、τ=0.30–0.37 可行范围、τ=0.30 的旧评分及 v1 byte-parity 均不得沿用为 v2 当前主张。**

证据来源：以下为主 worker 已实际执行并由请求方提供的验证结果，本次仅通过 Provider ABI 记录，不重跑测试或 suite。实现提交为任务分支 `730c9d9`，文档提交 `969c8d0`。原有 Proposal / Plan / 五条 AC / DoD / Touches 文本保持不变，仅勾选五条 AC 并追加记录；任务保持 ready，不据此声明 done。独立源码审计仍 pending，未声称通过。

- AC1：`node --import tsx --test test/cascade-offline-diagnosis.test.ts` exit 0，实际执行 8 tests，8 pass / 0 fail / 0 skipped，67.369 s。具名 missing-cache、altered-valid-overlap-argmax、forged-placement-redirect、exposed-heldout-calibration-refusal 四类负控均非零拒绝，真实冻结缓存正控通过。
- AC2：`node tools/experiments/cascade/diagnose-offline.mjs --all --private-out "$WESEP_CASCADE_PRIVATE" --out evidence/cascade/cascade-offline-diagnosis.json` exit 0；overlap / drift / sv-gate / contamination 四项全部实际执行，包含完整曲线与分布。重复 rebuild 与已提交公开报告逐字节一致。
- AC3：`node tools/experiments/cascade/check-offline-diagnosis.mjs --report evidence/cascade/cascade-offline-diagnosis.json --private "$WESEP_CASCADE_PRIVATE"`（bare node）exit 0；从私有冻结缓存及派生 readings 重算 overlap recall=0 与全部 56 个 B2 曲线点，不是只回读公开数字。公开 overlap trigger 篡改与 SV curve-point 篡改两类负控分别 exit 1，均为 `CAUSE=cascade-offline-report-drift`。
- AC4：公开报告实际判定 `go-both`，仅为暴露诊断，不授权锁定 τ，不声称 heldout 泛化结果。四条 P3 按 native frame centers 得 TP=0 / FP=0 / FN=712 / TN=468，recall=0 <0.5，precision=null。calibration P0 原始输入 cosine median=0.336438853889862，B0=0.3220493324496926、B1=0.3203230488632762、B2=0.34368987845507876；input-minus-output median differences 分别为 0.014389521440169417 / 0.016115805026585772 / -0.007251024565216757，均 ≤0.15，不支持“大于 0.15 的嵌入漂移”解释。B2 τ=0.30–0.37 存在 severe≤2 且 recall 零损失的点，满足 recall 损失≤3 个点；baseline recall=0.9156232988568314、severe=11、false-keep=5.24 s / 8 events；τ=0.30 时 severe=2、false-keep=0.54 s / 2 events。三类 contamination（solo-target / solo-nonTarget / overlap）n=297 / 147 / 112，cos medians=0.4954911855280123 / 0.28675910687753814 / 0.44483684943691826；恰好 22 个目标簇，purity min=0、median=1。heldout 已暴露；曲线只用于诊断，不从中锁定 τ。
- AC5：`npm run typecheck` exit 0；另行精确执行 `node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-offline-diagnosis.test.ts` exit 0，1 test / 0 skipped。已提交的 5 个实现交付文件全部在原 6 项 Touches 内；未新增音频、embedding vectors、window scores、transcripts 或 private indexes 到仓库。实际为 214 个 CPU 单线程 CAM++ jobs，新增 TSE calls=0。

复现与隐私：`WESEP_CASCADE_PRIVATE` 指向既有 `defaultPrivateOut` 冻结源；派生 readings 使用其 sibling，后缀为 `-offline-diagnosis-v1`，目录 0700 / 文件 0600，公开报告以完整文件 SHA 绑定。按 AC2 的精确命令从同一冻结源重建公开件，再按 AC3 的 bare-node 命令从私有源与 readings 重算校验；已执行的重复 rebuild 与 committed report 字节一致。此处仅使用环境变量名，不披露私有绝对路径。

验证边界与非绿色结果（均按主 worker 实际结果记录，不作为豁免）：
- `--verify-run`：`not-evaluated`，`no-scoped-command-declared`，`mustFix=[]`。
- `--verify-rerun`：`not-evaluated`，`verify-state-missing`，使用 scoped fallback；不声称该命令绿色。
- Registry `--check`：未改动 primary 与 task 两侧均 exit 1，原因均为缺少 Quay carrier `plugin/scripts/quay-deliver.ts`；不是绿色。
- Registry `--scan`：0 refs / 30 carriers，universe=0。
- Registry `--check-delta develop`：exit 3，`not-evaluated`，不是绿色；未引入 waiver。
- Anti-drift：已提交 5 files 全部位于 6 Touches 内，exit 0。
- 未运行 full suite；full suite 与 fan-in 由 driver 负责。独立源码审计待完成，本记录不把它计作已通过。

## ADR-007
该轴仍暗,理由:本任务完成离线行为诊断,未运行专门的 L_D/L_G 架构度量,不把行为分数冒充架构读数。

## Audit correction and current v2 evidence

本节为当前权威证据，取代上方整个 v1 Evidence 节的当前性主张。证据由请求方及协调者转交主 worker 的实际执行结果；本次仅用 Provider ABI 更新，不执行代码、suite 或 lifecycle，不改变 ready 状态、原始契约或五个已勾选 AC。先前独立源码审计已返回两项真实问题；worker 用两条 red-first regression tests 复现后修复并再生 v2 报告。两项修复的窄范围独立 follow-up review 仍 pending，尚未收到实际通过通知，不声称通过。v2 字节复现结果已由协调者补充为实际完成，见 AC2，不借用 v1 结果。

修复一：SV segment spans 改为整数 sample coordinates 比较，使用 `start<=previousEnd+3200` 表达包含边界的 0.2 s；保留原有 severe-event 评分约定，使冻结 baseline 比较保持同一口径。修复二：`assertPublic` 按位置强制 exact object schema、严格 scalar types 与 bounded lists；192-vector 注入 `distribution.min` 或递归 input-key payload 经 `assertPublic` / `checkScope` 均拒绝。上述两类回归由 worker 先红复现、修复后纳入专用测试。v2 source / tests / report / docs 修复已提交到任务分支 `6e847b1`。

- AC1 当前执行：`node --import tsx --test test/cascade-offline-diagnosis.test.ts` 完整专用命令已实际重跑，exit 0，10 pass / 0 fail / 0 skipped，63.353 s，含新增两条回归测试。
- AC2 当前产物与复现：worker 已基于原冻结源再生 v2 的四项离线诊断报告，派生 readings 使用独立 suffix `-offline-diagnosis-v2`；v1 原目录未改动。协调者补充确认精确命令 `node tools/experiments/cascade/diagnose-offline.mjs --all --private-out "$WESEP_CASCADE_PRIVATE" --out evidence/cascade/cascade-offline-diagnosis.json` 已实际重跑 exit 0；报告整文件 SHA 在重跑前后完全相同，`v2_report_byte_reproducible=true`，v2 已提交报告字节复现通过。
- AC3 当前执行：`node tools/experiments/cascade/check-offline-diagnosis.mjs --report evidence/cascade/cascade-offline-diagnosis.json --private "$WESEP_CASCADE_PRIVATE"` checker CLI exit 0，实际重算 `overlapRecall=0`、`svCurvePoints=56`。
- AC4 当前判定仍为 `go-both`，仅暴露诊断，无 τ lock 授权。B2 可行 τ 集仅为 0.36、0.37（不是 v1 的 0.30–0.37）；这两个点均 recall=0.9156232988568314、loss=0、false-keep=0.020000000000000018 s / 1 event、severe=1。τ=0.30 修正为 false-keep=3.1599999999999966 s / 4 events、severe=6；τ=0.33 为 false-keep=1.359999999999998 s / 2 events、severe=3，均不能当作 severe≤2 的可行点。冻结 B2 baseline 不变：recall=0.9156232988568314、false-keep=5.24 s / 8 events、severe=11。
- AC4 其余读数不变并在此确认为 v2 当前读数：四条 P3 native centers TP=0 / FP=0 / FN=712 / TN=468，recall=0 <0.5，precision=null。calibration P0 input cosine median=0.336438853889862；B0/B1/B2 medians=0.3220493324496926 / 0.3203230488632762 / 0.34368987845507876；input-minus-output differences=0.014389521440169417 / 0.016115805026585772 / -0.007251024565216757，均 ≤0.15。contamination（solo-target / solo-nonTarget / overlap）n=297 / 147 / 112，medians=0.4954911855280123 / 0.28675910687753814 / 0.44483684943691826；恰好 22 个目标簇，purity min=0、median=1。heldout 已暴露，不能以这些曲线锁定 τ 或宣称泛化。
- AC5 当前执行：`npm run typecheck` exit 0；精确 `node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-offline-diagnosis.test.ts` exit 0，2 pass / 0 fail / 0 skipped。v2 实际 CPU 单线程 CAM++ jobs=213（不是 214），新增 TSE inference=0。原始冻结 source cache 不变；私有 v2 readings 为独立不可变目录，目录 0700 / 文件 0600，未新增私有媒体、vectors、window scores、transcripts 或 private indexes 到仓库。证据仅使用 `WESEP_CASCADE_PRIVATE` / `defaultPrivateOut` 名称及派生 suffix，不披露私有路径。

当前验证边界：新一轮 `--verify-run` 仍为 `not-evaluated / no-scoped-command-declared`，`mustFix=[]`；`--verify-rerun` 仍为 `not-evaluated / verify-state-missing`，scoped fallback，均不声称绿色。Registry 保留此前实际非绿色结果而非新增通过证据：primary/task 两侧 `--check` 均 exit 1（缺少 carrier `plugin/scripts/quay-deliver.ts`）；`--scan` 为 0 refs / 30 carriers、universe=0；`--check-delta develop` exit 3 not-evaluated，无 waiver。协调者补充确认修复提交 `6e847b1` 之后 anti-drift exit 0：5 actual files 全部在 6 Touches 内；当时 worktree clean，HEAD includes develop。full suite 与 fan-in 仍由 driver 负责，worker 未运行。窄范围独立 follow-up review 仍 pending，本次不作该审计通过或任务 done 声明。
