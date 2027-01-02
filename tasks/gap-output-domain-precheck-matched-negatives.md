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

`gap-output-domain-separability-precheck`（done，8/8）返回 `no_go`，理由 `improvement-below-0.05` 与 `permutation-not-chance`。逐条核查后，该裁决**不支持**「输出域验证这条路不走」。

- **缺陷 1 —— +0.05 门槛在该负类上数学不可达。** 实测 `cos_in = 0.9824`，AUROC 上限 1.0，最大可能增益 **0.0176 < 0.05**。负类选成「输入域已近乎可分」的块，输出域再好也只能 no_go。裁决由负类设计决定，不是对输出域的证伪。
- **缺陷 2 —— 正负类跨语料。** 正类 = pilot 97 块 + 长目标池 296 块（owner 录音）；负类 = falcon 208 块（`shofo_yt` 英文 120 + `vw_sem_h3` 中文 88）。`main.byNegativeLanguage.en` 一行 `cos_in = 0.9950`：它同时混入**语言/信道/语料/录音条件**四个因子，**不能单独证明「测的是语言」**；能确定的只是该行绝对 AUROC 不能被解释为目标存在判别。前作 `limitations` 未披露。
- **缺陷 3 —— 置换负控失败被误归因。** 置换后 zh 仍 `0.8647/0.8791`（en `0.5302/0.5632`）。固定换他人注册、两域都还分得开 ⇒ 与**类别不可交换**一致；不是「判据在测别的东西」的唯一解释。
- **缺陷 4 —— 实际失效区间没被测。** `mixed 8` / `partial 26` 被排除，而重叠污染窗口正是判定真正失效处。

**唯一站得住的读数**：`diff = +0.0031`，CI `[-0.0029, +0.0094]`。措辞限于「在该数据与该评分下**未观察到稳定增量**」。CI 含 0 是**未观测到差异**，**不是等效性证明**；不得写成「无增量」「输出域没有信息」「输出域路线不走」。配对差**不自动**抵消混淆——输出变换本身可能改变信道/语言信息，「混淆在两域同等作用」是假设不是定理。

### 修正 ① 负类同语料，配对规则先冻结

- 负类只能取自 owner pilot / 长目标池**自身**：同一录音文件、同一采录链路、同一语言；块内 target 归属为 0 且至少含一个他人说话人。**跨语料 falcon 禁止进入主判据**。
- 配对规则与负类清单必须在计算任何 `cos_in`/`cos_out` **之前**确定并记 SHA。事后任何增删改（含"补几个更难的块"）必须记 `protocol-violation`，且**该次结果不得用于裁决**。
- **`AUROC(cos_in)` 预期 0.8–0.9 是「披露目标」，不是「选择条件」。** 实际高于 0.95 或低于 0.8 时如实报告；**严禁**为落进该区间更换/增删/重排负类块——那等于按结果造难度，会直接制造出本任务要检验的 Δ。报告须同时列出实际值与是否落在区间，并声明该区间未被用于挑样本。

### 修正 ② 取消固定 +0.05，把「判据不适用」与「数据不足」分开

`headroom = 1 − AUROC(cos_in)`。裁决四种，互斥：

- **`criterion_inapplicable`**：`headroom < 0.05`。含义**严格限定**为「固定增量判据在这组成绩上不可测」。**不得**判 `no_go`，**不得**表述为「目标存在判定不可评」「高 AUROC 说明不了目标存在能力」。
- **`data_insufficient`**：主对比对任一侧 n < 30，或同语料负类总数 < 30。
- **`go`**：`headroom ≥ 0.05` 且 `AUROC(cos_out) ≥ 0.80` 且 `AUROC(cos_out) − AUROC(cos_in)` 的**分组**配对 bootstrap 95% CI 下界 > 0。
- **`no_go`**：`headroom ≥ 0.05` 且上述不满足。

常数（0.80、0.05、0.05、n=30）不得事后调。

### 修正 ③ 层是协变量筛选器，不是自足的 AUROC 总体

