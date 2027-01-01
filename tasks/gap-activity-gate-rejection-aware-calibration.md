---
id: gap-activity-gate-rejection-aware-calibration
title: 活动门拒绝感知校准：补干扰/重叠 calibration 与独立 eval 重评
status: needs-human
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

2026-12-31 的 T2 三臂实验（`gap-target-activity-gate-calibration`，done）得到 complete + 三臂 no_go。复核其已发布报告与私有 lock 后，no_go 的两个主因都不是模型能力：

1. **calibration 里没有任何干扰/重叠素材。** L2 的 `calibrationIds` 只有 `source-window-source-1`（目标单人）、`digital-silence-calibration`、`return-source-1`；所有 P1/P3/P4（非目标、重叠）都在 heldout。选择目标是「最大化目标保留秒数」，在 18 个候选里必然选到网格最松的 `threshold=0.3`（`{0.3,0.5,0.7}`），并集 `keptSeconds=72.4s`。也就是说，门的拒绝行为从未被校准过。
2. **误收预算在 16.14s 独占非目标支撑上等价于零容忍。** 0.5 s/min × 0.269 min = 允许 0.135s；6 事件/h × 0.03367h = 允许 0.202 个事件。SV 实测 5.22s/10 事件、diarization 5.90s/10 事件，任何泄漏都必然 fail。

因此本任务做一件有界的事：**用已授权本地素材，构造一个含非目标与重叠的 calibration，把选策略改成预注册的拒绝感知目标，并在一个全新的独立 eval split 上重评一次**。旧 frozen pilot 的 heldout 不再读取，保持 T1/T2 历史证据不变。

## Plan

1. 先写 `test/activity-rejection-calibration.test.ts` 具名红先行：拒绝感知选择器、calibration 支撑检查、组隔离检查、以及四项负控（缺非目标支撑、heldout 祖先混入、同 hash 跨 split、只改名复用）。再改 `activity-policy.mjs` 的 `selectPolicy` 接受显式目标。
2. 新增 `build-pilot-manifest.mjs`：从私有 recipe 生成 v2 manifest。calibration 必须含 (a) 目标单人、(b) 非目标单人、(c) 目标×非目标合成重叠（-5/0/5/10 dB）；eval2 独立生成同类场景。**所有 calibration 与 eval2 的 parent 组必须与旧 heldout 组（source-2、B/C 原始组、source-window-auxiliary-1）以及彼此互不共享祖先或字节 hash**；不足即按 `insufficient-disjoint-groups` 停车，不降级凑数。
3. 预注册选择目标并写入 v2 spec：在 calibration 上以「目标保留 ≥ 0.95（P0 ≥ 0.97）约束下最小化独占非目标保留秒数」选阈值，网格与 window/hangover 沿用现有常量；目标与网格必须在看到任何 eval2 分数前冻结。缺任一约束列即 `activity-calibration-rejection-support` 非零拒绝。
4. 真实三臂运行到 `--out evidence/continuous/activity-gate-rejection-calibration.json`（**不改写 AC-017 使用的 canonical `activity-gate-evaluation.json`**），新锁 L3 先于 eval2 首次模型调用落盘，checker 随后 exit 0。报告必须写明：这是第几次访问、旧 heldout 未被再读、eval2 与 calibration 的组隔离证据、以及 calibration→eval2 的差距。
5. `--rebuild` 从缓存重建同一 stable 摘要；`npm run typecheck` 与 scope-and-privacy 过滤通过。

## Acceptance Criteria

