---
id: gap-long-target-overlap-overlay-probe
title: 长录音持续重叠叠加探针：中文单干扰者为主 + 英文对照，判定短记录伪影还是机制失效
status: ready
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

- [x] `node --import tsx --test test/long-target-overlay.test.ts` 退出 0，六个具名子测实际执行、0 skip。
- [x] 构造器命令退出 0，对每个文件输出叠加后混合音与精确 placement 标签；断言**区间外目标样本与输入逐样本相同**、**声明 SNR 与实测 RMS 比一致**（±0.1 dB）。
- [x] 选材清单复用 `gap-long-continuous-target-delivery-probe` 的报告并记录其清单 SHA；不得自行另选或扩大素材。
- [x] 干扰素材清单命令退出 0：按内容 SHA 去重后列出每个说话人的唯一音频时长与 clip 数，断言中文说话人 **≥4 个实际被使用**、`interfererSpeakerId` 逐记录写入报告；同一说话人跨记录复用次数必须披露。
- [x] 实跑命令退出 0，写出 `evidence/cascade/long-target-overlay-probe.json`；旧报告 `real-cascade-evaluation.json`、`cascade-v2-evaluation.json`、`recall-physical-delivery.json`、`long-target-probe.json` 字节 SHA-256 前后不变。
- [x] 报告按 zh / en 分开列表，每条给 GT 重叠窗口 SI-SDRi、交付率、重叠内丢弃秒数、错人、duty；**zh 臂必须显式声明实际使用的干扰者数量、每个说话人的唯一音频时长与单段时长上限**（素材实况：11 个中文说话人，每人约 16 s 唯一音频、单段约 4 s；若拼接须披露拼接点，若同一说话人跨记录复用须披露次数）；en 臂必须显式声明"语言差异导致偏乐观"。
- [x] `node tools/experiments/cascade/check-long-target-overlay-probe.mjs --report evidence/cascade/long-target-overlay-probe.json` 退出 0；对篡改 fixture（把某条 SI-SDRi 抬高、把错人清零、把 zh/en 两组合并成一个数）非零拒绝。
- [x] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/long-target-overlay.test.ts` 退出 0，确认仓内无音频/嵌入/逐帧分数/私有绝对路径。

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

历史声明（已由下方完成测量记录取代）：该轴仍暗,理由:任务验收定义互斥，尚未实施或运行模型，未测量结构或架构漂移。

## Needs-Human

- 日期：2027-01-02。
- 所需人工裁定：请 owner 明确协调 AC4 的“≥4 个中文说话人实际使用”与 AC6 的“单一干扰者、重复使用 12.5 s 素材”实际局限描述，并正式修正冲突的任务定义；执行者不代写或放宽验收。
- 所需选材裁定：请 owner 明确 14 个几何上不满足 placement 条件的文件如何处理，是采用确定性 eligible subset，还是保留全清单并定义全文件输出的处理语义；worker 不自行挑选或扩大素材。
- 恢复条件：等待 owner 明确修正上述定义后再恢复执行；在此之前不实施、不运行模型、不勾选任何 AC、不标记 done。
- 阻碍原因：需要人类对任务定义作出裁定，协调 AC4 与 AC6 的互斥要求，并定义 14 个几何上不合格文件的处理方式；owner 修正之前不得恢复执行。

## Author ruling — 两处定义冲突的修正（任务作者，2027-01-02）

**1. 「单一干扰者、重复使用 12.5 s」作废。** 该表述来自立项时对**既有 pilot 语料**的核对，对 falcon 池不成立；实测 `vw_sem_h3/asr_wav` 有 **11 个中文说话人**（每人约 16 s 唯一音频、单段约 4 s），故 AC6 改为要求披露**实际使用的干扰者数量与各自素材时长**，与 AC4「≥4 个实际使用」不再冲突。AC4 保持不变。

**2. 几何不合格文件的处置：采用确定性 eligible subset。** 判据（机械可判、报告中必须原文写出）：

- 干扰叠在**最长连续目标段内部**，并要求该段**两侧各保留 ≥3 s 干净目标上下文**（足以让 1.5 s 说话人窗口不落在边缘）；干扰时长取中文单段上限 **3 s**（拼接另计并披露）。
- ⇒ **eligible ⇔ 最长连续目标段 ≥ 3 s + 2×3 s = 9 s**。
- 按此规则，16 个选中文件中满足者为 28.76 s / 20.36 s / 9.86 s 三个；其余 **13 个不满足，排除**，排除清单与逐条理由必须写入报告。
- 不分桶推断：eligible n=3，按既有规则 `n<3` 不得单独用作总体推断；n=3 时也只作描述性读数。
- 若某文件虽满足 9 s 但两侧上下文实际达不到 3 s（例如连续段在文件边界处），该文件同样排除并写明理由。

**不变**：不放宽任何其它 AC、不重跑无关模型、不改旧报告字节、不勾选任何 AC；本次仅消除自相矛盾并给出确定性选材规则。

## Evidence — completed overlay measurement

本节依据 coordinator 提供的已核验读数记录，implementation/evidence commit 为 `b81623a`，执行工作树为 `/data/home/yale/work/wesep-js-worktrees/gap-long-target-overlap-overlay-probe`。本次 ABI 记录者读取了该工作树的文档和测试源码，但未独立运行测试、构造、推理或 checker。以下命令退出码与数值归属于 coordinator/worker 及其独立复核者提供的证据，不伪称本记录者亲自执行。

旧 `Verification evidence` 与 `Needs-Human` 保留作历史审计；其中尚无实现、未运行模型、等待干扰者/几何裁定的事实已由后续 Author ruling 与本节取代。当前按 Author ruling 的确定性 eligible subset 执行，而非自行放宽上下文、另选或扩大素材。本次仅改正文：删除陈旧 driver-owned Blocker、勾选有证据的 AC、追加本节；不改 Proposal/Plan/AC 原文/DoD/Touches/Author ruling，不执行状态迁移或 done。

### AC accounting and publication exit-code limit

- AC1、AC2、AC3、AC4、AC6、AC7、AC8 有下述证据，勾选共 7/8；AC5 保持未勾，原文与阈值均不变。
- AC5 的报告产出与四份旧报告不变已有证据，但其字面要求“实跑命令退出 0”尚未由本次提供的退出码满足：最初 admitted `--run` 完成全部模型输出与 execution receipt 后，publication wrapper 因 top-level-await import cycle 退出 **13**，不得追写为 exit 0。
- 修复 wrapper 后，`--rebuild` **exit 0** 从保留的真实执行结果成功恢复发布，新增推理 **0**；再次 `--rebuild` exit 0 且完整报告字节一致。这证明发布恢复与复算成功，不把恢复命令称为原始实跑命令 exit 0，也不自动豁免 AC5。不得仅为凑绿色重复昂贵推理；本次不改写其验收定义。

### Tests, construction and fixed source selection

- 完整 focused test file：13/13 pass、0 skip，包含六个必需具名构造/标签子测；`scope-and-privacy`：1/1 pass；`npm run typecheck`：exit 0。
- 构造器 exit 0：author-approved eligible 3 个目标 × zh/en × 四档 SNR = **24 mixtures**；13 个不合格文件逐条保留排除理由；无重新选材或扩展。
- 区间外样本 mismatch **0**；声明/实测 SNR 最大误差 **0.0003943694723247404 dB**，低于 ±0.1 dB。
- Frozen source report SHA-256：`6bae6d687856eeb2ff338b47b66ab4bbe04cec33728bff7b82e8300cd6824908`；selection SHA-256：`7ba8b91377126a061adc2a17e0b2e11ca3d6b9088954f9c4df6afac5cb16b010`。
- Eligible 为 file-001 / file-002 / file-003，最长 run 分别 28.76 / 20.36 / 9.86 s；遵守 Author ruling 的 `eligible ⇔ 最长连续目标段 ≥ 3 s + 2×3 s = 9 s` 与两侧各 ≥3 s 上下文。n=3 仅描述性报告；其中实际 ≥20 s 的目标仅两个。

### Explicit inventory, source diversity and reuse

- 显式 `--inventory` exit 0。zh：11 个说话人、44 个 SHA 去重 canonical clips、总计 **179.52 s**，不把七种变体渲染当独立素材。
- 实际使用 **060/070/113/119 四个中文说话人**，逐记录写入 `interfererSpeakerId`。每人可用唯一音频 **16.32 s**、单 clip 上限 **4.08 s**；各取 **3 s** 唯一片段，跨三个目标复用 **3 次**（9 arm evaluations）；无拼接、splice 列表为空。
- 四个中文说话人与四档 SNR 一一映射，speaker/SNR 因此混杂，不能把网格解释为隔离的 SNR 因果效应；没有单一说话人用于全部中文记录。
- en：**4115** 个唯一 sentence clips、**17657.69075 s**，speaker labels unknown，不把 clip 身份当说话人身份。文档与报告显式披露“语言差异导致偏乐观”，只作对照，不合并 zh/en。

### Actual measurement, integrity and repeatability

- 已完成 **24 mixtures × 3 arms = 72 outputs**，本地 CPU / 1 inference thread；实际 **512 WeSep calls / 382 veto embeddings**；测量阶段 **946.140270083 s**，其中 detector **135.815705677 s**。计时是实测离线阶段读数，不作无偏延迟/性能结论。
- 四份 protected reports 的 SHA-256 前后不变；全部 **25** 个历史 pinned source files 字节不变，没有第二份迁移或修改原 producer/reader maps。
- 公开报告 `evidence/cascade/long-target-overlay-probe.json` 完整文件 SHA-256：`24eb8e2ff580eb984031f9c95236263d95e6f2fd2f551c8cf0bd02d56a487363`。
- `docs/experiments/long-target-overlay.md` 包含全部 **72** 条 individual rows，按 zh/en 分开，并含 inventory、排除清单、局限与独立报告 seal。
- 实际 checker exit 0：`rawReplay=true`、72 rows、`newInferenceCalls=0`；从保存的 predictions、分离 blocks 与冻结 veto 重放输出并复算指标。
- 三个 coherently rehashed CLI mutations（抬高 SI-SDRi、错人清零且重绑 groups、zh/en 合并）均被 **exit 1** 拒绝。
- 独立 Python stdlib 对全部 72 条真实输出重算，数值 mismatch **0**、无新推理；另一个只读 reviewer 确认五个已发现问题均修复，重跑 raw checker exit 0 并确认上述 exact SHA。它们不是独立模型重推理。
- 无私有 receipts 的 clean indexed export 在不同 root 下通过 sealed hashes only（`rawReplay=false`）；该模式是封存哈希核对，不冒充 raw replay。三个 missing dependency-pin 负控逐个 exit 1，恢复后 exit 0。
- 不提交私有音频、embeddings、frame scores 或绝对私有 locators。当前 reader/producer 绑定与原始 source snapshots 区分保存；所有修复与派生复算均无重复推理。

### Measured decision and bounded interpretation

- 结论：**`not-restored-in-this-probe`**。zh B2 mean GT-overlap SI-SDRi **−11.0996841993 dB**、physical delivery **0.4806294853**、drop **18.6899375 s**、actual-context duty **0.0636537237**。
- 两个实际 ≥20 s 的目标分别看，B2 zh physical delivery 为 **0.1372792164 / 0.6729366403**；在这些较长干净上下文下仍未恢复，不能把此前失败仅用这些记录的短长度解释掉。但这不是通用“机制与长度无关”的因果证明，未做成对时长干预，不声称所有长度条件下不变。
- zh B2′ τ=2 delivery **0.5215293554**、duty **0.7674252069**；en B2′ delivery **0.7965398946**、duty **0.7189688097**；二者均超过未改动的 **[0.10, 0.20]** duty 预算，不选为可行 rescue。
- en B2 delivery **0.5412945866**、mean SI-SDRi **−18.3529650323 dB**；英文只作偏乐观对照，不与中文汇总。
- Historical physical metric 保留 inherited mixture-input exact-zero exclusion；clean-target support 另命名，不混用分母。Duty 为 validModelSamples/listeningSamples，routed fraction 与 padded-context duty 单列。
- wrong/severe 是明确披露的 **clean-stem energy-dominance PROXIES**，不是人工确认的错人/严重错人；exclusive-nontarget 指标为 **null**，因本构造没有 exclusive-nontarget 区间。
- 三秒指 **SOURCE PLACEMENT**，不保证三秒连续人声同时发声；能量/voice-support proxy 分开披露。目标归属继承 source 的 owner-self-reported 假设。`naturalOverlapVerified=false`、`productionGo=false`；不声称自然重叠、人工语音确认或生产可用。

### Gate and integration limits

- Driver verify-run/rerun process exit 0，但分别为 `not-evaluated/no-scoped-command-declared` 与 `not-evaluated/verify-state-missing`，不是 passed gates。
- Registry `--check` exit 1：非 quay 基线缺少 known sample；实质 `--scan` 为 0 refs / 39 carriers / universe 0，不称绿色 registry gate。
- Worker 未运行 full suite 或 fan-in。本次 ABI 写入不证明报告/文档已经合入 develop，也不把测试通过当 DoD 全部满足；未执行 lifecycle/status transition。

该轴仍暗,理由:本次仅测离线音频交付与路由，未测量 L_D/L_G 架构轴，测试通过不替代架构读数。

## Evidence — real-run continuation and final AC5 verification

本节补充 coordinator 提供的最终恢复证据，续做实现 commit 为 `0fcdcfd`（coordinator 确认其祖先为 `b81623a`）。本次 ABI 记录者只读核对了工作树内 runner、checker、原始 execution checkpoint 与两份实际日志，未亲自运行命令、重推理、重算文件 SHA 或验证 git 祖先；退出码及最终文件哈希由 coordinator 的实际执行证据提供。本节保留且明确区分原始 exit 13、后续 `--rebuild` exit 0 与最终 `--run --resume` exit 0，不删改此前真实历史。

### Remaining AC5 adjudication

- 正式实跑续做命令为 `node /data/home/yale/work/wesep-js-worktrees/gap-long-target-overlap-overlay-probe/tools/experiments/cascade/run-long-target-overlay.mjs --run --resume`，coordinator 实际执行 **exit 0**。实际输出记录 `ok=true`、`mode=resumed-completed-real-run`、`records=72`、`newInferenceCalls=0`，content SHA 与下列最终报告一致。
- 这是同一个已经物理完成推理的真实 run 的 checkpoint-aware continuation，不是新的 inference run，也不是把原始 exit 13 追写成成功。AC5 未要求第二次新推理或禁止合法断点续做；现有实际 run 的续做命令成功退出并验证/完成同一报告发布，因此其“实跑命令退出 0”现有证据满足。四份 protected reports 的哈希不变条件仍满足。
- 本次仅将剩余 **AC5** 从未勾改为勾选；其余七条勾选保留，**8/8**。AC5 原文字句不变，没有豁免、降低要求或改写状态。前节 7/8 与 AC5 待满足的记载保留为续做能力到位之前的历史，不再代表当前验收读数。

### Checkpoint validation and fail-closed behavior

- 直接读取 runner 的 `execute({resume})`：resume 分支先要求真实 `execution.json`，随后进入 `rebuild()` 的完整 `deriveRaw`，在返回成功前重放并验证全部 **72** 条 arm outputs、模型块、冻结 veto、输出字节、call counts、source/report bindings 与 preserved hashes；该分支先于模型 admission 返回，没有恢复失败后转入新推理的 fallback。
- 直接读取原始 execution checkpoint：provider **cpu**、threads **1**、actualSeparationCalls **512**、reverifyCalls **382**；这些计数由 checker 与缓存实际 block/receipt 集合核对，resume 没有伪称新产生 512 次调用。
- 普通 `--run` 仍拒绝已发布结果；`--resume` 不可单独使用或与 inventory/construct/rebuild 混用。
- Coordinator 实测 fresh export 下 missing checkpoint / incomplete receipts 均 **exit 1**、无新输出/新模型调用；present-corrupt cache 不回退到 public seal。独立 reviewer 检查 resume delta 未发现 blocker，确认 recovery 无路径进入 inference 且 incomplete receipts 不能通过。此处是静态/负控证据，不是独立新模型执行。

### Final envelope, tests and hash provenance

- 最终公开 report 完整文件 SHA-256：`7a45bc46372c156667dc8ce4c343b44620e37fce200fd68c64951c1fa7e327d6`；content SHA-256：`d38384c346a002a1965014e2f152c9f0cce186a8953aca33e733a11d3e386876`。
- 先前完整文件 SHA `24eb8e2ff580eb984031f9c95236263d95e6f2fd2f551c8cf0bd02d56a487363` 的首版已作为 `first-verified-report-before-resume.json` 私有保留。Coordinator 逐字段比较确认只有 `bindings.implementation` 与 enclosing content hash 改变；records/groups/selection/inventory/policy/execution/model outputs/counters 全部一致。因此原测量读数和结论未变，没有重新拟合、重选素材或重跑模型。
- 前一独立 reviewer 的 raw checker 验证针对 **旧 SHA**；不声称其独立复算/认证了新的最终 SHA。最终 envelope 的主 worker raw checker 实际 **exit 0**，日志为 `rawReplay=true`、72 records、`newInferenceCalls=0`，验证最终 source bindings 与同一 raw analytics。
- 最终完整 focused tests **15/15 pass、0 fail、0 skip**，包含 completed-run resume 与 resume mode conflict 测试；privacy **1/1 pass、0 skip**；typecheck exit 0；最终 raw checker exit 0。ABI 记录者直接读取最终日志而未自行执行测试。
- 最终 **25 个历史 source pins + 3 个 additive dependency pins** 及四份 protected report hashes 继续不变；coordinator 的 clean new export 在无 raw receipts 条件下通过最终 sealed SHA mode exit 0，明确 `rawReplay=false`，不冒充 raw replay。
- Registry 最新 substantive scan 为 **40 carriers / 0 refs / universe 0**；`--check` 仍因相同 known-sample baseline 返回 1，不称通过。此前 39 carriers 的记录保留为旧扫描快照。

### Read evidence and unchanged integration boundary

- 续做输出日志：`/data/home/yale/work/wesep-js-worktrees/gap-long-target-overlap-overlay-probe/.quay/overlay-real-run-resume.txt`。
- 最终测试/typecheck/raw-checker 日志：`/data/home/yale/work/wesep-js-worktrees/gap-long-target-overlap-overlay-probe/.quay/overlay-final-tests.txt`。
- 原执行 checkpoint：`/data/home/yale/work/wesep-js-worktrees/gap-long-target-overlap-overlay-probe/.quay/long-target-overlay-run-v1/execution.json`。这些是工作树私有核验定位，不写入公开 report 的媒体 locators。
- 本次 body-only ABI 写入保留 Proposal/Plan/全部 AC 措辞/DoD/Touches/Author ruling 与全部历史 audit；不执行 status/lifecycle，不声称 full suite、fan-in、develop integration 或 DoD 整体已通过。`not-restored-in-this-probe`、非通用因果长度不变性、proxy 指标与非自然重叠局限均不变。

该轴仍暗,理由:本次仅测离线音频交付与路由，未测量 L_D/L_G 架构轴，测试通过不替代架构读数。
