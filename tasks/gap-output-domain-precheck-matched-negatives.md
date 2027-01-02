---
id: gap-output-domain-precheck-matched-negatives
title: 输出域预检修正版：同语料负类 + headroom 前置（不足判 not_evaluable）+ 重叠污染窗口入表
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

### 为什么重做：前作的裁决被类别设计预设了

`gap-output-domain-separability-precheck`（done，8/8）返回 `no_go`，两条理由 `improvement-below-0.05` 与 `permutation-not-chance`。逐条核查后，该裁决**不支持**「输出域验证这条路不走」。

**缺陷 1 —— +0.05 门槛在该负类上数学不可达。** 实测 `cos_in = 0.9824`，AUROC 上限 1.0，**最大可能增益 0.0176 < 0.05**。只要负类选成「输入域已经几乎分得开」的块，输出域再怎么好也只能得到 `no_go`。裁决由负类设计决定，不是对输出域的证伪。

**缺陷 2 —— 正负类跨语料。** 正类 = owner pilot 97 块 + 长目标池 296 块（owner 自己录音）；负类 = falcon 208 块（`shofo_yt` 英文 120 + `vw_sem_h3` 中文 88）。`main.byNegativeLanguage.en` 一行为中文正类 vs 英文负类，`cos_in = 0.9950`。**归因边界**：该行同时混入**语言、信道、语料、录音条件**四个因子，**不能单独证明「测的是语言」**；能确定的只是该行的绝对 AUROC 不能被解释为目标存在判别。前作的 `limitations` 未列出这一条。

**缺陷 3 —— 置换负控的失败被误归因。** 置换后 zh 仍有 `0.8647 / 0.8791`（en 为 `0.5302 / 0.5632`，接近 chance）。固定换一个他人注册、两个域都还分得开 ⇒ 与**类别不可交换**（不同语料/语言/录音条件）一致；不是「判据在测别的东西」的唯一解释，也不是判据无效的证明。

**缺陷 4 —— 实际失效区间没被测。** `mixed 8` / `partial 26` 被排除，而重叠污染窗口正是判定真正失效的地方；测的全是纯块。

**唯一站得住的读数**：`diff = +0.0031`，CI `[-0.0029, +0.0094]`。**结论措辞限于**「在该数据与该评分下**未观察到稳定增量**」。CI 含 0 是**未观测到差异**，**不是等效性证明**；不得写成「无增量」「输出域没有信息」「输出域路线不走」。另一处边界：配对差**不自动**抵消混淆——输出变换本身可能改变信道/语言信息，所以「混淆在两域同等作用」是假设而非定理。

### 本任务的三处修正

**① 负类改为同语料、同录音条件、同语言，且配对规则在看分数之前冻结。**

- 负类只能取自 owner pilot / 长目标池**自身**：同一录音文件、同一采录链路、同一语言；块内 target 归属为 0 且至少含一个他人说话人。
- **禁止跨语料负类进入主判据**（falcon 只入「外部压力测试」节）。
- **配对规则与负类清单必须在计算任何 `cos_in` / `cos_out` 之前确定并记 SHA**。事后任何增删改（包括"补几个更难的块"）必须作为 `protocol-violation` 披露，不得静默进行；带 `protocol-violation` 的那次结果不得用于裁决。
- **`AUROC(cos_in)` 预期落在 0.8–0.9 是「披露目标」，不是「选择条件」。** 实际值高于 0.95 或低于 0.8 时**如实报告实际值**，按 ② 的机制处理；**严禁**为了落进该区间更换、增删、重排负类块——那等于按结果造难度，会直接制造出本任务要检验的 Δ。报告必须同时列出「实际 cos_in」与「是否落在预期区间」，并显式声明该区间未被用于挑样本。

**② 取消固定 +0.05 绝对门槛，并把「判据不适用」与「数据不足」分成两个状态。**

`headroom = 1 − AUROC(cos_in)`。裁决集合四种，互斥：