- [x] `node --import tsx --test test/activity-rejection-calibration.test.ts` 退出 0；具名子测实际执行，覆盖拒绝感知选择器在「高召回但高泄漏」calibration 上选出更严阈值、`activity-calibration-rejection-support` 与 `insufficient-disjoint-groups` 的 fail-closed、以及「heldout 祖先混入 / 同 hash 跨 split / 仅改名复用 / 无泄漏约束」四项负控非零拒绝。
- [x] `node tools/experiments/continuous/build-pilot-manifest.mjs --recipe "$WESEP_REJECTION_RECIPE" --out "$WESEP_PILOT_V2_MANIFEST"` 退出 0，且 `node tools/experiments/continuous/validate-manifest.mjs --manifest "$WESEP_PILOT_V2_MANIFEST"` 退出 0；v2 calibration 含 ≥1 非目标单人记录与 ≥4 条覆盖 -5/0/5/10 dB 的合成重叠记录，eval2 与旧 heldout、calibration 三方组两两不相交；构建收据记录每个 parent 的组、区间、增益与整文件 SHA-256。
- [x] v3 spec 的字节已由人 yale 确认并与 recipe 一起固定：`spec-v3.json` SHA-256 `37bcb6ef…af65271`、`recipe-v3.json` SHA-256 `b05fe65e…f47b6fc8`，且确认时间早于任何 eval2 评分；执行者只需核验该确认事实与两个 SHA，不得改写 status/approval、不得代签；该行由人工事实写入（待外部）
- [ ] `node tools/experiments/continuous/run-activity-gates.mjs --profile exploratory-pilot --pilot-contract "$WESEP_REJECTION_SPEC" --manifest "$WESEP_PILOT_V2_MANIFEST" --models "$WESEP_CONTINUOUS_MODELS" --private-out "$WESEP_REJECTION_PRIVATE" --out evidence/continuous/activity-gate-rejection-calibration.json` 退出 0，随后 `node tools/experiments/continuous/check-activity-gates.mjs --report evidence/continuous/activity-gate-rejection-calibration.json` 退出 0；真实 VAD-all/SV/diarization 三臂在 v2 calibration 选策略后于 eval2 各评估一次，报告含分场景召回/误收、最差组、严重错人个案与 calibration→eval2 差距，且明确记录旧 heldout 未被再读。
- [ ] 同一命令加 `--rebuild` 退出 0，stable 摘要与执行版逐字节一致，无新推理、无第二次 eval2 评分；缺失或篡改私有分数非零拒绝。
- [x] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/target-activity-gates.test.ts` 退出 0；仓内无音频/embedding/逐帧分数/逐字稿/私有路径索引，无音频上传、无付费或云服务、无生产 src/npm 接口变更。

## DoD

在 v2 语料上真实跑完三臂：calibration 选出的策略在 eval2 上给出可复核的分场景读数，拒绝感知选择目标与组隔离由 checker 从其私有产物重算验证，不再出现「阈值必然选到最松」的退化。允许结论仍是 no_go；那将是关于 CAM++/diarization 拒绝能力的真实上界，而不是语料设计的产物。不允许用 eval2 调参、不允许把旧 heldout 算作新证据、不允许在组隔离不足时降级凑数，也不允许改写 AC-017 的 canonical 报告或其证据。私有媒体与逐帧数据留仓外 0700/0600，仓库只存脱敏聚合。

## Touches

- tools/experiments/continuous/build-pilot-manifest.mjs (new)
- tools/experiments/continuous/activity-policy.mjs
- tools/experiments/continuous/run-activity-gates.mjs
- tools/experiments/continuous/check-activity-gates.mjs
- test/activity-rejection-calibration.test.ts (new)
- tools/experiments/continuous/manifest.schema.json
- tools/experiments/continuous/validate-manifest.mjs
- test/target-activity-gates.test.ts
- evidence/continuous/activity-gate-rejection-calibration.json (new)
- docs/experiments/activity-gate-rejection-calibration.md (new)
- tasks/gap-activity-gate-rejection-aware-calibration.md
- tools/experiments/continuous/activity-separability-preflight.mjs (new)
- test/activity-separability-preflight.test.ts (new)
- evidence/continuous/activity-separability-preflight.json (new)
- tools/experiments/continuous/activity-v4-preflight.mjs (new)
- test/activity-v4-preflight.test.ts (new)
- evidence/continuous/activity-v4-preflight.json (new)
- tools/experiments/continuous/activity-placement-label-preflight.mjs (new)
- test/activity-placement-label-preflight.test.ts (new)
- evidence/continuous/activity-placement-label-preflight.json (new)
- tools/experiments/continuous/activity-v4-preparation.mjs (new)
- test/activity-v4-preparation.test.ts (new)
- evidence/continuous/activity-v4-preparation.json (new)
- tools/experiments/continuous/activity-v4-calibration.mjs (new)
- test/activity-v4-calibration.test.ts (new)
- evidence/continuous/activity-v4-calibration.json (new)

## 边界与已披露局限

- 只用已授权本地素材做确定性裁剪/增益/混音合成，不新采集、不上传、不付费、不训练、不改生产。合成重叠不增加独立会话，也不能冒充自然重叠；自然环境/自然重叠仍为 unverified。
- 16.14s 级的小支撑问题靠增加 eval2 的独占非目标时长缓解，但**不允许**把不同祖先的素材混成一个「session」来虚增独立性；组数不足就停车。
- 本任务不修 sensitivity 语义（`max(primary, sensitivity)` 的并集实现），那是另一条独立工作；报告不得把现实现描述成「替换参考」的敏感性分析。
- 与 `gap-real-diarization-tse-cascade`（done）的关系：级联结论不受本任务影响；本任务只回答活动门能否在拒绝维度上被正确校准。

## Verification

该轴仍暗,理由:v3 确认字节及几何已核验；AC2 所需的显式 unknown-identity/overlap 验证分支尚未获准纳入 validator/schema，本轮无 eval2 推理、锁、重建或活动质量读数。

commit d2d01cf。

AC1 test command passed with 6 tests including stricter threshold, calibration rejection support, insufficient disjoint groups, heldout ancestor, same hash, renamed reuse, and missing leakage constraint。

typecheck passed；scope-and-privacy filter passed。

## Composition — EOT interferer decision (2026-12-31)

用户在被问及 v2 干扰素材来源时明确选择「用 EOT 干扰（可立即做）」。以下划分规则是预注册的，执行者不得按结果调整；目的之一是消除 T2 的「16.14 s 支撑 ⇒ 预算等价零容忍」问题。

- 干扰池：`source-policy-review-a6auxzbt/source-groups.private.json` 中 `groupingKey` 前缀为 `eot-declared-group:` 的 400 条 / 96 组（合计 5040.9 s）。全池 `speakerId` 为空，identity 记为 unknown。
- 划分（确定性、无序挑选）：把 96 个 groupingKey 按字典序排序；**前 48 组 → calibration，后 48 组 → eval2**；每侧组内按 `assetId` 升序取用，取到满足下表时长即止，不得跳过、不得重排、不得依据任何模型输出挑选。同一 `sha256` 不得出现在两侧。
- 目标池：`user_voice` 池中未被 source-1..6 引用、且 `groupingKey` 与 source-1..6 全不相同的录制；calibration 与 eval2 各取互不相交的组。
- 场景下限（每侧）：P0 目标单人 ≥120 s；P1 EOT 非目标单人（独占非目标）calibration ≥300 s、eval2 ≥600 s；P3 目标×EOT 合成重叠，-5/0/5/10 dB 各 ≥60 s，`id` 沿用 `overlap-snr-<db>` 约定；另含数字静音记录。全部重叠按 `linearGain` 显式记录，parent 区间与整文件 SHA-256 入 recipe。
- 预注册选择目标（写入 spec 并被 runner 消费）：`objective=min-exclusive-nontarget-kept-seconds`、`minTargetDurationRecallOverall=0.95`、`minTargetOnlyP0DurationRecall=0.97`；window/threshold/hangover 网格与 hysteresis 沿用现有 `CONVENTIONS` 常量，不新增取值。
- 预算沿用已批准值不变：误收 ≤0.5 s/非目标活跃分钟、≤6 事件/收听小时、整体 recall ≥0.90、P0 ≥0.95、P3 ≥0.85、onset p95 ≤0.25 s、offset p95 ≤0.30 s。
- 报告必须逐字包含以下 limitations：`english-interferer-rejection-likely-easier-than-chinese`、`eot-speaker-identity-unknown`、`eot-declared-group-is-not-certified-speaker-session`；并且不得把本轮结论表述为中文非目标拒绝率。
- 旧 frozen pilot 的 heldout（source-2、B/C 原始组、LibriSpeech 6930）**不得进入 calibration 或 eval2**，也不得在本任务中被重新读取；EOT 与 LibriSpeech 6930 不同池，天然满足。
- 私有产物根：`/home/yale/.local/share/wesep-continuous-private/activity-gate-rejection-<yyyymmdd>-<runid>`，0700/0600。

## ApprovalChangeLog

- 2026-12-31 / eot-interferer-composition：用户选择「用 EOT 干扰」并批准上述预注册划分。本轮只经 ABI 追加 composition、把 AC3 由「人从零撰写 spec」澄清为「执行者按 composition 生成、人确认字节」（仍是（待外部）、仍未勾），不改其余 AC/DoD/Touches、不勾任何 AC；随后由主会话 recover 重发。执行者仍须先把 rejection-aware 选择器接进 runner（当前 `selectPolicy` 第三参未传，分支尚未被调用）并补 build-pilot-manifest.mjs。

## Verification — 2026-12-31 follow-up

- AC1 focused command passed: 6 tests.
- AC6 typecheck passed, and the scope/privacy filtered test passed.
- `worker-driver verify-run` was not evaluated because no scoped command was declared.
- `verify-rerun` was not evaluated because the required state was missing.
- AC2/AC4/AC5 inputs remain unset: `RECIPE`, manifest, spec, models, and private output. The manifest builder is absent.
- The runner still invokes `selectPolicy(calibration, frozen)` without the target argument. Runner output targets the canonical `activity-gate-evaluation.json`.
- The available `source-policy-review-a6auxzbt/source-groups.private.json` declares `draft_review_only` and `scoringAuthorized:false`. No EOT media scoring or eval2 scoring was performed.
- AC3 still requires human byte confirmation.

## Frozen v2 recipe and pending spec (2026-12-31)

协调者按 Composition 生成了确定性配方与 spec 草案，位于私有根 `/home/yale/.local/share/wesep-continuous-private/activity-gate-rejection-spec-20261231`（0700/0600）。**执行者必须原样消费这些字节，不得重新挑选素材、也不得自行另写 spec。**

- `recipe.json` 整文件 SHA-256 = `551dbacb7ae33194fe5e1f6cb8276134baf64e7003dce306774ae9abb4b41ec1`
- `spec-v2.pending.json` 整文件 SHA-256 = `1157d90564673ad90732e8b0ebcc2f0e65dc86618442aef0a48bc3ac0c99b2b6`；其 `contractSha256` = `90f86a568c2dd947b36229306310e153658bb6e52c8c2a241347932dc3db9c81`，`recipeSha256` 与上条一致。
- 规模：EOT 96 组 48/48 划分；calibration 非目标独占 330.2 s、目标单人 136.7 s；eval2 非目标独占 623.0 s、目标单人 159.1 s；P3 四档 SNR 各 20 s，两侧同内容不同 SNR（配对）。
- `spec-v2.pending.json` 仍为 `status=pending_human_confirmation`、`approval=null`；执行者**不得**改写该状态。
- 关于 `source-groups.private.json` 的 `draft_review_only` / `scoringAuthorized:false`：本配方只把它当作分组与字节勘验的参照来源，不据此取得评分授权；评分授权来自本任务已批准的 composition 与将写入 `spec-v2` 的人工确认。若执行者认为该标志构成阻断，必须把冲突写到正文并停泊，不得静默改用其它素材。

`build-pilot-manifest.mjs` 必须：读 `recipe.json` 并校验其 SHA-256；按 `mixRule` 从原始 WAV 计算线性增益并把实测增益写进收据；任何与 recipe 不符的输入（改 path、改 range、增删记录）一律 `recipe-drift` 非零拒绝；产出的 v2 manifest 需通过 `validate-manifest.mjs` 与真实记录上的 `assertDisjointEvaluationSplits`。

## ApprovalChangeLog

- 2026-12-31 / frozen-v2-recipe：协调者按已批准 composition 预生成确定性配方与 spec 草案，并把 SHA 固定进正文。本轮不改 AC/DoD/Touches、不勾 AC、不把 spec 标为已确认；AC3 仍待人对 `spec-v2.pending.json` 字节确认。

## Human Confirmation — v2 spec (2026-12-31)

用户在被问及「v2 三项（划分/目标录音名单/口径）是否确认」时明确选择「确认 v2（三项都行）」。

- 已生成 `spec-v2.json`（`status=human_confirmed`，`approval.messageText` 原文即上句，attestation 明示为助手记录的活动会话选择、非人类加密签名），路径与 pending 版同目录；**确认后整文件 SHA-256 = `ae5ec6ed764d637b0e0c48d8190faf585c39a4e455e1c5ef549d61041132aeca`**。
- `contractSha256` 与 `recipeSha256` 在确认前后不变：分别为 `90f86a568c2dd947b36229306310e153658bb6e52c8c2a241347932dc3db9c81` 与 `551dbacb7ae33194fe5e1f6cb8276134baf64e7003dce306774ae9abb4b41ec1`。
- 执行者此后必须使用 `spec-v2.json`（不得使用 pending 版、不得改写 status 或 approval），并在运行收据里记录该文件 SHA。
- AC3 因此具备可核验的确认证据；但 AC3 的勾选仍应在真实运行与 checker 通过后由执行者依据证据完成，本段只记录确认事实，不代勾。

## Evidence — 2026-12-31 continuation preflight

以下记录为协调者提供的已验证 continuation preflight 证据；本次 ABI 更新不代表重新运行这些命令，也不构成新的素材授权或人工确认。

1. 复用既有 worktree `/data/home/yale/work/wesep-js-worktrees/gap-activity-gate-rejection-aware-calibration`，保留既有 selector 实现，并已 merge develop；`docs/experiments/activity-gate-rejection-calibration.md` 已在 commit `ea048d8` 记录详细读数。
2. AC1 focused command 退出 0，6 pass / 0 fail / 0 skip。AC6 `npm run typecheck` 退出 0；scope-and-privacy filtered test 退出 0，3 pass / 0 fail / 0 skip。原有复选框状态保持不变，仅 AC1、AC6 已勾，合计 2/6。
3. AC2 的原文 builder 命令已用 frozen recipe 尝试执行，预期输出为当时不存在的 worktree-local `/data/home/yale/work/wesep-js-worktrees/gap-activity-gate-rejection-aware-calibration/.quay/rejection-v2-manifest.json`：退出 1，`MODULE_NOT_FOUND`（builder 缺失）。随后针对该预期输出执行 `validate-manifest`，退出 1，`CAUSE=manifest-unreadable` / `scoringStarted=false` / `testAudioRead=false`。manifest 未构建成功；AC4/AC5 未执行；runner 仍为原始双参 `selectPolicy(calibration, frozen)` 调用及 canonical output-only guard。
4. Fresh-context 独立 metadata-only audit 仅读取两个 JSON：14 scenes / 150 placements，未读取 WAV 或旧 caches。核验 `spec-v2.json` 为 4615 bytes，整文件 SHA-256 `ae5ec6ed764d637b0e0c48d8190faf585c39a4e455e1c5ef549d61041132aeca`；`recipe.json` 为 64793 bytes，整文件 SHA-256 `551dbacb7ae33194fe5e1f6cb8276134baf64e7003dce306774ae9abb4b41ec1`；pinned refs 一致。存量确认的 `recordedAt=2026-12-31T13:05:00Z` 存在，本会话不据此推断任何新授权。按最新任务说明，AC3 仍须真实执行/checker 通过后才可勾选，本次保留未勾。
5. Frozen montage 的声明 extent 与最后 placement 结束时间存在冲突：`p0-target-montage` 136.74 s → last_end 139.74 s（+3 s）；`p1-nontarget-montage` 330.2 s → 344.7 s（+14.5 s）；`eval2-p0-target-montage` 159.09 s → 165.09 s（+6 s）；`eval2-p1-nontarget-montage` 623 s → 652.5 s（+29.5 s）。声明 duration 是 content 时长之和，未计入 0.5 s gaps；8 个 placements 超出 extent，其中 4 个完全位于 eval2 P1 extent 之外。immutable-input contract 未授权修改 offsets、裁剪 sample ranges 或延长已批准 scene extents。另有两个 range 在 16 kHz 下比声明 duration 多一个 sample：315201 samples / 19.7 s，以及 62401 samples / 3.9 s；rounded-duration 的优先语义须由 owner 裁定。
6. Composition 要求 P3 每个 split、每档 SNR ≥60 s，但 immutable confirmed spec/recipe 均为每档 20 s；最新字节确认未明确调和该要求。需要 owner 裁定或修正后重新冻结输入，不得由 worker 修改要求或数据来消除冲突。
7. `--verify-run` process exit 0，但 classification 为 `not-evaluated/no-scoped-command-declared`；`--verify-rerun` process exit 0，但为 `not-evaluated/verify-state-missing`。Registry `--check` exit 1，known-sample carrier 在此非 Quay workspace 缺失；`--scan` exit 0，0 refs / 29 carriers / universe 0，不是 green gate。未执行 full suite 或 fan-in；无 inference、无 old-heldout 媒体重读、无 private mutation、无 canonical report overwrite，也未生成 aggregate JSON。

## Needs-Human

- 阻碍原因：owner 必须在 eval2 前裁定 montage extent/content-duration 与 range rounding 语义，并解决 P3 20 s 对 60 s 的 immutable-freeze 冲突；当前不能诚实勾选剩余 AC。
- 请求裁定：请提供修正后的 recipe/spec 并给予新的明确确认，或通过 task contract 明确调和当前设计与原有要求，并规定精确的 clipping/extension 语义；不得由 worker 单方面弱化要求、改变冻结输入、代签批准或把未执行项记为通过。

## Recipe v3 — 两项真实缺陷已修，v2 作废 (2026-12-31)

执行者在 preflight 中拒绝继续是对的，它发现的两个问题都真实存在于协调者生成的 v2：

1. **montage extent 与 placements 不一致**：v2 把 `durationSeconds` 写成内容时长之和，但 placements 之间插了 0.5 s 间隔，导致 `eval2-p1-nontarget-montage` 声明 623 s 而最后一个 placement 结束于 652.5 s，8 个 placement 越界、其中 4 个完全在 extent 之外。scorer 用 `durationSamples/16000` 作场景时长，这会直接判 `activity-scores` 或产生错误切窗。
2. **P3 每档 20 s 与本任务 Composition 的「每档 ≥60 s」冲突**，且 v2 里两处 sample range 比声明时长多一个 sample（`round()` 与帧数不一致）。

v3 的修法（全部为协调者侧数据生成，不涉及模型或评分）：

- 全流程改为 **sample 精确**：所有时间轴用 16 kHz 整数样本；相邻 placement 固定间隔 8000 样本；**场景 extent = 最后一个 placement 的结束样本**，不再用内容求和。
- P3 每侧每档 SNR 的目标与干扰内容各 **60.0 s**（满足 Composition），四档复用同一内容以保证配对；场景 extent 由 60 s 内容加内部间隔决定。
- 规模：P1 非目标内容 calibration 310.0 s / eval2 620.0 s；P0 目标内容各 130.0 s；跨侧 sha256 交集 0；目标录音 30 条（同一规则、同一池）。
- 自检：`extentViolations=0`、`rangeMatchesDuration=true`。

新冻结字节（`recipe-v3.json` / `spec-v3.pending.json`，私有根同目录）：

- `recipe-v3.json` SHA-256 = `b05fe65e9740916668e9ac664ac7b6129a66878e95ec4800020ec0daf47b6fc8`
- `contractSha256` = `a22240ae5fdaa9d5aea1c2d32d6568cc068c024c4399820c15b5f939c6321ed8`
- `spec-v3.pending.json` SHA-256 = `c0c2c7a9844d5dd0df89a2d3f10dfd31c8b3d339bed2bc120c0f0d8d0374cb43`

`spec-v2.json`（`ae5ec6ed…`）与 `recipe.json`（`551dbacb…`）**作废**，仅留作历史；执行者不得再使用。`spec-v3.pending.json` 维持 `pending_human_confirmation`，需人重新确认字节后才能置 `human_confirmed` 并重发本任务。

## Human Confirmation — v3 spec (2026-12-31)

用户在被问及「v3 的修订是否确认」时明确选择「确认 v3（推荐）」。此前 v2 的确认（`ae5ec6ed…`）因 extent 与 P3 两项真实缺陷作废，不构成本轮授权。

- `spec-v3.json`：`status=human_confirmed`，`approval.messageText` 原文「确认 v3（推荐）」，attestation 明示为助手记录的活动会话选择、非人类加密签名。
- 确认后整文件 SHA-256 = `37bcb6ef25ce516340b8d7c07dd2a3afd618f3efcf142e2282244230faf65271`。
- `contractSha256` = `a22240ae5fdaa9d5aea1c2d32d6568cc068c024c4399820c15b5f939c6321ed8`；`recipeSha256` = `b05fe65e9740916668e9ac664ac7b6129a66878e95ec4800020ec0daf47b6fc8`（与 `recipe-v3.json` 整文件一致）。
- 执行者自本条起必须使用 `spec-v3.json` + `recipe-v3.json`；`recipe.json`、`spec-v2.json`、`spec-v2.pending.json`、`spec-v3.pending.json` 全部作废，仅作历史，不得读取或改写。

## Evidence — confirmed v3 compatibility preflight

以下为协调者提供的 continuation 验证记录及主会话与独立 fresh-context auditor 的复核结果；本次 task ABI 更新不代表本代理重新运行命令，不构成新的素材授权、人工确认或对 status/approval 的修改。

1. 复用既有 worktree `/data/home/yale/work/wesep-js-worktrees/gap-activity-gate-rejection-aware-calibration`；docs-only continuation commits 为 `c8f6467` 与 `9697708`。
2. 主会话与独立 fresh-context auditor 分别重算并确认冻结输入：`/home/yale/.local/share/wesep-continuous-private/activity-gate-rejection-spec-20261231/spec-v3.json` 为 4559 bytes，整文件 SHA-256 `37bcb6ef25ce516340b8d7c07dd2a3afd618f3efcf142e2282244230faf65271`；同目录 `recipe-v3.json` 为 84413 bytes，整文件 SHA-256 `b05fe65e9740916668e9ac664ac7b6129a66878e95ec4800020ec0daf47b6fc8`；Python-canonical contract SHA-256 `a22240ae5fdaa9d5aea1c2d32d6568cc068c024c4399820c15b5f939c6321ed8`。现有 metadata 为 human_confirmed/approved，`recordedAt=2026-12-31T13:40Z`，保留原始 v3 确认消息「确认 v3（推荐）」。本 continuation 前及期间均无 eval2 评分，确认先于评分；未改写 status/approval，未代签。
3. CURRENT AC3 只要求核验既有 v3 确认事实与 hashes，以上独立复核满足其当前文字，因此仅勾 AC3；不把历史 v2 段落的 after-run/checker 条件套回已修订的 AC3。AC1/AC6 原勾选保持，AC2/AC4/AC5 保持未勾，合计 3/6。
4. v3 已解决旧 extent/P3 异议：14 scenes / 186 placements 几何全部有效；每侧 P0 130 s，P1 calibration 310 s / eval2 620 s，P3 每 role / SNR / side 60 s。metadata-only source-review join 中全部 129 parents 的 metadata paths/hashes/ranges/rates 相符；calibration/eval2 group/hash intersection 为 0。此结果仅为 metadata 关联与配方几何核验，**不是实际 asset 字节或 old-heldout 隔离证明**。
5. AC1 focused selector 测试 6/6 pass；`npm run typecheck` exit 0；AC6 scope-and-privacy 测试 3/3 pass。
6. Literal AC2 builder 命令 exit 1，`MODULE_NOT_FOUND`；针对不存在的 manifest 运行 validator exit 1，`CAUSE=manifest-unreadable`，无 scoring、无 test audio read。精确 v3 spec 经当前 `admitPilotInputs` 拒绝，`CAUSE=pilot-approval-digest`。本地 engineering registry `inspectModels` 准入 vad/sv，`blocked=[]`；未进行 inference。
7. Scoped two-file `target-activity-gates` + `continuous-pilot` regression exit 1：42 tests，30 pass / 4 fail / 8 skip。3 个真实 T2 positive 子测因 `activity-code-drift` 失败，外层 tamper arm 因此前 drift 失败。**更正此前“在读取历史 scores 前停止”的过强表述**：`check-activity-gates.mjs:26` 在 source drift 检查（line 29）之前调用 `artifactHashes(dest)`，且 `ARTIFACTS` 包含历史 heldout-inference/heldout-scores；因此这些 real-cache regressions 为完整性检查读取并 HASH 了既有历史 inference/score cache BYTES，随后才因 drift 停止，未解析/重放 calibration/heldout inference 或评分。未读取 old-heldout media、未调用模型、未修改历史 private evidence；不得据此声称从未读取历史 cache 字节。
8. verify-run / verify-rerun 分别为 `not-evaluated/no-scoped-command-declared` 与 `not-evaluated/verify-state-missing`；anti-drift 通过 3 files；registry check exit 1（known-sample 缺失），scan 为 0 refs / 29 carriers / universe 0；delta exit 3、`not-evaluated`，不是 pass。
9. 无 full suite/fan-in，无 manifest/media output、inference、eval2 access、锁、rebuild 或 aggregate；无 canonical report/evidence 变更。本轮仅记录兼容性 preflight，尚无活动质量读数。
10. 最终 documentation commit 为 `7b6cf52`（在 `c8f6467`、`9697708` 之后），均为 docs-only。协调者提供的最终 source/canonical 检查：`diff develop -- evidence/continuous/activity-gate-evaluation.json src package.json` exit 0；committed docs 后 anti-drift 为 OK、3 files / 9 globs；`ls-files -u` 为空。本代理未重新运行这些命令。
11. Direct exported `validateManifest` 的 in-memory synthetic otherwise-valid legacy fixture 到达 `manifest-asset-unreadable`（semantic control）；只改 `identityConfirmed:false` 得到 `manifest-identity`；只改为 simultaneous target/nonTarget `[0,1]` labels 得到 `manifest-annotations`；只改 `split:'eval2'` 得到 `manifest-shape`。四项 expected causes 断言均通过，无 fixture files/media/model outputs 写入。这些控制证明 legacy admission 不兼容，而不只是 builder 缺失；不是 v3 corpus acceptance。

## Needs-Human — additive admission contract decision

- 阻碍原因：immutable v3 数据与既有 approval 已不再阻塞；当前 AC2 CLI 仍要求 legacy manifest validator/schema 的 confirmed identities 与 target/nonTarget annotation 互斥，而已批准 v3 明确要求 EOT identity unknown 与 P3 overlap。validator/schema 不在现有 Touches 中；需要 owner 裁定是否授权窄范围、按版本分派的 v3 admission 扩展，或提供现有已授权 bridge。此为新增 admission contract 的范围裁定，不是重新请求 v3 字节确认。
- 请求裁定：授权 narrow version-dispatched v3 admission extension 并保留 legacy strict branch，或提供可消费的现有 authorized bridge；不得编造 identities/session ids，不得删除 overlap，不得修改冻结 v3 数据或 approval 来迎合 legacy validator。unknown identity 是 owner 已批准的 exploratory assumption，不是新的 v3 数据批准请求。
- 普通剩余实现：builder、选择目标 wiring、新 runner/checker/report/rebuild；AC2/AC4/AC5 保持未勾。
- 历史兼容性边界：现有 policy delta 已破坏 T2 full-source binding；可用有限、精确字节固定的 historical replay 修复且不重写 T2 evidence，不得接受任意 hashes 或忽略 drift。
- 旧 heldout 读取边界待澄清：上述 integrity-only historical cache byte reads 已明确披露；请 owner 明确“旧 heldout 不再读取”是否连 recorded-cache integrity checking 也排除。在裁定前，执行者不得作无条件的 never-read-old-heldout-cache 声明；此项不改变 AC3 已确认且早于任何 eval2 model scoring 的事实，本轮无 eval2 access。

## Human Decision — v3 admission extension (2027-01-01)

执行者指出的是真冲突：现有 `manifest.schema.json` 把 `schema` 钉在 `wesep-continuous/manifest@1`，且 `validate-manifest.mjs:84` 要求 target 与 nonTarget 区间**互斥**——这两条都无法表达已批准的 v3（EOT identity unknown、P3 里目标与干扰在同一时间轴上重叠）。这不是 v3 数据有问题，是校验器只支持旧版。

裁定：

- **授权窄范围、按版本分派的 admission 扩展**：新增 `manifest@2` 分支，允许 (a) `identityConfirmed=false` 且必须携带显式 `identityBasis` 标签（EOT unknown），(b) `annotations.target` 与 `annotations.nonTarget` 在 @2 下可以重叠（P3 合成重叠），(c) 允许 `speakerIds` 为空。**`manifest@1` 的严格分支逐字保留、不得放宽**，legacy 负控仍然必须非零拒绝。
- 不得编造 identity/session id，不得删除 overlap 标注，不得为迁就校验器改动已冻结的 v3 recipe/spec 字节。校验器扩展只做"能否表达"，不做"是否够好"。
- **关于旧 heldout 缓存**：允许对已记录缓存做 **integrity-only 的字节读取**（重算 hash、核对字节），但必须显式标注为 integrity check，且不得据此重新评分、重新推理或重新曝光 heldout 内容；AC3 的"确认早于任何 eval2 评分"陈述不受影响。除此之外不得声称"从未读取旧 heldout 缓存"。
- 上述两项不改变 AC/DoD/预算/冻结输入，也不构成对 v3 字节的重新批准。

## ApprovalChangeLog

- 2027-01-01 / v3-admission-extension：用户要求推进；owner 裁定授权 manifest@2 版本分派扩展（legacy @1 不变）、允许 integrity-only 旧缓存字节校验。对应把 `manifest.schema.json` 与 `validate-manifest.mjs` 加入本任务 Touches；AC2 仍需真实 builder+validator 通过，AC4/AC5 仍需真实运行与 rebuild。

## Evidence — 2027-01-01 admission implementation and live run

以下为协调者提供的实际执行、主会话复核及独立 checker agent 证据；本次 task ABI 更新不代表本代理重新运行命令，不构成新的素材授权、人工确认或对冻结 spec/recipe/status/approval 的修改。保留全部历史正文与 owner decisions；旧 preflight 的失败和未执行记录为当时快照，不删除或改写。本次仅新勾 AC2，保留 AC1/AC3/AC6，AC4/AC5 仍未勾；六条 AC 定义、Plan、DoD、Touches 与任务 status 均不变。

1. 继续使用既有 worktree `/data/home/yale/work/wesep-js-worktrees/gap-activity-gate-rejection-aware-calibration`。实现已提交为 `df32c14`（8 files），当前任务分支包含最新 develop。
2. 实际 AC2 builder 命令 `node tools/experiments/continuous/build-pilot-manifest.mjs --recipe /home/yale/.local/share/wesep-continuous-private/activity-gate-rejection-spec-20261231/recipe-v3.json --out /home/yale/.local/share/wesep-continuous-private/activity-gate-rejection-v3-20270101/manifest.json` exit 0，原样消费精确冻结的 recipe-v3.json；literal 独立 CLI `node tools/experiments/continuous/validate-manifest.mjs --manifest /home/yale/.local/share/wesep-continuous-private/activity-gate-rejection-v3-20270101/manifest.json` exit 0。主会话 admission 也独立通过。
3. 实际 manifest 共 16 records：enroll 2 / calibration 7 / eval2 7。整文件 SHA-256 `59e7cf2420d45c317b84ceab2d46a02e2866ce4673216cb1f5b8c6a8116b50f3`；content SHA-256 `1076e089a035d67027ac8310a9c77670ad7eabffb4f77eeb5beface61b903843`。split isolation 为 calibration 25 / eval2 31 / old-heldout 3 groups，祖先与字节均不相交。以上实际 builder、独立 validator 与 admission 证据满足 AC2，故仅将 AC2 从未勾改为已勾，总计 4/6。
4. 28 focused tests exit 0；`npm run typecheck` exit 0；主会话 32 privacy/history/v3 tests exit 0；独立 checker agent 53 scoped tests pass，并复核 ordering。以上均为 scoped 验证，不声称执行 full suite 或取得活动质量轴读数。
5. Historical T2 mode 为 `sealed-historical-integrity-only`：只验证 exact pins 与 opaque caches，不解析历史内容、不读取历史媒体、不做历史 inference 或 rescore。保留此前 integrity-only 历史 cache 字节读取披露，不作 never-read-caches 声明，不改写 T2 evidence。
6. CURRENT（最终结果更正）：真实 runner 已在后台启动一次；校准推理已完成，0/18候选满足预注册召回约束，未写锁/预约，eval2未执行。本次不声称 AC4 checker/三臂评估已通过，不声称 AC5 rebuild 已通过，不作完成或 eval2 质量结论。AC4/AC5 保持未勾；原先维持 ready 的快照由下方最终停车记录取代，本次最终状态为 needs-human，未调用 lifecycle、gate 或 full suite。

该轴仍暗,理由:本轮已验证语料准入与负控；校准推理已完成，0/18候选满足预注册召回约束，未写锁/预约，eval2未执行。

## Evidence — 2027-01-01 final calibration feasibility audit

以下为协调者提供的实际 runner 终态、独立 calibration/VAD audit 与最终回归证据；本次 ABI 更新仅记录这些证据及明确请求的停车，不代表本代理运行命令，不构成新的素材授权、人工确认或冻结合同变更。保留全部 AC 定义、既有 owner decisions 与历史证据；AC1/AC2/AC3/AC6 保持已勾，AC4/AC5 保持未勾，总计 4/6。此前新增的运行中表述已据实际终态更正。

1. 实际 runner 启动一次并结束，exit 1，`CAUSE=activity-calibration-rejection-support`。CALIBRATION INFERENCE DID RUN：校准推理已完成；最终实验字段 `scoringStarted:false` 仅反映完整最终实验未完成，不得解释为没有做 calibration inference。最终 report 为 `not_evaluable`，不是 eval2 质量 `no_go`，也不是完成。
2. 独立 support guard PASSES。审计从已保存 calibration 通过 `applyPolicy` 重算全部 18 个候选，并以直接区间交集作独立交叉核验，误差 ≤1e-7：`feasible=0/18`。最佳 SV target `149.80/192.80 = 0.7769709543568466`，P0 `46.84/58.24 = 0.8042582417582422`，参数为 window 1.5 / threshold 0.3 / hysteresis 0.05 / hangover 0.2，false keep 34.26 s。预注册 overall/P0 floors 0.95/0.97 保持 immutable；不是缺支撑，而是当前冻结网格无可行候选。
3. VAD baseline overall recall `0.9364107883817426`、P0 recall `0.9189560439560444`；描述性的 all-VAD +0.2 s envelope 为 overall `0.9389004149377593`、P0 `0.9268543956043956`，仍低于两项 floor。这只是 calibration coverage 的描述性上界核验，不是新批准的实验臂。独立审计无模型调用、无 eval2 访问或评分。
4. invocation artifact SHA-256 `addf0d8bde1cdf7ecb703b9dd9c2eaf83cbf58f479b25c2d3ded23d186831478`；calibration cache SHA-256 `98213429338631e57264953d0b37252fbde9f76bd7d6a134cb0a0c277795a879`。运行身份 sherpa 1.13.8，threads 1，svCalls 15005，vadCalls 23112，cacheHits 0；started `1798767674100743297` ns，finished `1798767853550506686` ns，calibration inference 约 179.45 s。
5. 未写 lock、reservation、eval2 scores 或 completeReceipt；eval2 未执行。显式 root checker exit 1，`activity-report-incomplete`；不带 `--out` 的 rebuild exit 1，`activity-rebuild-missing`，原始拒绝产物保留，无新推理。AC4/AC5 真实未满足，不将 fail-closed 停止当作其通过。
6. 实际运行后 code、contract 与 budgets 均未变。最终主会话回归 28 calibration / 32 privacy-history-v3 / 27 legacy controls / 21 locator tests 均通过，typecheck exit 0。iterative verifier 分别为 `not-evaluated/no-scoped-command-declared` 与 `not-evaluated/verify-state-missing`，不是 pass。无 suite、无 fan-in、无 green cache。
7. `/data/home/yale/work/wesep-js-worktrees/gap-activity-gate-rejection-aware-calibration/docs/experiments/activity-gate-rejection-calibration.md` 保存 18-row 脱敏 aggregate。私有产物仍留在仓外；历史 T2 cache 的 integrity-only 字节读取披露保持，不声称 never-read-caches，不解析历史内容、不读历史媒体、不做历史推理或重评分、不改写 T2 evidence。

- L_D calibration: feasible_candidates=0; grid_candidates=18; eval2_evaluations=0
该轴仍暗,理由:架构轴未独立量化；校准失败是当前冻结模型/活动覆盖与召回合同不可行的实测，不是eval2质量通过。

## Needs-Human — calibration feasibility decision (2027-01-01)

此前 admission 范围冲突与准入阻碍已解决，AC2 已满足；当前阻碍是实测冻结候选网格为空，无法在不改变已批准合同的前提下选出策略并继续独立 eval2，AC4/AC5 因此真实未满足。本次按明确请求以 expectedStatus=ready 的 CAS 将任务停泊为 needs-human，不是 done，也不是自动 retreat。

需要 owner 裁定：(a) 保持本轮停止，并另行明确批准 VAD/活动覆盖/模型变更；或 (b) 批准一份新的预注册 selection contract。执行者不得自行降低 0.95/0.97 floors、改变 grid/spec、使用 eval2 调参或评分，也不得勾选 AC4/AC5。冻结输入、预算、AC/DoD 与全部既有 owner decisions 不因本次停车而放宽；在 owner 作出新的明确裁定前不继续实验。

## Owner analysis — why the grid is empty (2027-01-01)

执行者报告的“冻结候选网格为空”经协调者复算属实，且已定位到材料而非参数：

- 用 `activity-gate-rejection-20270101-run1/calibration-inference.json` 重算，P0 目标 montage 的 2829 个有声窗对 ref3 的余弦：p10 **0.072**、中位 **0.305**、最大 0.646；对 ref4 中位 0.282。EOT 非目标 5463 窗：中位 **0.113**、**最大 0.414**（ref4 最大 0.484）。
- 也就是说：目标的中位相似度只有 0.30，而非目标的**上尾**到 0.41–0.48。在 {0.3,0.5,0.7} 网格上，0.3 只能留住约一半目标窗，0.5 几乎全灭；floors 0.95/0.97 在任何一个格点都达不到 ⇒ 可行集为空。
- 进一步按 clip 看 6 条目标录音的**质心互相似**：{0422,0423,0426} 之间 0.67–0.86，{0416,0421,0425} 之间 0.43–0.50，跨组 0.33–0.45。**目标池内部至少分成两个簇**，即"目标"素材并非单一说话人/单一通道一致。

结论：这不是"阈值选得不对"，也不该靠降 floor 解决。真正要先解决的是**目标池的一致性与打分方式**。

裁定：

- **不降低 0.95/0.97 floors，不改网格，不用 eval2 调参。**
- 在重冻 v4 之前，先做一次**有界的可分性预检**（新私有根，允许对已选目标/EOT 片段跑 CAM++ 嵌入，不跑 TSE、不做 eval2 评分）：
  1. 对全部 30 条目标录音做聚类，报告簇数、各簇大小与纯度；
  2. 离线比较三种判定方式：(a) 单窗 raw cosine 阈值、(b) 簇质心匹配（diarization 式）、(c) 分数归一化（以 EOT 为 cohort 的 AS-norm）；
  3. 给出每种方式在"目标召回 ≥0.95/0.97"约束下能达到的最佳非目标接受率，明确 v3 目标池是否可用；若不可用，给出最小可行修正（例如剔除不属目标簇的录音、或改用多录音平均注册）。
- 预检产出后由 owner 决定 v4 composition，并重新走一次字节确认；在 v4 确认前 AC4/AC5 保持未勾、不跑 eval2。

## ApprovalChangeLog

- 2027-01-01 / separability-preflight：owner 依据实测余弦分布与簇结构，判定空网格源于目标池一致性与打分方式，授权一次性可分性预检（不跑 TSE/eval2、不降 floor、不改网格），并规定 v4 需重新确认字节后才可跑 AC4。

## Owner addendum — label granularity vs window (2027-01-01)

预检必须同时解释第二个事实：独立 audit 的 VAD baseline 在 calibration 上只有 overall 0.936 / P0 0.919，**比 SV 臂还高但仍低于 0.95/0.97**。查 manifest 可见原因：`p0-target-montage` 的 target 标注总长只有 58.24 s（不是 130 s 的 montage 时长），且由大量极短片段组成（如 `[2.60,2.64]`、`[2.72,2.84]`）。

这意味着：**在 1.5 s 窗 + 0.3 阈值的门控下，召回率的天花板由标注粒度决定，而不是由 SV 决定**——任何 0.5–1.5 s 窗口都不可能"保住" 0.04 s 的目标片段的边界。因此 v3 的 floors 在当前标注下**结构性不可达**，空网格有两个独立原因：目标片段过碎 + 目标池不单一人。

预检报告必须额外给出：

1. calibration 上 target 标注片段的长度分布（p50/p90/max、<0.5 s 的片段占比与它们占总 target 时长的比例）；
2. **VAD-all 召回天花板**（即最宽松臂能到多少），作为"该语料是否可能满足 floors"的准入闸；若天花板 < floor，直接判 `labels-incompatible-with-window`，不再做 SV 网格搜索；
3. 修法建议（二选一或并列）：按预注册的 0.2 s 合并规则合并 target 片段后重算；或只保留 ≥0.5 s 的目标片段并在报告中披露覆盖率损失。两者都属于 v4 冻结内容，需 owner 确认后才可执行。

## Evidence — 2027-01-01 stage-zero label/VAD admission preflight

以下为协调者提供的执行、独立审计与最终验证记录；本次 ABI 更新仅记录所提供事实，不代表本代理重新运行命令或独立核验代码，不构成新的素材授权、人工确认或冻结合同变更。全部既有 AC 文字/勾选、owner sections 与 Touches 保留；AC4/AC5 仍未勾，合计 4/6。

1. 任务分支实现 commit `541e6b5`，文档 commit `52500c3`。新增 cache-only `tools/experiments/continuous/activity-separability-preflight.mjs`、`test/activity-separability-preflight.test.ts`、脱敏 aggregate `evidence/continuous/activity-separability-preflight.json`。本轮仅完成 label/VAD stage；全部 30 条目标录音聚类与 raw cosine / centroid / AS-norm 三方式比较均未执行，不声称完整 separability preflight 已完成。无新私有推理根、模型调用、媒体读取、eval2 或 label transformations。
2. 精确原始 invocation/cache/manifest pins 已核验未变，original inference code map 相符。calibration target labels：overall n=942、target=192.80 s、p50=0.12 s、p90=0.44 s、max=3.46 s；<0.5 s 为 861 条（91.4013%），duration=122.20 s（63.3817%）。P0 n=318、target=58.24 s、p50=0.08 s、p90=0.44 s、max=3.46 s；<0.5 s 为 293 条（92.1384%），duration=32.52 s（55.8379%）。
3. VAD baseline recall overall `0.9364107883817427` / P0 `0.9189560439560439`；允许的乐观 0.2 s hangover envelope 为 overall `0.9389004149377593` / P0 `0.9268543956043956`，仍低于未变的 floors `0.95/0.97`。准入 cause=`labels-incompatible-with-window`、admitted=false、separabilityComplete=false；真实工具及对精确 aggregate 的 `--check` 重算均 exit 1（有意的准入拒绝，不是 acceptance pass）。scratch 中篡改 recall 被 `CAUSE=preflight-report-drift` 拒绝。该准入闸后无新 SV grid search；在取得最新 addendum 之前，曾对原始缓存 grid 再核验为 0/18，support guard passes。
4. Fresh-context 独立 stdlib/decimal 区间审计一致，静态复核未发现具体缺陷。更正历史归因的过强表述：短 label 本身不证明数学上不可能（保留的 0.1 s 输出 bin 可以完整覆盖 0.04 s target）；独立审计发现 805/861 个短区间被完整覆盖，12.26 s 漏失中的 8.02 s 来自 ≥0.5 s labels。这里的界限以冻结的 VAD mask 为条件，不是普适 label 上界；没有独立 identity labels 时，聚类也不能认证 speaker purity。保留历史 owner 文字作历史记录，不据此夸大本轮证据。
5. Red-first 为模块缺失导致的 7 failures；最终三个 scoped files 共 111 tests：105 pass / 0 fail / 6 skip，含 17 项新增 preflight controls；typecheck exit 0。直接 AC4 checker exit 1，`activity-locator-report-mismatch`；显式 root checker exit 1，`activity-report-incomplete`。此前 rebuild 的缺锁失败记录不变，本轮未重复执行；AC4/AC5 不满足，保持未勾。
6. 既有 scoped historical tests 进行已授权的 opaque integrity-only 历史 cache 字节读取，无历史媒体/replay/rescore；新工具自身不读取历史 cache。原始拒绝产物、canonical T2、src/npm 未变。verify modes 为 not-evaluated（no scoped command/state）；scanner `--check` exit 1（known-sample 缺失），最终 scan 为 0 refs / 34 carriers / universe 0，delta exit 3 not-evaluated，均不声称 green。无 full suite、fan-in 或 scoped-green-cache；未放宽 scope/floors/grid/spec/AC。

- L_D label-vad-preflight: overall_ceiling=0.9389004149377593; p0_ceiling=0.9268543956043956; eval2_evaluations=0
该轴仍暗,理由:未独立测量架构轴；预检准入失败不等于活动质量通过。

## Needs-Human — v4 label/coverage design decision after stage zero (2027-01-01)

尚无已接受并确认的 v4 字节；未变的实测冻结 VAD mask 无法满足现有 floors。需要 owner 在 eval2 前选择并重新确认 v4 label/coverage design；本次仅按明确请求停泊 needs-human，不是 done，不得为勾 AC4/AC5 自动重派。全部 30 条目标录音聚类与 raw/centroid/AS-norm 三方式比较仍未执行，不能宣称完整预检完成。本次实测准入失败无剩余源码缺陷待修；不得自行改变 labels、coverage、floors/grid/spec 或弱化 AC/DoD。保留 4/6 ticks、AC4/AC5 未勾与全部历史 owner decisions；无 full suite/fan-in/scoped-green-cache。

## Human Decision — v4 label convention and target filtering (2027-01-01)

用户在被问及 v4 标注口径时明确选择「合并 + 网格对齐，保住 floors」。据此确定 v4 设计，作为本轮唯一合法的口径变更：

- **target 区间口径**：先按 ≤0.2 s 间隔合并相邻 target 区间；合并后仍 <0.5 s 的区间丢弃；每条区间边界对齐到 0.25 s 网格（向最近的 0.25 s 取整，且不得越过场景 extent）。**floors 0.95/0.97 保持不变**。
- 必须报告：丢弃的区间条数与总秒数、其占原 target 时长的比例、对齐造成的边界位移分布；以及**用新口径重算的 VAD-all 召回天花板**（overall 与 P0），作为准入闸。若新口径下天花板仍低于 floor，按 `labels-incompatible-with-window` 停车，不得再改口径或降 floor。
- **目标池**：沿用 v3 的确定性选择规则；构建时对 30 条目标录音做 CAM++ 聚类，**凡不包含注册参考（source-3）所在簇的录音，从 v4 目标池剔除**并在报告逐条披露（条数、时长、簇 id）。剔除只按聚集结构，不得依据任何评分或 eval 结果挑选。若剔除后 P0 目标内容不足 130 s，按 `insufficient-target-support` 停车。
- 干扰仍为 EOT（英文），limitations 三条不变；旧 heldout 仍不得读取。
- v4 必须产出新的 `recipe-v4.json` 与 `spec-v4.pending.json` 并计算整文件 SHA-256，**由人再次确认字节后**才可置 `human_confirmed` 并执行 AC4；在此之前 AC4/AC5 保持未勾。

## ApprovalChangeLog

- 2027-01-01 / v4-label-convention：owner 选择「合并+网格对齐、floors 不变」，并预注册目标池的簇过滤规则；要求 v4 以新口径重算 VAD-all 天花板作为准入闸，且 v4 字节需重新确认。不改 AC/DoD/Touches 与既有 owner decisions。

## Evidence — 2027-01-01 v4 target-filter support preflight

以下为协调者提供的主 worker 执行、独立审计与检查结果；本次 ABI 更新仅记录所提供事实，不代表本代理重新运行命令或独立核验实现，不构成新的素材授权、人工确认或冻结合同变更。全部 AC 文字与勾选、DoD、既有 owner sections、approvals 与 limitations 保持不变；AC1/AC2/AC3/AC6 已勾，AC4/AC5 未勾，合计 4/6。本次只补三条 Touches 与证据，不改变当前 ready status，不执行停车或完成；最终 status-only CAS 待主 worker 完成最终检查后另行请求。仅删除带 2027-01-01T01:53:30.196Z 时间戳的 driver-owned 旧 `## Blocker` 段，其“续做只需验证并勾选 AC”不是验收证据；历史 owner 记录全部保留。

