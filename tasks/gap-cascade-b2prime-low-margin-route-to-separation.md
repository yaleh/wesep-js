---
id: gap-cascade-b2prime-low-margin-route-to-separation
title: B2′：低 margin 分支由静音改为送 WeSep（duty 上限照旧 0.10–0.20）
status: needs-human
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-cascade-recall-physical-delivery
---
## Proposal

B2 在 4 条 `overlap-snr-*` 记录上 **WeSep 调用 0 次**，并把 GT 重叠内的 **1.10 s** 目标静音掉（`unknownRejected = 0`，全部来自 mute 分支）。逐样点核对显示：丢段全部落在"干扰者正在说话"的区间内 —— 重叠污染了 1.5 s 窗口的注册匹配嵌入 ⇒ 判为 non-target ⇒ 静音。物理上这四条记录 B2 只交付了 78.1% 的目标（7.56/9.68 s）。

本任务改的是**分支动作**，不是检测器也不是分离器：把"margin 低 ⇒ 静音"改成"margin 低 ⇒ 送 WeSep"。判据为 margin < τ，或状态 ∈ {overlap, unknown}；分离输出回验保留否决权；**duty 上限照旧**（预注册 `[0.10, 0.20]`）。参照事实：同一批重叠段上 B0 的增益是 +3.43/+4.36/+4.78/+4.20 dB，说明这条回收路径确有收益可拿。

<!-- dedup-ref --> 机制高度相近的既有任务 `gap-overlap-routing-decision-uncertainty`（todo）只覆盖"触发信号从 Pyannote 换成判定层不确定度"，没有规定把 mute 分支改写为送入分离；建议该任务 superseded 并入本任务，避免两个执行者改同一处路由。此段为溯源，不构成对任何任务的前置声明。

## Plan

1. 红先行 `test/cascade-b2prime-routing.test.ts`，五个具名子测：margin<τ 必须路由到分离器而**不是**静音；margin≥τ 仍直通；`unknown` 状态路由；`overlap` 状态路由；仅给 GT 标签、不给 margin 时不得触发（负控，标签不得进路由）。
2. 路由实现优先**新增文件**：新 route 模块 + 新的 runner 入口，从既有导出原语组装，**不改钉住文件**。`real-detectors.mjs` 与 `run-real-cascade.mjs` 同时被 `cascade-v2.mjs:187` 的 `codeBindings()`（18 文件）与 `activity-root-reader-derivation.json` 的 reader map（20 文件）字节钉住。
3. 若在不改钉住文件的前提下无法实现，**停止并报告，不改钉、不造第二份迁移**；由 owner 决定是否批准一次显式只读迁移（沿用 `activity-root-reader-derivation.json` 的既有机制）并明确 V2 报告 pin 的处理方式。未获批前只做离线仿真。
4. 一次新推理（本地 ONNX、CPU、单线程，不上传/不付费/不训练），写 `evidence/cascade/b2prime-routing.json`；旧报告不动。
5. 报告给出：duty、4 条 overlap 记录的 modelCalls、GT 重叠内物理丢弃秒数、恢复段窗口 SI-SDRi（口径取自 `evidence/cascade/metric-corrections.json`）、误收与严重错人。

## Acceptance Criteria