- **`criterion_inapplicable`**：`headroom < 0.05`。含义**严格限定**为「**固定增量判据在这组成绩上不可测**」。**不得**判 `no_go`，**也不得**表述为「目标存在判定不可评」「高 AUROC 本身说明不了目标存在能力」——那只说明这把尺不适用，不说明问题没有答案。
- **`data_insufficient`**：主判据层（`target+other` + `turn-boundary`）任一层在**任一类别**上 n < 30，或同语料负类总数 < 30。
- **`go`**：`headroom ≥ 0.05` 且 `AUROC(cos_out) ≥ 0.80` 且 `AUROC(cos_out) − AUROC(cos_in)` 的**分组**配对 bootstrap 95% CI 下界 > 0。
- **`no_go`**：`headroom ≥ 0.05` 且上述条件不满足。

常数（0.80、0.05、0.05、n=30）不得事后再调。

**③ 分层：类别的极性由窗口内目标支持决定，不由层名决定。**

每个 2 s 块按 20 ms 归属帧计算 `targetSupportRatio` 与 `otherSupportRatio`。

**关键约定：正负类的极性只由 `targetSupportRatio` 决定**（>0 为正类，=0 为负类）。层名只是**子集筛选器**，不携带极性。因此：

| 层 | 判定条件 | 该层可能含的类别 |
|---|---|---|
| `only-target` | target>0，other=0 | 正类 |
| `only-other` | target=0，other>0 | 负类 |
| `target+other` | target>0 且 other>0 | **正类为主**（target 存在） |
| `turn-boundary` | 窗口内含说话人切换 | **两类都可能有**：切换后有目标支持 = 正类；全程无目标支持 = 负类 |
| `near-silent` | 输出近静音（不分层，跨层标记） | 按其 targetSupportRatio 定极性 |

**强制要求**：

- **每个 AUROC 必须显式报告它用到的正类 n 与负类 n**，且 `n ≥ 30` **指的是每一类各自的块数**，不是该层总块数。任一类不足 30 ⇒ 该层不报 AUROC，只报计数并标 `insufficient-n`。
- **`target+other` / `turn-boundary` 不得整体归入任一极**：`turn-boundary` 必须按切换后是否有目标支持拆成两个子集分别计数与分别报告。
- **主判据层是 `target+other` + `turn-boundary`**（部署场景），`only-target` / `only-other` 单列为参照。前作以纯块为主是选错了层。
- **主指标落回已核的逐样本（20 ms）归属**；AUROC 只作描述，块级 AUROC 不得单独作为裁决依据。
- `near-silent` **不得静默剔除**：分方向披露并计入端到端代价——目标支持上的近静音输出是**潜在漏听**，非目标上的近静音输出是**潜在正确拒绝**。前作把 89 个 nearSilent 从 AUROC 剔除后，端到端代价随之消失，这一点必须补回。

### 分组与不确定性

- 划分按**录音（source 文件 SHA）与说话人分组**；calibration / heldout 在看分数之前固定。
- **不得把 339 个块当作 339 个独立对象**：CI 用**分组**配对 bootstrap（按录音/说话人整组重采样），报告实际分组数与每层分组数。
- **n ≥ 30 是块数门槛，不等于独立样本量**：若某层的分组数 < 10，该层 CI 必须标注「描述性，不用于裁决」。
- 按块独立重采样的 CI 可以并列给出，但必须标注「仅描述、不用于裁决」。

### 素材与预注册预算

- **正类**：复用已 hash 校验的 owner 正类块，`positiveTseCalls` 必须为 0。
- **负类**：同语料构造，先清点（来源文件、source SHA、他人段来源、可切完整 2 s 块数），清单在评分前冻结并记 SHA。
- 负类 TSE 调用上限 **≤240 块**；本地 CPU 单线程、0 上传、0 训练、不付费。
- 跨语料 falcon 只作**外部压力测试**，单列一节，显式声明不进主判据、不参与任何裁决。
- **本任务不扩大任何数据授权**：同语料负类不足时如实报告 `data_insufficient`，不申请新语料。

