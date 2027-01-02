# 逐窗目标判决与录音内自注册：离线缓存复算

## 结论与验收边界

**no_go；不进入 P0-2。** 两个候选在 calibration 上均未提高重叠目标召回，且总体单人目标误拒率增幅均超过 2 个百分点。B2 的判决单元需要换成训练过的 personal VAD/TS-VAD，而不是改打分方式。这里不是训练模型的证伪，也不是新模型的评测；仅为两个固定零推理打分改动的描述性筛选。

**基线证据按来源分开验收（作者于 2027-01-02 修订 AC3）**：6 条 calibration 记录没有保存历史 keep/unknown 判定，按 `frozen-recompute` 模式与冻结参考实现逐样本比对，绝不称为历史证据；5 条 heldout 记录按 `historical` 模式与真正保存的 keep/unknown 逐样本比对，同时严格交叉核对历史 clustering。逐记录的 `baselineSource` 绑定来源、实现字节、invocation、历史文件/lock 和 clustering 指纹；checker 独立读取缓存重算并校验全部绑定。`baselineHistoricalComplete=false` 仍诚实表示“不是全体记录都有历史判定”，不是修订后双模式 AC3 的失败标记，也不代表效果改善。

## 可复算命令

在包含本实现的仓库检出中执行（需要任务指定的两批既有私有缓存）：

```sh
node tools/experiments/cascade/run-target-decision-offline.mjs
node tools/experiments/cascade/check-target-decision-offline.mjs --report evidence/cascade/target-decision-offline.json
node --import tsx --test test/target-decision-offline.test.ts
npm run typecheck
```

读取默认本机缓存根，也可用 `--cache-root` 指定；路径不进入公共报告。只有 runner 写入本任务专属公共报告，checker 不写任何报告。输入缺失、损坏、基线不符均退出非零，没有推理、网络或缺件时重新生成缓存的回退。

公共证据：`evidence/cascade/target-decision-offline.json`。绑定输入 JSON、三份实现文件与运行前后既有源码/报告字节的 SHA-256；没有音频、嵌入、时间轴标签、逐帧/逐窗分数或私有绝对路径。原有报告与钉住文件没有修改。

## 范围与固定方法

缓存实际含 7 条 calibration + 13 条 heldout。本任务按 Plan 的 **11 条**采用明确的、打分前固定的子集：calibration 的 p0-target-montage、p1-nontarget-montage、4 个 overlap-snr；heldout 的 source-window-source-2、4 个 overlap-snr。同名 overlap-snr 由 split 区分，绝不当成相同音频。其余 9 条仅属于原缓存，不并入本次指标。长目标池不在范围内。

- 只读取 JSON 缓存嵌入与冻结 manifest 的标签，不读取/解码媒体，不载入推理运行时；`newInferenceCalls=0`。
- 三臂共同使用历史策略：1.5s 嵌入窗口、100ms 决策 bin、阈值 0.3、hysteresis 0.05、hangover 0.2s；聚类阈值 0.65。各批使用各自缓存的外部 primary 注册，不使用 sensitivity 或标签选择注册。
- **baseline**：原有贪心余弦聚类；最终簇质心与外部注册的余弦分数赋给所属窗口，然后使用原 gateWindows。
- **perWindow**：每窗自身嵌入与外部注册的余弦，再做固定 3-bin 中值滤波。
- **selfEnroll**：一次粗聚类，按与外部 primary 注册的最大余弦选质心（平分取最早簇）；以该质心逐窗余弦打分，使用同一个中值滤波。没有标签择优、阈值搜索或迭代到收敛。没有最小簇匹配阈值：这也解释了纯干扰记录被错误自注册的风险。
- 中值滤波仅在连续有分数的 VAD run 内进行，端点复制；null 保持 null、不跨空隙。VAD 活跃窗缺失/非有限/零范数/维度不符嵌入会命名该记录并 fail-closed；非活跃窗无嵌入是正常形态。
- 标签只来自既有 frozen manifest 的 fixed-selection-ownership 与冻结 tool-energy 活动；同时校验 manifest/content/label 绑定和独立 provenance。它们是**假设身份 + 工具辅助活动**，不是人工精确帧级 GT。任何模型输出字段进入标签对象都会拒绝。
- overlapTargetRecall = 保留的目标与干扰同时活跃样本 / 目标与干扰同时活跃样本；overlapFalseReject 为其补数。soloTargetFalseReject 使用目标减去干扰活动；unknown truth 不计入这些分母，预测 unknown 不能算保留。
- AUC 是按已打分 bin 中的**样本支持加权** Mann–Whitney：目标为正、exclusive non-target 为负、重叠属于目标、平分计半胜。缺任一类记 null/N/A，并保留正负支持与原因，不填 0 或伪造 AUC。总体 AUC 是 pooled score AUC，不是逐记录 AUC 的均值；跨记录注册/自注册的分数可比性有限。
- 总体与 split 比例均由整数样本计数微平均，不按记录百分比求均值。两个批次不独立、calibration 时长远大于 heldout；不做总体显著性或人群泛化宣称。