- [x] `node --import tsx --test test/cascade-b2prime-routing.test.ts` 退出 0，五个具名子测实际执行、0 skip。
- [ ] 实跑命令退出 0 并写出 `evidence/cascade/b2prime-routing.json`；**4 条 `overlap-snr-*` 记录上 B2′ 的 WeSep 调用次数均 ≥ 1**（当前为 0）。
- [ ] GT 重叠内被物理丢弃（输出精确为零）的目标秒数从 **1.10 s 降到 < 0.35 s**；4 条记录的目标交付率从 **78.1% 升到 > 95%**（口径取自 `gap-cascade-recall-physical-delivery` 的物理列）。
- [x] heldout duty 落在预注册区间 `[0.10, 0.20]`，扫参表全额披露；若该区间内无可行阈值或交付率无改善，结论写 `no_go` 并保留全部读数，**不调参凑优**。
- [ ] 恢复段的窗口内 SI-SDRi 增量 > 0（与 B2 的当前值对照）。
- [ ] 误收不劣化于 B2（公开口径 ≤ 5.22 s；`wrongPerson` 条目 ≤ 11），严重错人不增加（≤ 7）。
- [x] 同一命令加 `--rebuild` 退出 0，stable 摘要与执行版逐字节一致，无第二次推理；`evidence/cascade/real-cascade-evaluation.json` 字节 SHA 前后不变。
- [x] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-b2prime-routing.test.ts` 退出 0，确认仓内无音频/嵌入/逐帧分数/私有路径。

## DoD

B2′ 的读数是在分离器**真的被调用**之后取得的，且与 B2、B0 同表对照可复算；误收与严重错人两项约束同时满足才可称相对 B2 有净增益。若结论为 `no_go`，同样落地扫参全表与读数，不得只留一句结论。零钉改动是首选路径；任何对钉住文件的改动都必须有 owner 批准的显式迁移，否则不算落地。

## Touches

- `tools/experiments/cascade/b2prime-routing.mjs` (new)
- `tools/experiments/cascade/run-b2prime.mjs` (new)
- `tools/experiments/cascade/check-b2prime-routing.mjs` (new)
- `test/cascade-b2prime-routing.test.ts` (new)
- `docs/experiments/b2prime-routing.md` (new)
- `evidence/cascade/b2prime-routing.json` (new)
- `tasks/gap-cascade-b2prime-low-margin-route-to-separation.md`

## Verification

本段按 coordinator 提供的已核验读数记录，implementation commit 为 `2ab47b1`（task branch）；本次 ABI 记录者未重新运行测试或推理。仅勾选 AC1、AC2、AC3、AC4、AC7、AC8；AC5、AC6 保持未勾，八条 AC 原文、阈值、DoD 与 Touches 不变。结论为 `no_go`，没有 chosen tau，不声称相对 B2 有净增益或任务 done。

### Commands and scope

- AC1：`node --import tsx --test test/cascade-b2prime-routing.test.ts` 退出 0；19 pass、0 fail、0 skip，包含五个必需具名子测。
- AC8：`npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-b2prime-routing.test.ts` 退出 0，2 pass、0 skip。仓内公开产物不含音频、嵌入、逐帧分数或私有路径。
- 三个新增 implementation modules 均为 additive；既有 pinned modules、maps 与 report 字节全部未变。实现仅新增声明内文件。

### One real campaign and publication recovery

- 一次真实 CPU、单线程 campaign，13 条 heldout records，诊断阈值 `[0, 0.2, 0.5, 1, 2, 4, 8]`；真实调用共 43 次 WeSep + 43 次 CAM++。
- 原真实 campaign 已计算全部输出，但 publication process 因 top-level-await circular import 退出 13。不得将原进程描述为 exit 0。
- Source snapshots 已按 invocation hash 封存；修复仅限 task-owned publisher。显式 `--all --finalize` 成功重建并发布 `evidence/cascade/b2prime-routing.json`，新增推理调用 0；AC2 的成功发布读数来自该恢复步骤，而非原进程退出码。
- Finalized evidence 中 tau=4 时四条 `overlap-snr-*` 的实际 WeSep 调用次数依次为 `[2, 2, 2, 1]`，均 ≥ 1。
- 全量 sweep 记录于 `evidence/cascade/b2prime-routing.json` 与 `docs/experiments/b2prime-routing.md`。私有工件保存在 worktree 外，可在 worktree disposal 后保留；公开报告不写私有路径或 raw payload。

### Delivery and duty readings

- Tau=4 是 sweep 中唯一 duty 落在 `[0.10, 0.20]` 的点：heldout duty `0.19761241749174918`；另列 padded-context duty `0.528052805280528`，不混用两种口径。
- AC3 历史物理列：B2 baseline 交付率 `0.7808491674955114`、物理丢弃 `1.1014375 s`；candidate 物理丢弃 `0.22225 s`（< 0.35 s）、四记录物理交付率 `0.9770334681013214`（> 95%，每条记录亦 > 95%）。
- Placement 列单独保留：B2 `0.6506660109449717`，candidate `0.8905555148636064`；不声称 placement > 95%。报告 `deliveryPass` 是 historical + placement 的更严格联合诊断，不等同于 AC3 的 historical predicate。
- 扫参全额披露；没有 chosen tau，最终 `no_go`。没有再次推理以追求绿色结果，也未事后放宽阈值。

### Unmet AC5 and AC6

- AC5 未满足：recovered-only 的 B2 baseline output 精确为零，因此 B2-relative SI-SDR increment 为 `null`，不能声称 > 0。完整 common GT-overlap 上 candidate-minus-B2 的四条 delta 为 `[-2.8516761098448455, -0.6119899645437341, -0.10996147171102844, -0.9339947221531189] dB`，均为负。
- AC6 未满足：candidate false accept `2.58 s`，但 `wrongPerson=14`、severe `14`，分别超过原 AC 的 `11` 与 `7` 上限。
- 旧 scorer 可复算的 B2 实为 false accept `5.24 s`、severe `11`，与任务原定 `5.22 s` / `7` cap 存在差异；任务 bounds 与旧 evidence 均未重写。该差异不豁免 candidate 的 AC6 失败。

### Rebuild and immutable evidence

- 同一 base `--all` 命令加 `--rebuild` 退出 0，stable 摘要与执行版逐字节一致，无第二次推理。
- B2prime 公开报告完整字节 SHA-256，rebuild 前后均为 `78d0b7f907a2cce3f1ff5bb5bed6177bacb94bc8f95f3bbdc54d6c05f4ec5ed5`。
- Stable SHA-256：`16e46ba9118e7844459e9cbd8d8ddbdb93354eb307ac38b1e8b7049016643a22`。
- `check-b2prime-routing` 命令退出 0，重算 13 records / 7 thresholds，`newInferenceCalls=0`。
- Canonical `evidence/cascade/real-cascade-evaluation.json` SHA-256 前后均为 `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`。

### Other verification limits

- Iterative verify-run 退出 0，但 classification 为 `not-evaluated`，reason 为 `no-scoped-command-declared`；rerun 无 mustfix。此项不称为 gate pass。
- Registry `--check` 退出 1，known-sample `supervisor-bus-identity.sh` 缺失；未改动的 primary baseline 同样失败。`--scan` 读数 refs=0 / universe=0 / carriers=38；未添加 scanner stub 或 waiver。
- 本次记录不执行 full suite、fan-in 或 final merge；final merge 与 anti-drift 由 coordinator 后续处理。

该轴仍暗,理由:本任务测量路由与音频质量；未执行结构复杂度或依赖图测量。

### Human adjudication required

AC5/AC6 是真实未满足的质量约束，不是仅缺证据；当前任务不得 done。需要 owner 裁定：将负结果交付单独接受、预注册新的质量实验，或拒绝 candidate。当前请求是保留原 AC 与未满足复选框，并单独将任务 park 为 `needs-human`；不修改任何 AC threshold，不把 `no_go` 当作 AC5/AC6 通过。

### Correction — supersedes prior duty claim; pending corrected readouts

复核原契约后确认 duty=tse validModelSamples/listeningSamples（run-oracle-routing.mjs:38）；此前 0.1976124 是 routedSampleFraction，不能声称 τ=4 在 duty 预算内。旧 stable SHA 16e46... 对应的 duty 标签已作废，当前从同一43个 sealed contexts 无推理重导出，等待最终读数。AC3/AC4 暂保持未勾。

## Final corrected verification

本节依据 coordinator 提供的最终已核验读数记录；最终 corrected report commit 为 `54d2106`，先前 implementation commit `2ab47b1` 保留，未改写历史。本次 ABI 记录者未重跑测试、推理或 full suite。此前 Verification 与 correction 保留作审计轨迹；其中旧 duty 标签、τ=4 预算可行性及旧 AC2/AC3/AC4 通过说明均由本节明确取代，不得引用旧段落声称预算内候选通过验收。Proposal、Plan（含已修复 item 2）、八条 AC 原文、DoD、Touches 均不改写。

### Final acceptance accounting

- 最终仅 AC1、AC4、AC7、AC8 勾选（4/8）；AC2、AC3、AC5、AC6 未勾选。
- AC4 仅满足其明文规定的全量 sweep 披露及不可行时记录 `no_go` 的分支，不表示存在成功候选，不表示 τ=4 duty 合格。
- AC2/AC3 未满足：保持既定 actual-context duty 预算时，没有候选满足四条 overlap 记录均调用及目标恢复要求；超预算的原始观察不是验收通过证据。
- AC5/AC6 未满足：质量增量不为正，且错人/严重错人超限；未放宽任何阈值、预算或任务定义。

### Correct inherited duty and complete sweep

Duty 定义为 `validModelSamples/listeningSamples`，来源 `run-oracle-routing.mjs:38`。B0 duty 为 `0.7277227722772277`，B2 duty 为 `0.04950495049504951`。同一 sealed campaign 的 corrected actual-duty 全表如下，完整读数同时保存在 `evidence/cascade/b2prime-routing.json` 与 `docs/experiments/b2prime-routing.md`。

| τ | actual-context duty |
| --- | --- |
| 0 | 0.09900990099009901 |
| 0.2 | 0.11551155115511551 |
| 0.5 | 0.11551155115511551 |
| 1 | 0.11551155115511551 |
| 2 | 0.18894389438943895 |
| 4 | 0.4966996699669967 |
| 8 | 0.6782178217821783 |

- 预算内 τ=0.2、0.5、1 的四条 overlap 调用次数均为 `[0, 0, 0, 0]`；τ=2 为 `[0, 1, 0, 0]`。
- 最佳预算内 τ=2：historical GT 物理丢弃 `1.0215 s`，physical delivery `0.7891096270844905`，不满足 `< 0.35 s` / `> 0.95`。
- 超预算 τ=4：四条调用 `[2, 2, 2, 1]`、物理丢弃 `0.22225 s`、historical physical delivery `0.9770334681013214`，但 actual duty `0.4966996699669967 > 0.20`；`0.19761241749174918` 仅为 `routedSampleFraction`，不再作预算合格声明。
- τ=4 placement delivery 单独为 `0.8905555148636064`，仍低于 `0.95`，不得与 historical physical 列混用。
- 没有 chosen candidate；结论 `no_go`。所有阈值、预算不变，没有为追求绿色重跑模型。

### Quality and safety remain unmet

- τ=4 false accept `2.58 s`，但 `wrongPerson=14`、severe `14`，超过原定 `11` / `7` 上限。
- Full common GT-overlap 上 candidate-minus-B2 的四条 delta 仍为 `[-2.8516761098448455, -0.6119899645437341, -0.10996147171102844, -0.9339947221531189] dB`，全部为负。
- Recovered-only B2-relative SI-SDR delta 仍为 `null`，因为 B2 baseline output 精确为零，不能声称增量 > 0。
- 先前披露的旧 scorer B2 `5.24 s` / severe `11` 与任务 `5.22 s` / `7` cap 的差异保留；不更改旧 evidence 或任务 bounds，也不据此豁免 candidate。

### Sealed inference and reader-only correction

- 只有原始一次 CPU、单线程 campaign：43 次 WeSep + 43 次 CAM++；全部 corrected rederivation、finalize、rebuild、checker 的 `newInferenceCalls=0`。
- 原始 output/context/veto/invocation 私有字节及 task-owned producer source snapshots 全部保留；私有工件在 worktree 外，公开报告无私有路径或 raw payload。
- Immutable invocation 保留旧 producer policy duty label；当前 reader 只接纳这一 derived-label correction，routing/grid 不变，旧 dependencies 仍严格校验。报告区分 producer 与 current-reader code hashes。
- 既有 pinned files、reader maps 与 reports 字节不变；旧 publication exit 13 的历史披露仍有效，不追写成原进程 exit 0。

### Final verified commands and hashes

- `node --import tsx --test test/cascade-b2prime-routing.test.ts` 退出 0：20 pass、0 fail、0 skip，必需五个具名子测实际执行；此读数取代旧 19 pass 版本。
- `npm run typecheck` 退出 0。
- `node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-b2prime-routing.test.ts` 退出 0：2 pass、0 skip。
- Corrected `--all --rebuild` 退出 0；stable 摘要与 corrected 执行版逐字节一致，无第二次推理。
- `check-b2prime-routing` 退出 0，重算 13 records / 7 thresholds / 0 new inference calls。
- 新公开报告完整字节 SHA-256，rebuild 前后均为 `a4251955e30d1e3c269d4f898954fa6b4a0ccf463b4466efea365877eff95095`。
- 新 stable SHA-256：`f8e597f269f6c09259244f3ee54c846e3a5ba0183ae1c3611b7b4c75201dccde`。
- 旧 stable `16e46ba9118e7844459e9cbd8d8ddbdb93354eb307ac38b1e8b7049016643a22` 及其 duty 标签已被取代；旧版本私有 archived copy 保留，旧 hash 不作为当前报告通过证据。
- Canonical `evidence/cascade/real-cascade-evaluation.json` SHA-256 仍为 `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`。

### Verification limits and handoff

- Verify-run 退出 0，classification=`not-evaluated`，reason=`no-scoped-command-declared`。
- `--verify-rerun` 退出 0，但 `state:not-evaluated`、reason=`verify-state-missing`、`files:[]`、`fellBackToScopedGate:true`。没有 scoped command，因此 verify-run 未写 state；这不是 `nothing-to-rerun` pass，也不是 passed gate。此精确记录取代旧的简略 rerun 说明。
- Registry `--check` 退出 1，baseline identical，known-sample `supervisor-bus-identity.sh` 缺失；scan refs=0 / universe=0 / carriers=38。未添加 scanner stub 或 waiver。
- 本次未执行 full suite 或 fan-in；final merge 与 Touches/anti-drift 核对由 coordinator 在导入任务记录后完成，不声称该后续步骤已通过。

该轴仍暗,理由:本任务测量路由与音频质量；未执行结构复杂度或依赖图测量。

### Needs-human reason

实测在 inherited actual-context duty 与质量/安全约束下不存在 jointly feasible candidate。明确的 `no_go` 数据完整保留；不为 chase green 重跑模型，不放宽任务以称 done。请求将任务单独 park 为 `needs-human`，而不是 done。Owner 必须决定是否将负结果交付单独接受、授权真正新的预注册实验，或拒绝 candidate；执行者不自行改写 AC、阈值或预算。

## Blocker

**2027-01-01T14:54:05.948Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 4/8，剩余未勾 4）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：1b3ed68f-11cf-4507-b111-9586836cd137



## Owner disposition — 暂不结案，等两个探针结果（2027-01-01）

- 人 yale 裁定：**先不处置本任务的 no_go 结论**，等下列两个任务的结果出来再定：
  - `gap-long-continuous-target-delivery-probe`（长连续目标交付，≥20 s 素材、0.5 s 间隔分段）
  - `gap-long-target-overlap-overlay-probe`（长录音 + 持续重叠叠加）
- 理由：本任务的 no_go 建立在 4 条 5 s 合成记录、每条重叠 0.98 s 的证据上；若长录音下 B2 恢复，则本任务是**短记录伪影**，其 no_go 需重新解读；若照样失败，则机制与记录长度无关，本结论可定案。
- 因此本任务**保持 needs-human、4/8 不变**：不 superseded、不 done、不重试、不改 AC/预算/阈值。等两个探针落地后由 owner 重新裁定。


## Owner disposition update — 续押至 P0-1+P0-3 出结果（2027-01-02）

- 人 yale 明确：本任务**继续押在 needs-human**，等 `gap-target-decision-per-window-self-enrollment`（P0-1+P0-3，零推理）出结果后**一并处置**，不再单独裁定。
- 押注理由（按现有证据链）：本任务的 no_go 已在三种素材上复现（5 s 合成重叠 → 586 s 长目标 → 长目标 + 3 s 持续重叠）；而 P0-1+P0-3 要验证的是"判决单元本身能否改进"——若它显示逐窗打分/录音内自注册能把重叠内判定召回拉起来，则本任务的 B2′ 结论需要在新判决下重读；若否，则本任务的 no_go 与"需换训练型 personal VAD/TS-VAD"一并定案。
- 边界：**不 superseded、不 done、不改 AC/预算/阈值、不重试、不加勾**（仍 4/8）。若 P0-1+P0-3 判定 `no_go`，本任务随之结案（保留全部扫参与负结果）；若判定有效，则先评估 P0-2，再决定本任务去留。


## Final disposition — no_go 结案（owner 裁定，2027-01-02）

- 人 yale 裁定：本任务**结案**，按 superseded 关闭，**保留全部扫参与负结果**。
- 触发条件已满足：`gap-target-decision-per-window-self-enrollment`（P0-1+P0-3）判定 `no_go` / `enterP02=false` ⇒ 按 2027-01-02 写定的规则，本任务随之结案。

### 负面结论在三代素材上复现

| 素材 | B2 重叠段 | B0 对照 | 结论 |
|---|---|---|---|
| 5 s 合成重叠（pilot 4 条） | 交付 78.1%、重叠加权 SI-SDRi ≈ 0/−2.5 dB，WeSep 调用 0 次 | +4.2 dB | no_go |
| 586 s 长目标（16 文件） | 长目标交付 65–86%（归一化后） | 同档 | 长目标本身不是问题 |
| 长目标 + 3 s 持续重叠（24 条） | 重叠内交付 48%（zh）/ 54%（en），SI-SDRi **−8.6 / −15.9 dB** | 97–100%，**+1.6 / +9.8 dB** | no_go |

### B2′（低 margin 送分离）的单独结论

- zh：交付 48→52%、SI-SDRi −8.6→−6.2 dB，**duty 0.064→0.777**
- en：交付 54→80%、SI-SDRi −15.9→−4.1 dB，**duty 0.052→0.719**
- 即：花到 B0 量级的算力，重叠段仍比 B0 差 8–14 dB ⇒ 是"劣化的 B0"，不是折中方案。

### 判决层的两条改进尝试也失败（P0-1/P0-3）

- 去掉簇级打分（逐窗 + 中值滤波）：重叠内召回 **0.8515 → 0.6117**
- 录音内自注册：召回 0.8378（略降），非目标误收 **0.2641 → 0.3842**（恶化）
- ⇒ 判决层不是"调打分"能修的。

### 保留与不做

- **保留**：本任务全部扫参（τ = 0/0.2/0.5/1/2/4/8）、8 条 AC 的原文与未勾状态（4/8）、三次评测的实测读数与限制披露。
- **不做**：不改任何阈值/预算/定义，不重跑推理，不勾选剩余 AC，不声称任何一条通过。
- **后续方向**（不由本任务执行）：若仍要在重叠上取回目标，需训练型 personal VAD / TS-VAD（文献：arXiv:1908.04284、2005.07272、2303.03849），或接受 B0 的算力成本。