### 复用与不改动

- **不修改** `evidence/cascade/output-domain-separability.json`、`docs/experiments/output-domain-separability.md`、`tools/experiments/cascade/output-domain-separability.mjs` 的任何字节。前作报告与其 done 状态原样保留；本任务产出**新**报告。
- 前作的 `Δ.05` 规则**保持为其自身协议下的历史结论**，不在新协议下改写它；新协议预注册自己的判据。
- **不实现条件门**：即使裁决为 `go`，门的实现属后续独立任务。

<!-- dedup-ref -->
前作 `gap-output-domain-separability-precheck`（done）已承载同一机制的首次预检并返回 `no_go`；本任务是**对同一机制的修正版重做**（负类可交换性 + 余量前置 + 分层与类别极性约定 + 分组 CI），不是重复立案：不改写前作报告、不改变其 done 状态、不继承其勾选，且明确说明前作裁决不成立的理由。

### 非目标

- 不判定任何门（输出域门、拒绝门）的收益；本任务只回答「输出域分数是否比输入域分数多带走可分性」。
- **不回答**「任一域是否已足够做 miss-first 判定」——那是另一个问题（需要工作点上的目标保留率/误放代价，不是 AUROC），本任务不替代它，也不据本任务结果推断它。
- 不启动训练路线（personal VAD / TS-VAD）。
- 不改动任何已 done 任务的勾选或状态。

### 作者修订记录（立案后、未被领取前）

初版把「`cos_in` 落到 0.8–0.9」写成了负类的**设计目标**，等于允许按结果挑选负类难度，会直接制造出本任务要检验的 Δ。已改为：配对规则与清单**先冻结并记 SHA**，`0.8–0.9` 降级为**披露目标**，实际值照报；事后变动记 `protocol-violation`。同时把 `not_evaluable` 拆成 `criterion_inapplicable` 与 `data_insufficient`；把「无增量」收窄为「未观察到稳定增量，CI 含 0 ≠ 等效性」；分层改为**极性由 targetSupportRatio 决定、层名只做子集筛选**，每层必须分别报告两类 n，`n≥30` 是**每类**块数而非层内总数；`near-silent` 不得静默剔除；CI 改为按录音/说话人分组重采样并披露分组数。

## Acceptance Criteria