1. 主 worker 已 merge develop。45 项既有 admission controls 与 3 项 privacy controls 通过，typecheck 通过。最新 v4 规则以 additive 方式实现于 `tools/experiments/continuous/activity-v4-preflight.mjs`，测试与脱敏 aggregate 分别为 `test/activity-v4-preflight.test.ts`、`evidence/continuous/activity-v4-preflight.json`。最初 6 项 red-first 测试因模块缺失而红，随后通过；独立审计发现 original-target-loss fraction 把 merged gaps 算进原始 target 损失（反例 1.5 vs 1），主 worker 独立复现该 red 后修复。新测试文件已有 7 项 green 读数，但最终 rerun 尚待完成，不在此声称最终整轮已通过。
2. 实际仅做一次本地 CAM++ 聚类：30 条已选目标录音加 source-3 enrollment，合计 31 次调用；sherpa 1.13.8，CPU，1 thread，wall 3.960008499 s。采用既有 fixed 0.65 greedy centroid，顺序为 source-3 first、其后 lexical IDs，方法与顺序在看到结果前选定。共 9 clusters，target-recording sizes 为 [2,2,7,8,6,2,1,1,1]；reference cluster 0 保留 2 条、剔除 28 条。purity=null，因为没有 certified identity labels，聚类不认证 speaker purity。
3. 保留录音的 P0 placements 内容为 calibration 22.76 s / eval2 0 s；即使使用保留 sources 的全部时长，也只有 calibration 44.66 s / eval2 0 s。两侧均无法满足未变的每侧 130 s 支撑要求，工具以 `insufficient-target-support`、CLI exit 1 停止。这是真实 support admission failure，不是 AC4/AC5 pass；不得通过降低支撑或重新挑选来消除失败。
4. 本轮未输出或持久化 vectors/path payload；没有新 private root，vectors 仅在内存中短暂存在。必须显式披露：已选且被分配给 eval2 的目标录音确实在获准 preflight 中被 embedded；未做 eval2 policy evaluation，未访问旧 heldout media/cache，也未读取 EOT media。不得把“无 eval2 policy evaluation”扩张为“未读取任何 eval2-assigned 目标素材”。此前已披露的历史 integrity-only cache reads 仍作为历史事实保留。
5. Label preview 针对未过滤的原始 v3 calibration，不是最终 filtered v4 admission：merge gap ≤0.2 s，drop merged duration <0.5 s，nearest 0.25 s 对齐（ties later，extent clamp）。transformed target overall 228.75 s / P0 67.75 s；dropped merged intervals overall 75 条 / 14.02 s，P0 39 条 / 6.66 s。修正后的 original-target loss 为 overall 11.48/192.8 = 5.954356846%，P0 4.68/58.24 = 8.035714286%。max envelope overall 0.9361748634 / P0 0.9261992620，虽低于 floors，但仅为 provisional unfiltered preview，不能冒充最终 filtered v4 ceiling。独立 stdlib audit 复现了 v3 coverage 与 v4 preview。
6. 三方式 raw/centroid/AS-norm comparison、最终 filtered v4 ceiling、recipe-v4、spec-v4.pending、v4 byte confirmation 与 AC4/AC5 completion 均未完成；显式 support stop 阻止生成可批准 recipe，不能声称完整 separability preflight 或 v4 admission 已完成。
7. Commit `0a0ffd9` 保留精确 initial producer 与 one-shot report；随后只修正 ratios，没有新增 inference。report 中 derivation 绑定 initial SHA/commit 与 source versions。当前 literal checker exit 1、`activity-locator-report-mismatch`；显式 original root checker exit 1、`activity-report-incomplete`。这些失败保持为失败，不写 green-cache，不改变 4/6 ticks。

