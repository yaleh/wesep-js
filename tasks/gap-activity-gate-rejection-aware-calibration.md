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
- [ ] `node tools/experiments/continuous/build-pilot-manifest.mjs --recipe "$WESEP_REJECTION_RECIPE" --out "$WESEP_PILOT_V2_MANIFEST"` 退出 0，且 `node tools/experiments/continuous/validate-manifest.mjs --manifest "$WESEP_PILOT_V2_MANIFEST"` 退出 0；v2 calibration 含 ≥1 非目标单人记录与 ≥4 条覆盖 -5/0/5/10 dB 的合成重叠记录，eval2 与旧 heldout、calibration 三方组两两不相交；构建收据记录每个 parent 的组、区间、增益与整文件 SHA-256。
- [ ] v2 pilot spec（composition + 与既有预算等价的 budgets + 预注册选择目标）已由人确认并以字节固定；该行只能由人 yale 写入（待外部）。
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
- test/target-activity-gates.test.ts
- evidence/continuous/activity-gate-rejection-calibration.json (new)
- docs/experiments/activity-gate-rejection-calibration.md (new)
- tasks/gap-activity-gate-rejection-aware-calibration.md

## 边界与已披露局限

- 只用已授权本地素材做确定性裁剪/增益/混音合成，不新采集、不上传、不付费、不训练、不改生产。合成重叠不增加独立会话，也不能冒充自然重叠；自然环境/自然重叠仍为 unverified。
- 16.14s 级的小支撑问题靠增加 eval2 的独占非目标时长缓解，但**不允许**把不同祖先的素材混成一个「session」来虚增独立性；组数不足就停车。
- 本任务不修 sensitivity 语义（`max(primary, sensitivity)` 的并集实现），那是另一条独立工作；报告不得把现实现描述成「替换参考」的敏感性分析。
- 与 `gap-real-diarization-tse-cascade`（done）的关系：级联结论不受本任务影响；本任务只回答活动门能否在拒绝维度上被正确校准。

## Verification

该轴仍暗,理由:真实 v2 eval2 与 rebuild 未执行，因为当前会话没有人工确认且字节固定的 WESEP_REJECTION_SPEC，也没有可用 WESEP_REJECTION_RECIPE / WESEP_PILOT_V2_MANIFEST；不得代造素材或 spec。

commit d2d01cf。

AC1 test command passed with 6 tests including stricter threshold, calibration rejection support, insufficient disjoint groups, heldout ancestor, same hash, renamed reuse, and missing leakage constraint。

typecheck passed；scope-and-privacy filter passed。

## Blocker

**2026-12-31T11:31:19.059Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 2/6，剩余未勾 4）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：1e3490e7-31ad-4a1d-9278-14539930ff41