- [ ] `node --import tsx --test test/output-domain-precheck-matched-negatives.test.ts` 退出 0，**八个具名子测**实际执行、0 skip：(a) `headroom < 0.05` ⇒ `criterion_inapplicable`，且**不是** `no_go`、**不是** `data_insufficient`；(b) `headroom ≥ 0.05` 且差值 CI 下界 > 0 ⇒ `go`；(c) `headroom ≥ 0.05` 且 CI 含 0 ⇒ `no_go`；(d) 某一类别 n < 30 ⇒ 该层不报 AUROC 且 `data_insufficient`；(e) 极性由 `targetSupportRatio` 决定：同一 `turn-boundary` 层中 target>0 的块进正类、target=0 的块进负类，不得整体归入任一极；(f) 跨语料负类被隔离，不进入主判据聚合；(g) 看完 `cos_in` 后负类集合发生任何变动 ⇒ 报告标 `protocol-violation`，且该次结果不得用于裁决；(h) 某层分组数 < 10 ⇒ 该层 CI 被标为「描述性、不用于裁决」。
- [ ] 负类清点命令退出 0，写出同语料负类清单（来源文件、source SHA、他人段来源、可切完整 2 s 块数）与**冻结 SHA**；报告实际 `AUROC(cos_in)` 及是否落在 0.8–0.9 预期区间，并显式声明该区间未被用于挑样本。若同语料候选 < 30 块，命令仍退出 0 并进入 `data_insufficient` 分支。
- [ ] 复算命令退出 0，写出 `evidence/cascade/output-domain-precheck-matched-negatives.json`，断言 `positiveTseCalls = 0`、负类 TSE 调用 ≤240、上传与训练均为 0。
- [ ] 报告按层给出 `only-target` / `only-other` / `target+other` / `turn-boundary`（拆为"切换后有目标支持"/"全程无目标支持"两个子集）/ `near-silent` 各自的 `targetSupportRatio` 分布、**正类 n 与负类 n（分别列出）**、`AUROC(cos_in)`、`AUROC(cos_out)`、差值、**分组**配对 bootstrap 95% CI 与分组数；任一类 n < 30 时该层只报计数并标 `insufficient-n`，不报 AUROC。
- [ ] 报告给出 `headroom` 计算过程与 `decision ∈ {go, no_go, criterion_inapplicable, data_insufficient}` 之一；**主判据层为 `target+other` + `turn-boundary`**，主指标为逐样本 20 ms 归属。
- [ ] `near-silent` 分方向披露（目标支持近静音 / 非目标近静音），并给出其对应的端到端漏听秒数与误放秒数；不得以「已从 AUROC 剔除」代替披露。
- [ ] 划分按录音 SHA / 说话人分组，报告实际分组数与 calibration/heldout 分组；裁决用 CI 由**分组**重采样得出；若同时给出按块独立 CI，必须标注「仅描述、不用于裁决」。
- [ ] 外部压力测试节单列跨语料 falcon 结果并显式声明「不进主判据」；checker 对该节被混入主聚合非零拒绝。
- [ ] checker `check-output-domain-precheck-matched-negatives.mjs` 退出 0；对五类篡改非零拒绝：把 `headroom` 算大以越过门槛、把 `target+other`/`turn-boundary` 整体归入单极、把跨语料负类计入主判据、把按块独立 CI 冒充分组 CI、在某一类别 n<30 时仍然报出 AUROC。
- [ ] **不改动断言**：`git diff --exit-code develop -- evidence/cascade/output-domain-separability.json docs/experiments/output-domain-separability.md tools/experiments/cascade/output-domain-separability.mjs` 退出 0（三个前作文件字节不变）。
- [ ] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告合入 develop，给出 `go` / `no_go` / `criterion_inapplicable` / `data_insufficient` 四者之一的明确裁决，附 `headroom` 数值、分层表（含每类 n 与分组数）、分组 CI。

- 若为 `criterion_inapplicable`，必须表述为「固定增量判据在饱和输入分数上不可测」，并**不得**写成「输出域路线不走」或「目标存在判定不可评」。
- 若为 `data_insufficient`，必须写明缺多少、缺哪一类语料；**不得**以扩大数据范围来规避，只能如实报告。
- 任何结论的措辞限于「在该数据与该评分下未观察到稳定增量」；不得把 CI 含 0 写成等效性或无信息。
- 报告必须包含一节「本任务未回答的问题」，明确列出「任一域是否已足够做 miss-first 判定」不在本任务范围内。

只给 AUROC 不给裁决、跳过 `headroom` 前置检查、用跨语料负类充当主判据、`near-silent` 静默剔除、或某类别 n<30 仍报 AUROC，均不算落地。

本报告不改变 `gap-output-domain-separability-precheck` 的任何勾选与 done 状态；若裁决与该前作相反，两份报告并存，由 owner 裁定以哪份为准。

## Touches

- `tools/experiments/cascade/output-domain-precheck-matched-negatives.mjs` (new)
- `tools/experiments/cascade/check-output-domain-precheck-matched-negatives.mjs` (new)
- `test/output-domain-precheck-matched-negatives.test.ts` (new)
- `docs/experiments/output-domain-precheck-matched-negatives.md` (new)
- `evidence/cascade/output-domain-precheck-matched-negatives.json` (new)
- `tasks/gap-output-domain-precheck-matched-negatives.md`