- L_D v4-target-filter: retained_recordings=2; excluded_recordings=28; calibration_source_seconds=44.66; eval2_source_seconds=0; eval2_policy_evaluations=0
该轴仍暗,理由:架构轴未独立测量；v4目标支撑准入失败，不是eval2质量通过。

## Needs-Human — v4 compatible target support decision (2027-01-01)

需要 owner 提供或明确授权足量且兼容的 target sources，或明确裁定新的设计。当前规定的 reference-cluster 过滤只保留 2 条，calibration 完整 source 时长 44.66 s、eval2 0 s，无法满足未变的每侧 130 s 支撑要求；这是 design/resource 裁定请求，不是凭 scoped tests 即可勾选的剩余实现。执行者不得自行降低 floors、扩大 target pool、重调 cluster 或改变 labels 来取得 pass，也不得改写既有 approvals、冻结输入或 AC/DoD。AC4/AC5 保持未勾；本次仅记录请求，status 仍为 ready，未执行停车，等待最终检查及另行明确的 status-only CAS 请求。

## Evidence — 2027-01-01 v4 final regression and independent audit addendum

以下是协调者在首轮 ABI 证据写入后提供的最终检查结果，本代理仅记录，不声称亲自运行或独立核验。前段 final rerun pending 为当时快照，由本段补充：code/report/docs 修复已提交 `c793497`，位于 one-shot checkpoint `0a0ffd9` 之后；最终 documentation commit `f6cdd1a` 补充独立审计及 not-evaluated gate classifications。