先定**极性**，再谈层：

- **极性只由 `targetSupportRatio` 决定**：>0 为正类，=0 为负类。
- **层的谓词可以蕴含 target>0，因此一个层内部可以只有一类。** 不得要求"每层都有两类"，也不得声称 `target+other` 内部同时含正负两类——它在定义上只有正类。

层的定义（纯筛选谓词，按 20 ms 归属帧计算 `targetSupportRatio` / `otherSupportRatio`）：

| 层 | 谓词 | 该层固有的类别 |
|---|---|---|
| `only-target` | target>0 且 other=0 | 只有正类 |
| `only-other` | target=0 且 other>0 | 只有负类 |
| `target+other` | target>0 且 other>0 | **只有正类**（定义蕴含） |
| `turn-boundary` | 窗口内含说话人切换 | **两类都可能**（切换后是否有目标支持而定，须拆两个子集） |
| `near-silent` | 输出近静音（跨层标记，不参与分层） | 按 targetSupportRatio 定极性 |

**AUROC 由「对比对」定义，不由「层」定义。** 一个对比对 = （正侧层集合，负侧层集合），两侧各自必须 n ≥ 30，且必须在录音/语言上匹配。**预注册三个对比对**：

- **C1（主判据）**：正侧 = `target+other`；负侧 = `only-other`（同录音匹配）。——**部署场景**：目标与他人同时存在时，分数能否把它与「只有他人」分开。这一对的正负是**两个不同的层**，不是同一层内的两类。
- **C2（次判据）**：正侧 = `turn-boundary` 中切换后有目标支持的块；负侧 = `turn-boundary` 中全程无目标支持的块。——换人边界。
- **C3（参照，前作测的那一档）**：正侧 = `only-target`；负侧 = `only-other`。

**强制要求**：

- 每个对比对必须显式报告正侧 n 与负侧 n（分别）、两侧来源层、分组数与分组 CI。任一侧 < 30 ⇒ 该对比对不报 AUROC，只报计数，标 `insufficient-n`，并**具名是哪一侧、哪一层缺**——结构性缺少数不得表述为"采样偶然不足"。
- 裁决用 C1；C2 并列报告；C3 仅参照。若 C1 的负侧（同录音匹配的 `only-other`）为空或 < 30 ⇒ `data_insufficient`，并写明这是**结构性**缺失（该语料里没有足够的同录音他人独立段）。
- 若需要与同条件的 absent 块作参照，必须明确那是一个**配对对照集合**，不得表述为「`target+other` 内部含两类」。
- **主指标落回逐样本（20 ms）归属**；AUROC 只作描述，块级 AUROC 不得单独作为裁决依据。
- `near-silent` **不得静默剔除**：分方向披露并计入端到端代价——目标支持上的近静音输出是**潜在漏听**，非目标上的近静音输出是**潜在正确拒绝**。前作把 89 个 nearSilent 剔除后代价随之消失，必须补回。

### 分组与不确定性

- 划分按**录音（source 文件 SHA）与说话人分组**；calibration / heldout 在看分数之前固定。
- **不得把 339 个块当 339 个独立对象**：CI 用**分组**配对 bootstrap（按录音/说话人整组重采样），报告实际分组数与每个对比对的分组数。
- `n ≥ 30` 是**每一侧**的块数门槛，不等于独立样本量；某对比对分组数 < 10 ⇒ 该 CI 标「描述性，不用于裁决」。
- 按块独立 CI 可并列，但必须标「仅描述、不用于裁决」。

### 素材与预注册预算

- **正类**：复用已 hash 校验的 owner 正类块，`positiveTseCalls` 必须为 0。
- **负类**：同语料构造，先清点（来源文件、source SHA、他人段来源、可切完整 2 s 块数），清单评分前冻结并记 SHA。
- 负类 TSE 调用上限 **≤240 块**；本地 CPU 单线程、0 上传、0 训练、不付费。
- 跨语料 falcon 只作**外部压力测试**，单列一节，显式声明不进主判据、不参与任何裁决。
- **本任务不扩大任何数据授权**：同语料负类不足时如实报 `data_insufficient`，不申请新语料、不放宽标签、不凑数。