## 基线复现的两种证据，不能混为一谈

1. 所有 11 条记录与既有 `applyPolicy` 的重新计算结果进行 keep **和** unknown 逐样本比较：11,830,400 个样本，0 差异。`referenceParity` 明确将其标为参考实现复算。
2. heldout 的 5 条记录另与已有 `heldout-scores.json` 的 primary diarization 判定逐样本比较：478,400 个样本，0 差异。该文件与 `policy-lock.json` 绑定，策略正是上述固定值。
3. 新 calibration 批次只存了 inference 与 invocation，没有 scores/lock/完整 receipt。上游拒绝感知校准在 0/18 候选可行后停止。因而这 6 条的历史专属 `baselineParity.comparedSamples=0`、`mismatchSamples=null`，总体历史 `complete=false`；它们的 `referenceParity` 则记录与冻结实现逐样本比对的非零支持与 0 差异。不能借用另一 manifest 下同名记录或本轮新写的判定补成“历史证据”。
4. `baselineSource.mode` 对每条 calibration（含 4 条 overlap）均为 `frozen-recompute`、`isHistoricalEvidence=false`，显式绑定 `tools/experiments/continuous/activity-policy.mjs` 整文件 SHA-256 和对应 invocation 整文件 SHA-256；参考实现依赖的既有源码同时受 `preservedBefore/After` 的全量字节摘要约束。该批没有 policy-lock，`policyLockSha256=null`，不伪造锁。
5. 每条 heldout（含 4 条 overlap）均标 `historical`，绑定 `heldout-scores.json`、`policy-lock.json`、heldout invocation 的整文件 SHA-256 和该条 `arms.diarization.clustering` 的 canonical JSON SHA-256；先将重算的 assignments / clusters / threshold 与完整历史对象严格比较，再发布指纹。只改 clustering 而不改 keep/unknown 也必须失败。所有 SHA-256 原值逐条保存在公共 JSON 中，不公开原始 clustering/嵌入。
6. checker 不信任报告自哈希或报告中的来源声明：重新读取两批 inference、invocation 与 frozen manifest，以及 heldout 历史/锁；重新执行冻结 `applyPolicy` 与独立三臂实现之间的逐样本 keep/unknown 比对，重新核对 clustering，并比对完整重建报告。历史 artifact hash、clustering fingerprint 或参考实现 hash 被连同自哈希一起篡改仍非零拒绝。

## 总体与分批对照

下列 recall/FR 为百分比，AUC 为 0–1；公共 JSON 保留精确样本计数和未舍入读数。

| 范围 | 打分 | overlapTargetRecall | soloTargetFalseReject | AUC | exclusive non-target false accept |
|---|---|---:|---:|---:|---:|
| calibration | baseline | 86.204% | 16.676% | 0.856247 | 26.329% |
| calibration | perWindow | 58.963% | 19.106% | 0.844326 | 17.661% |
| calibration | selfEnroll | 83.260% | 26.290% | 0.778950 | 38.271% |
| heldout | baseline | 72.959% | 8.252% | 0.732033 | 47.222% |
| heldout | perWindow | 86.735% | 6.634% | 0.764367 | 47.222% |
| heldout | selfEnroll | 89.796% | 5.178% | 0.808729 | 66.667% |
| overall | baseline | 85.154% | 16.024% | 0.858491 | 26.413% |
| overall | perWindow | 61.165% | 18.141% | 0.847825 | 17.780% |
| overall | selfEnroll | 83.778% | 24.655% | 0.789190 | 38.385% |

总体相对 baseline：perWindow 重叠召回 **−23.989pp**、solo FR **+2.117pp**；selfEnroll 重叠召回 **−1.375pp**、solo FR **+8.632pp**。heldout 有局部改善不能掩盖 calibration 的退化。纯干扰 montage 的误接收由 baseline 2.971% 变为 selfEnroll 19.622%；无目标时“最像目标的簇”不代表目标存在。

## 逐记录三臂读数

N/A 表示没有相应分母（或 AUC 缺正/负类），不是零误差。公共 JSON 的 `differences` 同时给出每条候选相对 baseline 的 keep/unknown 判定变化样本数。