- 最终 scoped regression 52/52、privacy 3/3，全为 pass，零 skip/fail；typecheck exit 0。独立 reviewer 确认新文件 7/7，并核验修订只有两项 ratios 与 derivation 发生变化，execution/cluster 字段逐项相同、所有 hashes 通过；旧 v3 inference source map 仍匹配。无新增 inference。
- Mandatory verify-run / verify-rerun 仍为 `not-evaluated/no-scoped-command-declared` / `not-evaluated/verify-state-missing`。Registry `--check` exit 1（known-sample absent），`--scan` 为 0 refs / 35 carriers / universe 0，`--check-delta` exit 3、not-evaluated；均不冒充 green gate。无 suite、fan-in 或 green cache。
- 协调者报告 ABI Touches 同步前的 anti-drift 仅点名三条新增 v4 文件，无其它 violation；本次三条 Touches 已加入。任务文件同步进 worktree 后的最终 anti-drift 与 dark-axis 检查由主 worker 执行，本代理未执行，不在此声称最终已通过。
- Support failure 与 AC4/AC5 不满足均不变；literal checker exit 1 `activity-locator-report-mismatch`，original-root checker exit 1 `activity-report-incomplete` 的失败证据不被 scoped regression 绿替代。全部 AC 原文与 4/6 ticks、DoD、owner sections、approvals 与 limitations 保持不变。