### 复用与不改动

- **不修改** `evidence/cascade/output-domain-separability.json`、`docs/experiments/output-domain-separability.md`、`tools/experiments/cascade/output-domain-separability.mjs` 的任何字节。前作报告与 done 状态原样保留；本任务产出**新**报告。
- 前作 `Δ.05` 规则**保持为其自身协议下的历史结论**，不在新协议下改写；新协议预注册自己的判据。
- **不实现条件门**：即使 `go`，门实现属后续独立任务。

<!-- dedup-ref -->
前作 `gap-output-domain-separability-precheck`（done）已承载同一机制的首次预检并返回 `no_go`；本任务是**对同一机制的修正版重做**（负类可交换性 + 余量前置 + 对比对结构 + 分组 CI），不是重复立案：不改写前作报告、不改变其 done 状态、不继承其勾选，且明确说明前作裁决不成立的理由。

### 非目标

- 不判定任何门（输出域门、拒绝门）的收益；只回答「输出域分数是否比输入域分数多带走可分性」。
- **不回答**「任一域是否已足够做 miss-first 判定」——那需要工作点上的目标保留率/误放代价，不是 AUROC。本任务不替代它，也不据本任务结果推断它。
- 不启动训练路线（personal VAD / TS-VAD）。
- 不改动任何已 done 任务的勾选或状态。

### 作者修订记录（立案后、未被领取前，两次）

1. 初版把「`cos_in` 落 0.8–0.9」写成负类**设计目标**，等于按结果挑难度。改为：清单先冻结记 SHA，区间降级为披露目标，事后变动记 `protocol-violation`。同时拆开 `not_evaluable`；「无增量」收窄为「未观察到稳定增量」；`near-silent` 不得静默剔除；CI 改为分组重采样。
2. **第二版仍有一个结构性错误**：把主判据层定为 `target+other`，而该层谓词（target>0 且 other>0）**蕴含 target>0**，层内只有正类，任何"层内 AUROC"都不可定义，n 门槛会结构性触发 `data_insufficient`。已改为**「对比对」结构**：AUROC 由（正侧层集合，负侧层集合）定义，C1 正侧 `target+other`、负侧 `only-other`（同录音匹配），两侧各自 n≥30；并明令不得声称单类层内部含两类。

## Acceptance Criteria

