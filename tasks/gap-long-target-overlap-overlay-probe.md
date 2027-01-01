---
id: gap-long-target-overlap-overlay-probe
title: 长录音持续重叠叠加探针：中文单干扰者为主 + 英文对照，判定短记录伪影还是机制失效
status: needs-human
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-long-continuous-target-delivery-probe
---
## Proposal

现有"B2 在重叠上失败"的全部证据是 4 条 **5 s** 合成记录、每条重叠 0.98 s。而在 5 s 记录上，1.5 s 的说话人窗口几乎全是边缘，**没有足够干净的目标上下文**——无法区分"路由机制本身不行"与"短记录伪影"。本任务把长连续目标（≥20 s，来自 `gap-long-continuous-target-delivery-probe` 的同一批选材）与**持续重叠**组合起来，给这个问题一个决定性分叉：

- 若 B2 在长录音 + 持续重叠上恢复 ⇒ 之前的 no_go 是短记录伪影，路由值得重开；
- 若照样丢 ⇒ 机制与记录长度无关，之前结论 robust，可定案。

构造：在长录音的**连续目标段内部**（两侧保留 ≥5 s 干净目标）叠加干扰，**持续 3–8 s**（不是 0.98 s 碎片），SNR 取 −5 / 0 / +5 / +10 dB，沿用既有口径。标签按构造精确（叠加区间 = `target ∩ nonTarget`），完全来自 placement，**不用任何模型输出派生标签**。

两臂干扰素材（2027-01-01 修正后的真实清单，已在 falcon 侧逐一核过文件与时长）：

- **中文主臂**：`falcon-private/vw_sem_h3/asr_wav/` —— **11 个不同中文说话人**（060/070/113/119/127/139/155/168/175/189/190），每人 4 条 clip、**约 16 s 唯一音频**，全员合计约 **180 s**。注意该目录共 308 文件 / 1257 s，但同一 clip 有 7 个变体渲染（`original` / `original_clean` / `av_*`），**必须按内容去重后再用**，不能把变体当独立素材。
- 备用中文：`falcon-private/avnw_20261123/aishell16k/`（AISHELL，4 个说话人 × 约 5.5 s ≈ 22 s；与 `fav-dataset-v0.1` 的 `audio_kind=normal` 同一批素材，fav-dataset 里 99 份是加噪副本，不是 99 段音频）。
- **英文对照臂**：`falcon-private/shofo_yt/sent_materialized_crs/audio/` —— 约 4115 段、平均 4.1 s、合计约 **4.7 h**（无 speaker 标注）。既有 spec 已披露英文 EOT 大概率比中文好拒，故只作对照、结论**偏乐观**。
- **约束**：中文干扰每段唯一音频仅约 4 s，因此每段干扰取 **3–4 s**；若需 6–8 s，可由同一说话人的相邻两段拼接，但**必须在报告中披露拼接点**。**同一说话人不得在所有记录上反复使用**——报告须逐条记录 `interfererSpeakerId`，并断言至少使用 ≥4 个不同说话人。

**范围边界**：本任务是合成叠加，`naturalOverlapVerified` 仍为 false；不得表述为自然重叠或生产可用性结论。

## Plan