## Needs-Human — final v4 compatible target support adjudication (2027-01-01)

- 阻碍原因：需要 owner 提供或明确授权足量且兼容的目标 sources / 新 composition，或明确裁定新的设计。当前规定的 reference-cluster 过滤只保留 2 条，calibration/eval2 完整可用 source 时长为 44.66 s / 0 s，P0 placements 为 22.76 s / 0 s，达不到不变的每侧 130 s 支撑要求；执行者不能凭源码或控制测试消除这一目标素材与设计裁定阻断。
- 请求裁定：请 owner 提供足量兼容目标来源或明确授权新的 composition/design；不得由执行者降低 floors、扩大 pool、重调 cluster 或改变 labels 来取得 pass。未完成三方式比较、最终 filtered-v4 ceiling、可批准 recipe-v4/spec-v4.pending 或人工字节确认；AC4/AC5 原文及未勾状态保持不变。
- 按协调者最终明确请求，在本段写入并读回后另行执行 status-only `expectedStatus=ready` CAS 至 needs-human；不是 done、不调用 lifecycle、不放宽合同。旧段落的 ready/未停车表述仅记录首轮写入时的快照，实际 status 以随后的 ABI read-back 为准。

## Owner directive — 标签必须来自数据源，不得用 VAD 派生 (2027-01-01)

上一版 v4 口径（0.2 s 合并 / <0.5 s 丢弃 / 0.25 s 网格对齐）**作废**。它仍然是在用 VAD 派生标签自我对齐，属于绕路。

新口径，覆盖先前 v4 label 决定：

- **target / nonTarget / overlap 区间一律取 recipe placement 的精确样本区间**（`offsetSamples` 与 `durationSamples`），身份取数据源自带的 `speaker_id` / 已确认来源；**不得用任何模型输出（VAD、SV、聚类）生成、合并、对齐或修正标签**。
- VAD 只是被评估臂的输入，永远不进标签。片段内部的静音/停顿不加标签：若某区间无源标签，记为 `unlabeled-within-clip` 并从 recall 分母排除，同时在报告披露其秒数与占比。
- 由此 recall 只在精确 placement 的目标区间上计算，VAD-all 的天花板在结构上可达 1.0；v3 那种 0.12 s 碎片是 VAD 标签器的产物，换口径后自然消失，不需要合并规则。
- 需要重算：新 manifest（标签来自 placement）、新 spec（写明标签来源与 `unlabeled-within-clip` 规则），并由人确认字节后才可执行 AC4。AC/DoD/floors 0.95/0.97 不变。
- 目标池仍按 v3 的确定性规则选取；是否按簇过滤仅作披露，不作为标签依据。

## ApprovalChangeLog

- 2027-01-01 / placement-truth-labels：owner 明确要求用数据源标签而非 VAD 派生标签；撤销合并/网格对齐口径，改以 placement 精确区间为真值，VAD 仅作被测臂输入。该项不降低 floors，不改变 AC/DoD。

## Implementation scope — placement-source preflight (2027-01-01)

为落实最新 source-label directive，新增有界、可复现的 metadata-only diagnostic；使用独立 additive module，保留原始 v3 source-binding map 与 sealed historical v4 producer hash。仅检查既有元数据及其完整性，禁止媒体读取、模型推理、approval/status 改写或生成模型派生真值；不构建或批准新的实验输入，不执行 AC4/AC5，不声称其通过。新 manifest/spec 的精确字节仍须人工确认，既有 owner decisions、AC/DoD/floors 与 4/6 勾选均不变，task status 保持 ready。

协调者提供的 metadata audit 发现：全部 30 条目标来源的 source intervals 为空、identity unknown、无 confirmed target identity；30 份 hash-verified sidecars 是 dashscope/sensevoice ASR 输出，segments 只有 index/audioFile/text/tokens，无 timing/speaker 字段；99 条 EOT rows 的 pause/turn hints 明示 `no target/overlap truth`。本代理仅记录该发现，不声称重新运行或独立核验；诊断须可复现地明确 source-label 可用性，不能将旧 2/30 cluster-support 结果冒充新口径结论，不能把缺少源标签改成整段有声/目标真值。

## Evidence — placement/source input audit continuation (2027-01-01)

本段记录主 worker 实测和独立复核结果；通过 Provider ABI 追加，不改 AC/DoD/预算/审批。复用原 worktree，代码/证据提交为 53ea547 与 3b0a0a0。最新 placement-truth 指令已撤销旧 merge/drop/grid 与 cluster admission；旧 2/30 结果仅为历史，不是当前停车依据。