- [ ] `node --import tsx --test test/output-domain-precheck-matched-negatives.test.ts` 退出 0，**八个具名子测**实际执行、0 skip：(a) `headroom < 0.05` ⇒ `criterion_inapplicable`，**不是** `no_go`、**不是** `data_insufficient`；(b) `headroom ≥ 0.05` 且差值 CI 下界 > 0 ⇒ `go`；(c) `headroom ≥ 0.05` 且 CI 含 0 ⇒ `no_go`；(d) 对比对任一侧 n < 30 ⇒ 该对比对不报 AUROC 且 `data_insufficient`，并具名缺哪一侧；(e) **谓词蕴含 target>0 的层（如 `target+other`）不得被当作自足总体求 AUROC，也不得被要求提供层内负类**；对比对必须从两个不同层取两侧；(f) 跨语料负类被隔离，不进入主判据聚合；(g) 看完 `cos_in` 后负类集合发生任何变动 ⇒ 报告标 `protocol-violation`，该次结果不得用于裁决；(h) 某对比对分组数 < 10 ⇒ 其 CI 标「描述性、不用于裁决」。
- [ ] 负类清点命令退出 0，写出同语料负类清单（来源文件、source SHA、他人段来源、可切完整 2 s 块数）与**冻结 SHA**；报告实际 `AUROC(cos_in)` 及是否落在 0.8–0.9 预期区间，并显式声明该区间未被用于挑样本。若同语料候选 < 30 块，命令仍退出 0 并进入 `data_insufficient`。
- [ ] 复算命令退出 0，写出 `evidence/cascade/output-domain-precheck-matched-negatives.json`，断言 `positiveTseCalls = 0`、负类 TSE 调用 ≤240、上传与训练均为 0。
- [ ] 报告给出**每个层**的构成计数（`targetSupportRatio` / `otherSupportRatio` 分布、块数、固有类别），以及**每个预注册对比对** C1/C2/C3 的：正侧层与 n、负侧层与 n、`AUROC(cos_in)`、`AUROC(cos_out)`、差值、**分组**配对 bootstrap 95% CI 与分组数。任一侧 n < 30 时该对比对只报计数并具名缺失侧。
- [ ] 报告给出 `headroom` 计算过程与 `decision ∈ {go, no_go, criterion_inapplicable, data_insufficient}` 之一；裁决用 **C1**，C2 并列，C3 仅参照；主指标为逐样本 20 ms 归属。
- [ ] `near-silent` 分方向披露（目标支持近静音 / 非目标近静音），给出对应的端到端漏听秒数与误放秒数；不得以「已从 AUROC 剔除」代替披露。
- [ ] 划分按录音 SHA / 说话人分组，报告整体分组数与每个对比对的分组数；裁决用 CI 由**分组**重采样得出；若并列按块独立 CI，必须标注「仅描述、不用于裁决」。
- [ ] 外部压力测试节单列跨语料 falcon 结果并显式声明「不进主判据」；checker 对该节被混入主聚合非零拒绝。
- [ ] checker `check-output-domain-precheck-matched-negatives.mjs` 退出 0；对六类篡改非零拒绝：把 `headroom` 算大以越过门槛、把单类层（谓词蕴含 target>0）当作自足总体求 AUROC、把 `target+other` 表述为层内含两类、把跨语料负类计入主判据、把按块独立 CI 冒充分组 CI、在某一侧 n<30 时仍报出 AUROC。
- [ ] **不改动断言**：`git diff --exit-code develop -- evidence/cascade/output-domain-separability.json docs/experiments/output-domain-separability.md tools/experiments/cascade/output-domain-separability.mjs` 退出 0（三个前作文件字节不变）。
- [ ] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告合入 develop，给出 `go` / `no_go` / `criterion_inapplicable` / `data_insufficient` 四者之一的明确裁决，附 `headroom` 数值、分层构成表、三个对比对的 AUC/两侧 n/分组 CI。

- 若为 `criterion_inapplicable`，必须表述为「固定增量判据在饱和输入分数上不可测」，**不得**写成「输出域路线不走」或「目标存在判定不可评」。
- 若为 `data_insufficient`，必须具名是哪一侧、哪一层、缺多少，并区分**结构性缺失**（该层谓词决定无法提供该类）与**采样不足**；**不得**以扩大数据范围或放宽标签规避。
- 任何结论措辞限于「在该数据与该评分下未观察到稳定增量」；不得把 CI 含 0 写成等效性或无信息。
- 报告必须包含一节「本任务未回答的问题」，明确列出「任一域是否已足够做 miss-first 判定」不在本任务范围内。

只给 AUROC 不给裁决、跳过 `headroom` 前置检查、把单类层当自足总体、用跨语料负类充当主判据、`near-silent` 静默剔除、或某侧 n<30 仍报 AUROC，均不算落地。

本报告不改变 `gap-output-domain-separability-precheck` 的任何勾选与 done 状态；若裁决与该前作相反，两份报告并存，由 owner 裁定。

## Touches

- `tools/experiments/cascade/output-domain-precheck-matched-negatives.mjs` (new)
- `tools/experiments/cascade/check-output-domain-precheck-matched-negatives.mjs` (new)
- `test/output-domain-precheck-matched-negatives.test.ts` (new)
- `docs/experiments/output-domain-precheck-matched-negatives.md` (new)
- `evidence/cascade/output-domain-precheck-matched-negatives.json` (new)
- `tasks/gap-output-domain-precheck-matched-negatives.md`