1. 红先行 `test/long-target-overlay.test.ts`，六个具名子测：叠加区间与 GT 交集逐样本一致；叠加不改变区间外目标样本（构造侧正臂）；SNR 实现使干扰/目标 RMS 比等于声明值（容差内）；0.5 s 分段规则与长目标探针一致；中文干扰源时长不足 3 s 时必须 fail 而不是静默缩短；标签不得引用任何模型输出（负控：注入 SV/VAD 结果作标签必须被拒）。
2. 选材：**直接复用** `gap-long-continuous-target-delivery-probe` 产出的确定性选材清单（同一批 ≥20 s 文件、累计 ≤600 s），不另行挑选；记录清单 SHA 以便复核。
3. 构造器：新增模块，把干扰按声明 SNR 叠加进目标段的连续区间内部，输出构造后的混合音与精确 placement 标签（`target` / `nonTarget` / 交集即 overlap）。
4. 跑两臂干扰素材 × 四档 SNR × 三臂（B0 / B2 / B2′ τ=2 作为诊断臂）的本地推理（CPU、单线程、不上传/不付费/不训练），写 `evidence/cascade/long-target-overlay-probe.json`。
5. 报告给出：每条记录的 GT 重叠窗口内 SI-SDRi、目标交付率、GT 重叠内物理丢弃秒数、错人/严重错人、duty；按干扰类型（zh / en）分表，不合并。
6. 旧报告与既有 pinned 文件逐字节不动；实现全部落新增文件。⚠️ `cascade-v2.mjs:187` 的 `codeBindings()`（18 文件）与 `activity-root-reader-derivation.json` 的 reader map（20 文件）不得修改；非改不可则**停下报告，等 owner 批准一次显式迁移**，不许自造第二份迁移。

## Acceptance Criteria