- 新 metadata-only preflight 的真实输入为精确 pinned v3 recipe、source-review/source-label JSON 与 30 份 hash-verified target sidecar。129 个已选来源（30 target / 99 EOT）；0/30 target 有 source intervals 或逐条确认的 target identity，0/129 review rows 有非空 speakerId；99 EOT interval entries 都是 unreviewed hints，不能当 target/overlap truth。sidecar 仅作字段盘点：30 个 provider-bearing JSON，0 个被枚举的直接 segment timing fields；不声称穷尽所有时间表示，不使用 ASR text/tokens 作真值。
- 不应用旧 cluster filter 后，每侧 P0 placement 130 s，总 target placement 370 s（含配对 P3 重用）；每侧 370 s 都指向无 source intervals 的 target sources，inventory fraction=1.0。这不是实测静音/未标注语音占比，也不是有效 recall 分母。sourceLabeledTargetSeconds/recallDenominatorSeconds 保持 null；不编造 recall 或 1.0 ceiling。
- 最新排除规则已明确：source-unannotated 区域记 unlabeled-within-clip 并排除 recall 分母。新工具/公开 aggregate 为 tools/experiments/continuous/activity-placement-label-preflight.mjs 与 evidence/continuous/activity-placement-label-preflight.json；真实 --out / --check 重算逐字一致，但 CLI exit 1、cause=source-label-inputs-missing，不是 AC pass。单独篡改 interval-present count 至 30 被 exit 1 / placement-source-report-drift 拒绝。
- 无音频读取、模型调用、old-heldout media/cache 读取、network/approval/private writes；无新 manifest/spec 确认、policy lock、AC4 三臂运行或 AC5 rebuild。原 AC4 literal checker 仍 exit 1 activity-locator-report-mismatch；直接 API 在 cache access 前独立 exit 1 activity-report-incomplete。既有 v3 source-binding files 和 sealed historical v4 producer 对初始 e685bce 无改动；生产 src/npm/canonical T2 diff=0。
- 最终 scoped regression 69/69（4 admission/preflight files）+24/24（privacy/report/sealed binding），零 fail/skip，typecheck exit 0。独立 fresh-context reviewer 重算 pins/counts/placement totals/sidecar hash，17/17 controls 及真实 --check exit 1；发现首版错误重开已明确的 exclusion semantics，修正后再复核确认已解决、无新 verified defect。该复核不是完整实验验收。
- Mandatory verify-run/rerun 为 not-evaluated（no-scoped-command-declared / verify-state-missing），不是 pass。Registry --check exit 1（非 Quay 树缺 known-sample），--scan 0 refs / 36 carriers / universe 0，delta exit 3 not-evaluated。ABI Touches 同步后 anti-drift PASS：19 files / 20 Touches；ADR-007 RECORDED。无 full suite、fan-in、green scoped-gate-cache 或 done。

- L_D placement-source-preflight: target_sources=30; target_sources_with_intervals=0; individually_confirmed_targets=0; eval2_policy_evaluations=0

## Needs-Human — source annotations and new byte confirmation (2027-01-01)

- 阻碍原因：最新规则已明确排除 source-unannotated 区域，但已选 30 条目标源均缺源活动区间且没有逐条确认的源身份，EOT 仅有未复核提示；需要提供/确认源活动与身份标注，再构建新的 manifest/spec 并由人确认精确字节。当前不能建立可验证的目标 recall 分母，不能用整段 placement、ASR/VAD/SV/聚类输出或旧 v3 确认替代。AC4/AC5 保持未勾。
- 这是当前缺失输入/确认的请求，不是旧 cluster-support blocker，也不请求重新裁定已明确的 exclusion semantics；不放宽 floors/contract。当前 body-only 更新后由单独 status-only expectedStatus=ready CAS 停泊 needs-human，禁止 done/lifecycle/green cache。

## Blocker

**2027-01-01T09:58:29.731Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 4/6，剩余未勾 2）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：39be35dd-0a5a-4153-8123-e70eeff7bb32

## Owner decision — 取消参考簇过滤 (2027-01-01)

`v4 label convention and target filtering` 一节中的**参考簇过滤规则作废**，随之作废的还有「凡是剔除后 P0 目标内容不足 130 s 即 `insufficient-target-support` 停车」这一条。理由：按簇过滤等于让模型（聚类）决定谁算目标，与「标签必须来自数据源」冲突；实测也证明它会把池子砍到 2 条 / 44.66 s，属自我伤害。

新规则，覆盖旧条款：

- **目标池取 v4 目标池全部 30 条录音，不做任何按模型输出的过滤或加权**；身份依据为用户本人的明确标注（owner 声明这些录音是其本人），在报告中记为 `identityBasis=owner-asserted`，不得写成模型验证。
- 已知的簇结构（30 条分成 9 簇、参考簇仅 2 条）作为**披露风险**写进报告，不作为剔除或重排依据。
- 标签仍取 placement 精确区间（见 `placement-truth labels` 一节）：target 为该录音在场景中的 placement 区间，nonTarget 为 EOT placement 区间，overlap 取二者交集；`unlabeled-within-clip` 从 recall 分母排除并披露。
- 其余不变：floors 0.95/0.97、evaluation 只评一次、不做 eval 调参、旧 heldout 不读、v4 仍需产出 recipe-v4/spec-v4.pending 并**由人确认字节**后才可执行 AC4。

## ApprovalChangeLog

- 2027-01-01 / drop-cluster-filter：用户明确要求取消参考簇过滤，改用全部 30 条目标录音 + 本人标注；同时确认 placement 标签口径不变、floors 不变。取消该规则不改变任何 AC/DoD 措辞。

## 分支预注册 — 召回分母的两种口径 (2027-01-01)

用户授权把这一条件分支**预注册**进本轮，使任务一次跑完，不再回到 owner 二次确认。执行顺序固定，分支选择必须在任何 policy 搜索与 eval 之前完成并写入 spec：

1. **先算天花板**：用 placement 标签在 **calibration** 上计算 VAD-all（第 1 段 Silero VAD，全部活动保留）的召回，得到 `ceiling_overall` 与 `ceiling_P0`。此步只读 calibration 已有 cache，不读 eval。
2. **分支判定（写死，不得事后更改）**：
   - `ceiling_overall ≥ 0.95` 且 `ceiling_P0 ≥ 0.97` → 采用 **plain placement 分母**：recall = 保留的目标 placement 秒数 / 全部目标 placement 秒数。
   - 否则 → 采用 **coverage-normalized 分母**：先把 target placement 区间与该段音频上**第 1 段 VAD 的活动并集**求交，分母 = 该交集秒数；分子 = 保留落在此交集内的秒数。区间外的 `unlabeled-within-clip` 与 VAD 未激活部分一律排除并披露秒数与占比。
3. **披露要求**：报告必须写明所选分支、`ceiling_overall` / `ceiling_P0`、分母定义与分母秒数。走 coverage-normalized 时必须写明：**VAD-all 在该口径下按构造为 1.0，不再是质量比较臂**，只有 SV 与 diarization 互为比较且共享同一分母。
4. **不变项**：floors 0.95/0.97 仍施加于所选口径的 recall；选择目标仍为「满足 recall 约束下最小化独占非目标保留秒数」；eval 只评一次；不得用 eval 反推分支或阈值；不改 AC/DoD。
5. `denominatorMode` 与两个 ceiling 数值写入 spec，随 v4 字节一并确认；若天花板落在判定边界（如 0.9499 vs 0.95），按实测值执行并标注边界事实，不得四舍五入凑阈值。

## ApprovalChangeLog

- 2027-01-01 / preregistered-denominator-branch：用户授权条件分支预注册；天花板不足走 coverage-normalized、足够走 plain placement，一次跑完；不降 floors、不改 AC/DoD、仍需 v4 字节确认。

## Implementation scope — preregistered v4 preparation

新增 additive cache-only preparation：原样消费精确原始 recipe/spec/manifest/invocation/calibration 字节；仅用 calibration placement 标签与既有第 1 段 VAD cache 计算 VAD-all ceilings，并在任何 policy 搜索或 eval 之前按最新预注册规则冻结 denominator branch。保留全部 30 条 owner-asserted 目标录音，不按模型输出过滤或加权；生成新的 pending recipe/spec 字节供人工确认。不得批准或改写 approval/status，不做 inference 或 eval2，不覆盖任何旧产物，不改 AC/DoD、现有 4/6 ticks 或任务 status。

## Evidence — preregistered v4 denominator preparation (2027-01-01)

以下为协调者提供的实际 preparation、独立 fresh-context audit 与复核证据；本次 ABI 更新仅记录所提供事实，不代表本代理重新运行命令或独立核验实现，不构成人工字节确认或实验通过。保留全部原始 AC/DoD、4/6 ticks、Touches 与 owner directives；AC4/AC5 保持未勾。

1. 已实际新增 additive `tools/experiments/continuous/activity-v4-preparation.mjs`、`test/activity-v4-preparation.test.ts` 与脱敏 aggregate `evidence/continuous/activity-v4-preparation.json`。六项初始 red 为 `MODULE_NOT_FOUND`，随后 17/17 green；独立 fresh-context audit 17/17 green，并以 stdlib 整数区间算法独立重算。review 发现 `..basename` containment bug，主 worker 复现 red 后改为 exact component predicate，17/17 再次 green；这些是 preparation scoped controls，不是 AC4/AC5 验收。
2. calibration target placement 为 overall 370 s / P0 130 s；与既有被测 VAD-all 臂的 100 ms bins 求交为 overall 312.24 s / P0 93.9 s，placement ceilings 分别为 `0.8438918918918918` / `0.7223076923076923`。据最新固定条件分支，在任何 policy 搜索或 eval 前选定 `coverage-normalized`，floors 0.95/0.97、grid 与 budgets 均未改变。排除的 VAD 未激活 placement 为 overall 57.76 s（15.6108108108%）/ P0 36.1 s（27.7692307692%）。
3. 分子取保留区间与同一 denominator 交集，定义与分母一致；VAD-all 在此口径下按构造为 1.0，不再作为质量比较臂，仅 SV 与 diarization 互为比较并共享分母。`unlabeledWithinClipSeconds=null` 表示 unknown，不是实测零。全部 30 条目标仍为 `identityBasis=owner-asserted`，无 cluster filtering。独立 exact raw VAD regions 的替代读数 overall 301.112 s / P0 88.18 s 已披露，但未替换既有被测臂的 100 ms bins。
4. 新私有文件为 `/home/yale/.local/share/wesep-continuous-private/activity-gate-rejection-spec-20261231/recipe-v4.json` 与 `/home/yale/.local/share/wesep-continuous-private/activity-gate-rejection-spec-20261231/spec-v4.pending.json`，parent 0700、files 0600。整文件 SHA-256：recipe `d7f5333269cb38baf7ded39ea7f0561981893c7fa4167eb50a95ac2aeca2dde2`；pending spec `20b400b3d10fe3076759528a275dfd34c26c59a587ff0f3956e3c974fe393384`；contract SHA-256 `f20b952d6e45aa5b53b8df4ed0e2842908650e61e05f912c48cabf79b0df3b73`。recipe 为 exact inheritance overlay，pins 14 scenes / 186 placements 与原始 v3 字节不变，不是重新渲染。approval 为 null、status 为 pending；没有人工字节确认。
5. 未构建 v4 manifest；当前 v3 runner 不接受 v4，consumer/admission/scoring/checker/rebuild 实现仍须在实际字节确认后继续。`--check` 精确重推导 exit 3，classification 为 `not-evaluated`，不是实验 pass。AC4 literal checker exit 1、`activity-locator-report-mismatch`；显式 missing root checker exit 1、`activity-report-incomplete`。AC4/AC5 真实未满足，不以 preparation controls 绿替代。
6. 新 preparation 工具及独立分母审计无 audio/model/policy-search/eval2 cache/evaluation/old-heldout/historical cache/network 访问，无原始产物写入；读取了 eval2 metadata geometry，不是 eval2 evaluation。本 continuation 还执行既有 sealed-historical 回归控制，确实读取/hash/copy 了历史 T2 opaque inference/score cache 字节，属于已授权 integrity-only 校验；未解析或重放历史 inference/score 内容、未读取历史媒体、未做新推理或历史重评分。不得据此声称整个 continuation 从未读取 historical cache。新增私有 pending 文件与公开 preparation aggregate 不覆盖旧产物，不改写既有 approval/status。