| split | 记录 | 打分 | overlapTargetRecall | overlapFalseReject | soloTargetFalseReject | AUC |
|---|---|---|---:|---:|---:|---:|
| calibration | p0-target-montage | baseline | N/A | N/A | 17.239% | N/A |
| calibration | p0-target-montage | perWindow | N/A | N/A | 20.982% | N/A |
| calibration | p0-target-montage | selfEnroll | N/A | N/A | 39.251% | N/A |
| calibration | p1-nontarget-montage | baseline | N/A | N/A | N/A | N/A |
| calibration | p1-nontarget-montage | perWindow | N/A | N/A | N/A | N/A |
| calibration | p1-nontarget-montage | selfEnroll | N/A | N/A | N/A | N/A |
| calibration | overlap-snr--5 | baseline | 74.692% | 25.308% | 21.114% | 0.679762 |
| calibration | overlap-snr--5 | perWindow | 31.986% | 68.014% | 22.552% | 0.671066 |
| calibration | overlap-snr--5 | selfEnroll | 75.395% | 24.605% | 21.024% | 0.588240 |
| calibration | overlap-snr-0 | baseline | 92.970% | 7.030% | 16.352% | 0.629347 |
| calibration | overlap-snr-0 | perWindow | 56.415% | 43.585% | 19.587% | 0.643970 |
| calibration | overlap-snr-0 | selfEnroll | 81.195% | 18.805% | 18.688% | 0.549967 |
| calibration | overlap-snr-5 | baseline | 82.250% | 17.750% | 15.094% | 0.586056 |
| calibration | overlap-snr-5 | perWindow | 69.069% | 30.931% | 15.364% | 0.572980 |
| calibration | overlap-snr-5 | selfEnroll | 82.777% | 17.223% | 18.958% | 0.478965 |
| calibration | overlap-snr-10 | baseline | 94.903% | 5.097% | 12.668% | 0.554479 |
| calibration | overlap-snr-10 | perWindow | 78.383% | 21.617% | 14.016% | 0.503225 |
| calibration | overlap-snr-10 | selfEnroll | 93.673% | 6.327% | 12.579% | 0.429488 |
| heldout | source-window-source-2 | baseline | N/A | N/A | 0.000% | N/A |
| heldout | source-window-source-2 | perWindow | N/A | N/A | 0.000% | N/A |
| heldout | source-window-source-2 | selfEnroll | N/A | N/A | 0.000% | N/A |
| heldout | overlap-snr--5 | baseline | 44.898% | 55.102% | 40.278% | 0.638659 |
| heldout | overlap-snr--5 | perWindow | 79.592% | 20.408% | 15.278% | 0.862718 |
| heldout | overlap-snr--5 | selfEnroll | 83.673% | 16.327% | 11.111% | 0.844353 |
| heldout | overlap-snr-0 | baseline | 69.388% | 30.612% | 15.278% | 0.748852 |
| heldout | overlap-snr-0 | perWindow | 87.755% | 12.245% | 15.278% | 0.807622 |
| heldout | overlap-snr-0 | selfEnroll | 91.837% | 8.163% | 11.111% | 0.798439 |
| heldout | overlap-snr-5 | baseline | 77.551% | 22.449% | 15.278% | 0.722681 |
| heldout | overlap-snr-5 | perWindow | 87.755% | 12.245% | 15.278% | 0.743343 |
| heldout | overlap-snr-5 | selfEnroll | 91.837% | 8.163% | 11.111% | 0.780073 |
| heldout | overlap-snr-10 | baseline | 100.000% | 0.000% | 0.000% | 0.436639 |
| heldout | overlap-snr-10 | perWindow | 91.837% | 8.163% | 11.111% | 0.651515 |
| heldout | overlap-snr-10 | selfEnroll | 91.837% | 8.163% | 11.111% | 0.702020 |

## 下一步判定与验证

保持 **不进入 P0-2**。若另行授权训练过的 personal VAD/TS-VAD 方案，应在独立任务中预注册目标缺席拒绝、不同注册域、overlap/solo 两类分母、至少分批不退化和确认实验的统计功效，不把本轮候选的 heldout 局部改善当成显著有效。任务作者已于 2027-01-02 明确授权 calibration 的 `frozen-recompute`，本实现补齐该模式要求的来源/字节绑定和独立重算，不伪造缺失的历史 artifact，也不改变阈值或效果判定。

专用测试包含六个计划中的具名机制用例及 scope-and-privacy，7/7 执行、0 skip；typecheck 和只读重算 checker 通过。基线 keep、unknown、clustering 的负控均 fail-closed；改报告中的 baseline recall、来源模式或来源绑定并重算自哈希仍被拒绝。完整验收状态保留在 Provider task ABI，实验 `no_go` 与任务验收通过是不同判定；DoD 集成由 driver 完成，不因 checker 成功自动宣称已合入。