- [ ] `node --import tsx --test test/long-target-overlay.test.ts` 退出 0，六个具名子测实际执行、0 skip。
- [ ] 构造器命令退出 0，对每个文件输出叠加后混合音与精确 placement 标签；断言**区间外目标样本与输入逐样本相同**、**声明 SNR 与实测 RMS 比一致**（±0.1 dB）。
- [ ] 选材清单复用 `gap-long-continuous-target-delivery-probe` 的报告并记录其清单 SHA；不得自行另选或扩大素材。
- [ ] 干扰素材清单命令退出 0：按内容 SHA 去重后列出每个说话人的唯一音频时长与 clip 数，断言中文说话人 **≥4 个实际被使用**、`interfererSpeakerId` 逐记录写入报告；同一说话人跨记录复用次数必须披露。
- [ ] 实跑命令退出 0，写出 `evidence/cascade/long-target-overlay-probe.json`；旧报告 `real-cascade-evaluation.json`、`cascade-v2-evaluation.json`、`recall-physical-delivery.json`、`long-target-probe.json` 字节 SHA-256 前后不变。
- [ ] 报告按 zh / en 分开列表，每条给 GT 重叠窗口 SI-SDRi、交付率、重叠内丢弃秒数、错人、duty；**zh 臂必须显式声明实际使用的干扰者数量、每个说话人的唯一音频时长与单段时长上限**（素材实况：11 个中文说话人，每人约 16 s 唯一音频、单段约 4 s；若拼接须披露拼接点，若同一说话人跨记录复用须披露次数）；en 臂必须显式声明"语言差异导致偏乐观"。
- [ ] `node tools/experiments/cascade/check-long-target-overlay-probe.mjs --report evidence/cascade/long-target-overlay-probe.json` 退出 0；对篡改 fixture（把某条 SI-SDRi 抬高、把错人清零、把 zh/en 两组合并成一个数）非零拒绝。
- [ ] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/long-target-overlay.test.ts` 退出 0，确认仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告与文档合入 develop，并**明确回答那个分叉**：B2 在长录音 + 持续重叠下是否恢复（给读数，不给推测）。若恢复，报告须写清与 5 s 记录读数的差异来源；若不恢复，须写清机制与记录长度无关的判据。两种结果都必须保留全部读数与 limitations，不得只留结论句。

## Touches

- `tools/experiments/cascade/long-target-overlay.mjs` (new)
- `tools/experiments/cascade/run-long-target-overlay.mjs` (new)
- `tools/experiments/cascade/check-long-target-overlay-probe.mjs` (new)
- `test/long-target-overlay.test.ts` (new)
- `docs/experiments/long-target-overlay.md` (new)
- `evidence/cascade/long-target-overlay-probe.json` (new)
- `tasks/gap-long-target-overlap-overlay-probe.md`

## Coordinator correction — 干扰素材清单（2027-01-01）

本任务立项时写的是"池内除 owner 外唯一的中文说话人 `source-5`（12.5 s）"，该说法只对**既有 pilot 语料**成立，对 falcon 池不成立。逐一核对后的真实情况：

- `vw_sem_h3/asr_wav`：11 个中文说话人，每人约 16 s 唯一音频（4 条 ~4 s clip），合计约 180 s；目录里的 308 文件 / 1257 s 含 7 种变体渲染，**按内容去重后才是真素材**。
- `aishell16k` / fav-dataset：4 个说话人 ≈ 22 s；fav-dataset 的 792 行里中文 396 行是同一批加噪副本，**不是独立音频**。
- `shofo_yt`：英文约 4.7 h，无 speaker 标注。

因此本任务**可以**用多个不同干扰者，"单一干扰者"的局限已不成立；但中文单段仅约 4 s，"3–8 s 持续重叠"只能靠近 4 s 或拼接实现，两者都必须披露。此修正不改变任务范围、不勾选任何 AC。

## Verification evidence — 2027-01-02

以下工作树核验事实由 coordinator 转交执行 worker 的读数；本次 ABI 记录者未独立执行这些命令。核验工作树为 `/data/home/yale/work/wesep-js-worktrees/gap-long-target-overlap-overlay-probe`，基于 `develop 68ca79d`。

- 写前经 `task_get` 重读，正文与此前快照一致，状态仍为 `ready`，`updatedAt=1798822391388.4531`；随后 `task_check` 返回 `ok=false`、`acTotal=8`、`acChecked=0`、`depsReady=true`。本次仅追加核验记录与人工裁定请求，原 Proposal / Plan / Acceptance Criteria / DoD / Touches / Coordinator correction 全文保留，8 条 AC 全部不勾选、不改写、不豁免。
- 定义冲突：当前 AC4 原文要求中文说话人 ≥4 个实际被使用；当前 AC6 原文仍要求 zh 臂显式声明“单一干扰者、重复使用 12.5 s 素材”。已有 Coordinator correction 明确说明“单一干扰者”的局限已不成立，其末句原文是“此修正不改变任务范围、不勾选任何 AC。”，并非“不修改 AC”的声明。尚未解决的是现行字面 AC 与 correction 的冲突：执行者无法诚实地同时把 ≥4 个实际使用的说话人与单一干扰者作为实际素材描述，不得自行选择一条、改写验收或把不真实描述写入报告。
- 来源报告 SHA-256：`6bae6d687856eeb2ff338b47b66ab4bbe04cec33728bff7b82e8300cd6824908`。
- 选材清单 SHA-256：`7ba8b91377126a061adc2a17e0b2e11ca3d6b9088954f9c4df6afac5cb16b010`；清单共 16 个文件、586.02 s。按两侧各 ≥5 s 干净目标及最短 3 s 叠加计算，连续目标 run 至少需要 `5+3+5=13 s`。只有 `file-001`（28.76 s）与 `file-002`（20.36 s）存在 ≥13 s 的 run；其余 14 个文件的最长 run 均 ≤9.86 s。因此“复用完整同一清单”与“对每个文件输出满足 placement 条件的叠加音频”不能全部同时实现；尚未由 worker 自选 eligible subset 或自行决定不合格文件的输出语义。
- 执行边界：未实施、未运行推理、未编辑或上传音频、未生成本任务报告；worker 报告所有受保护源文件保持不变。
- Setup 已立即调用；缺失 include 时仅把 `.quay/config` 复制到隔离工作树内，未改共享配置。
- `verify-run`：exit 0，但 classification 为 `not-evaluated/no-scoped-command-declared`，不是验收通过。
- `verify-rerun`：exit 0，但 state 为 `not-evaluated/verify-state-missing`，不是验收通过。
- 合并 develop 的结果为 `Already up to date`。
- registry `--check`：exit 1；未改动的 develop 树缺少 known-sample `plugin/scripts/quay-deliver.ts`，属于既有样本自检不适用，不是 bare-pin finding，也不是 pass。
- Coordinator 补充的退出核验：ABI 修改前工作树 `HEAD == develop == 68ca79d2cda12d178a721d15af434935e0d8c8e6` 且 `git status` clean，因此 registry 校准 RED 复现在完全相同的 pristine base 上。
- registry `--check-delta 68ca79d...`：exit 3、`NOT-EVALUATED`；没有 `plugin/scripts` universe，`changed=0/scanned=0/refs=0`，不是 pass。
- Required anti-drift：exit 0，0 actual files / 7 Touches；此读数发生在 ABI 任务提交同步前，coordinator 将在同步后重跑，当前不声称同步后检查已执行。
- 继承来源 checker：worker 以工作树绝对路径执行 `check-long-target-probe.mjs --report <WT>/evidence/cascade/long-target-probe.json`，exit 0，结果为 `{"ok":true,"files":16,"newInferenceCalls":0,"mode":"sealed-report-hashes","rawReplay":false}`。该读数仅确认公开封存快照，不是 raw replay，也不是本任务叠加推理的验收证据。

该轴仍暗,理由:任务验收定义互斥，尚未实施或运行模型，未测量结构或架构漂移。

## Needs-Human

- 日期：2027-01-02。
- 所需人工裁定：请 owner 明确协调 AC4 的“≥4 个中文说话人实际使用”与 AC6 的“单一干扰者、重复使用 12.5 s 素材”实际局限描述，并正式修正冲突的任务定义；执行者不代写或放宽验收。
- 所需选材裁定：请 owner 明确 14 个几何上不满足 placement 条件的文件如何处理，是采用确定性 eligible subset，还是保留全清单并定义全文件输出的处理语义；worker 不自行挑选或扩大素材。
- 恢复条件：等待 owner 明确修正上述定义后再恢复执行；在此之前不实施、不运行模型、不勾选任何 AC、不标记 done。
- 阻碍原因：需要人类对任务定义作出裁定，协调 AC4 与 AC6 的互斥要求，并定义 14 个几何上不合格文件的处理方式；owner 修正之前不得恢复执行。

## Blocker

**2027-01-01T16:59:25.649Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/8，剩余未勾 8）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：cde01b88-7752-4fff-ad57-895f5ebe7a72

## Author ruling — 两处定义冲突的修正（任务作者，2027-01-02）

**1. 「单一干扰者、重复使用 12.5 s」作废。** 该表述来自立项时对**既有 pilot 语料**的核对，对 falcon 池不成立；实测 `vw_sem_h3/asr_wav` 有 **11 个中文说话人**（每人约 16 s 唯一音频、单段约 4 s），故 AC6 改为要求披露**实际使用的干扰者数量与各自素材时长**，与 AC4「≥4 个实际使用」不再冲突。AC4 保持不变。

**2. 几何不合格文件的处置：采用确定性 eligible subset。** 判据（机械可判、报告中必须原文写出）：

- 干扰叠在**最长连续目标段内部**，并要求该段**两侧各保留 ≥3 s 干净目标上下文**（足以让 1.5 s 说话人窗口不落在边缘）；干扰时长取中文单段上限 **3 s**（拼接另计并披露）。
- ⇒ **eligible ⇔ 最长连续目标段 ≥ 3 s + 2×3 s = 9 s**。
- 按此规则，16 个选中文件中满足者为 28.76 s / 20.36 s / 9.86 s 三个；其余 **13 个不满足，排除**，排除清单与逐条理由必须写入报告。
- 不分桶推断：eligible n=3，按既有规则 `n<3` 不得单独用作总体推断；n=3 时也只作描述性读数。
- 若某文件虽满足 9 s 但两侧上下文实际达不到 3 s（例如连续段在文件边界处），该文件同样排除并写明理由。

**不变**：不放宽任何其它 AC、不重跑无关模型、不改旧报告字节、不勾选任何 AC；本次仅消除自相矛盾并给出确定性选材规则。