- L_D v4-denominator: ceiling_overall=0.8438918918918918; ceiling_p0=0.7223076923076923; denominator_seconds=312.24; eval2_evaluations=0
该轴仍暗,理由:架构轴未独立测量；v4仅待确认准备，非实验通过。

## Needs-Human — v4 pending byte confirmation

- 请求人工确认上述精确新字节：`recipe-v4.json` SHA-256 `d7f5333269cb38baf7ded39ea7f0561981893c7fa4167eb50a95ac2aeca2dde2`、`spec-v4.pending.json` SHA-256 `20b400b3d10fe3076759528a275dfd34c26c59a587ff0f3956e3c974fe393384`，contract SHA-256 `f20b952d6e45aa5b53b8df4ed0e2842908650e61e05f912c48cabf79b0df3b73`。无须重新裁定已经确定的全部 30 条 owner-asserted pool、预注册 denominator branch 或 floors；本请求仅为尚缺的 v4 精确字节确认。
- 在真实人工确认前不得代签、替代 approval 或自动重试实验；AC4/AC5 原文及未勾状态保持不变，4/6 ticks 与 DoD 不变。consumer/admission/scoring/checker/rebuild 工作仍未完成，不能声称 done 或实验通过。
- 按协调者明确请求，本次先以 `expectedStatus=ready` 做 body-only 追加，读回后再单独以 status-only CAS 停泊 `needs-human`；若 status 已改变则停止并报告，不覆盖并发修改。


## Evidence — final committed preparation verification (2027-01-01)

实现、脱敏 evidence 与 docs 已提交 `70cfaac`；最终五文件 scoped regression **87/87**、selected privacy/sealed controls **21/21**、typecheck exit 0，零 fail/skip。单独篡改 worktree-local aggregate ceiling 被 `CAUSE=v4-preparation-report-drift` exit 1 拒绝。精确 pending bytes 与 aggregate 的 --check 仍 exit 3/not-evaluated，不是 AC4/AC5 pass。Mandatory verify-run/rerun 为 not-evaluated/no-scoped-command-declared 与 not-evaluated/verify-state-missing。最终 committed anti-drift OK：22 files / 23 Touches。Registry --check exit 1（known-sample absent），scan 0 refs / 39 carriers / universe 0，delta exit 3/not-evaluated，不冒充 green。无 full suite、fan-in、green-cache 或 done。原 v3 spec/recipe/manifest/invocation/calibration SHA 全部重验未变，生产 src/npm/canonical T2 与 v3 source-binding 文件未改。AC4/AC5 保持未勾；下一步是实际人工确认新 pending bytes，之后完成 v4 consumers，不得自动实验重试或代签。



## Human confirmation recorded (2027-01-01)

- 人 yale 在本活动中原话确认：「确认，按预注册放行（推荐）」。三处精确字节逐条核对与实际磁盘文件一致：`recipe-v4.json` SHA-256 `d7f5333269cb38baf7ded39ea7f0561981893c7fa4167eb50a95ac2aeca2dde2`、`spec-v4.pending.json` SHA-256 `20b400b3d10fe3076759528a275dfd34c26c59a587ff0f3956e3c974fe393384`、contract SHA-256 `f20b952d6e45aa5b53b8df4ed0e2842908650e61e05f912c48cabf79b0df3b73`。
- 已据确认写出 `spec-v4.json`（同目录），SHA-256 `d84d86479e589115fbf58e5edfc0548c44d638952be32d6539a43dea8e757ae7`；与 pending 的差异仅为 `status: pending_human_confirmation → human_confirmed` 与 `approval: null → {decision: approved, …}` 两处，其余字节逐字不变（439 B 增量）。`approval.attestation` 明示这是活动内用户选择的记录，不是人的密码学签名。
- 该确认只解除「v4 字节待确认」这一外部条件，不构成 AC4/AC5 通过：calibration policy search、一次 eval2 评分与 `--rebuild` 字节一致仍须实跑。v4 的 additive admission / metric consumers 仍待实现（`manifestStatus` 自带说明）。

## Evidence — confirmed-v4 calibration feasibility (2027-01-01)

以下为协调者提供的 worker 实测记录；本次 ABI 更新仅记录所提供事实，不代表本代理运行命令或独立复核。保留全部既有正文、审批、owner directives、AC/DoD 原文与勾选；本次只补三条 Touches 与本段证据及末尾裁定请求，不改变 ready status。

- Worker 已核验实际 confirmed `spec-v4.json` 整文件 SHA-256 `d84d86479e589115fbf58e5edfc0548c44d638952be32d6539a43dea8e757ae7`、精确 recipe / inherited original / calibration pins 与 original source map。v4 字节确认已记录，无 approval barrier，不请求再次确认同一字节。
- Additive consumer 只读取原始 calibration cache，以 placement labels 与冻结的 coverage-normalized 分母重算；target 分子与分母使用同一交集，独占 nonTarget 为 nonTarget placement 减去完整 target placement，而非减去 coverage-normalized target。整数样本计算的分母为 overall 312.24 s / P0 93.9 s。
- 实际 CLI exit 1，`CAUSE=activity-calibration-rejection-support`，`selected=null`、`feasible=0/18`。最佳 SV overall `252.30/312.24 = 0.8080322828593389`，P0 `79.36/93.9 = 0.8451544195953141`，false keep 11.56 s；该 best-grid policy 为 window 1.5 / threshold 0.3 / hysteresis 0.05 / hangover 0.2，不是已获选的可行策略。
- 描述性 diarization overall `276.8/312.24 = 0.8864975659748912`，P0 `81.26/93.9 = 0.8653887113951012`，false keep 13.96 s；这些读数不是 selection-arm replacement。floors 0.95/0.97、全部 30 条 owner-asserted target sources、grid 与 budgets 均保持不变。
- 新增 7 项具名 red-first tests 因 `MODULE_NOT_FOUND` 先红，随后测试 14/14 pass；typecheck exit 0。独立 fresh-context review / rederivation 当前仍 pending，不声称已通过。详细记录位于 `/data/home/yale/work/wesep-js-worktrees/gap-activity-gate-rejection-aware-calibration/docs/experiments/activity-gate-rejection-calibration.md`。
- 本轮无新 inference、media / eval2-cache / history-cache 读取、private writes、lock、reservation、eval2 evaluation 或 rebuild。完整 v4 manifest / runner / checker / rebuild consumers 仍未完成，但当前也没有可合法进入 eval2 的冻结可行策略。本结果是 calibration-only `not_evaluable`，不是质量 `no_go`，更不是 AC4/AC5 pass；AC1/AC2/AC3/AC6 保持已勾，AC4/AC5 保持未勾，合计 4/6。

- L_D confirmed-v4-calibration: feasible_candidates=0; grid_candidates=18; best_sv_recall=0.8080322828593389; best_sv_p0_recall=0.8451544195953141; eval2_evaluations=0

## Needs-Human — confirmed-v4 policy feasibility decision

- 需要 owner 裁定新的 model / registration / scoring design，或保持本轮停止：在已确认的新 denominator 合同下，冻结网格仍无可行策略，不能合法进入 eval2。当前不是缺少 v3/v4 approval、旧 cluster filter 或缺 source annotations 的阻断，不请求重新确认已确认的同一字节。
- 执行者不得自行降低 floors、恢复 cluster filtering、切换 selection arm、改变冻结 grid/budgets 或运行 eval2 来取得 pass。AC4/AC5 原文与未勾状态不变，全部已有审批与 owner directives 保留。
- 本次仅做 body-only 更新，status 保持 ready；独立最终验证尚待完成，status-only 停车须待该验证后另行明确请求，不在本次执行。不得据本结果标 done 或声称实验通过。



## Owner decision — retire this line (2027-01-01)

- 人 yale 在本活动中裁定：「退役这条线，解耦并跑 e2e」。本任务以 **superseded** 结案，理由是对机制本身实测判定 no_go，**不是** AC4/AC5 通过，也不是降门槛后的假绿。AC4（calibration policy search + 一次 eval2）与 AC5（`--rebuild` 字节一致）**保持未勾**，正文、AC/DoD 原文与全部既有审批、owner directives 逐字保留；4/6 ticks 不变。
- 结案依据（confirmed-v4，coverage-normalized 分母，placement 标签，calibration-only，0 次 eval2、0 次新推理）：18 个冻结网格候选 **feasible=0**，`CAUSE=activity-calibration-rejection-support`；最佳 SV overall 252.30/312.24 = 0.8080、P0 79.36/93.9 = 0.8452，对 selection floors 0.95/0.97；最佳 SV 误收 11.56 s 对允许 2.70 s（0.5 s/min × 324.5 s/60）；描述性 diarization overall 0.8865 / P0 0.8654 / 误收 13.96 s。
- 两条不可行相互独立，必须分开记：(i) **机制**——最优解恰落在网格最松最长角（窗 1.5 s / thr 0.3 / hyst 0.05 / hangover 0.2），即搜索被网格下边界卡住，且提高召回与压低误收由同一阈值绑定、无法同时满足；(ii) **合同缺陷**——事件预算 6/h × (324.5 s = 0.0901 h) = **0.54 个事件**，任何一次误收即超预算，等于零容忍；该缺陷自 2026-12 分析（当时支撑 16.14 s）起原样带入 v3、v4。
- 不采取的动作：不降 floors、不扩网格、不恢复参考簇过滤、不换 selection arm、不跑 eval2 取 pass、不改 budgets。以上任一动作都会使本轮读数失去预注册效力，故一律不做。
- 证据保全：实质读数与推导在任务分支 `task/gap-activity-gate-rejection-aware-calibration` 的 `docs/experiments/activity-gate-rejection-calibration.md`（第 43 行起「Confirmed-v4 calibration search」）与 `test/activity-rejection-calibration.test.ts`（14/14）；分支与 worktree 均保留、未删除、未合入 develop。注意 `evidence/continuous/activity-gate-rejection-calibration.json` 是本轮 refusal 投影（`experimentStatus: not_evaluable`、`executedArms: []`），网格读数不在该文件内，只有 md 与任务正文保存。
- 后续：`gap-cascade-v2-e2e` 已解耦（`depends_on` 只剩 `gap-decision-stage-scoring`）并进入 ready 实跑；`gap-output-sv-gate-cascade` 因所需的 τ 本线产不出而 superseded。