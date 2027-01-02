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

**缺陷 2 —— 正负类跨语料，绝对 AUROC 不可解释。** 正类 = owner pilot 97 块 + 长目标池 296 块（owner 自己录音）；负类 = falcon 208 块（`shofo_yt` 英文 120 + `vw_sem_h3` 中文 88）。最直接的证据是 `main.byNegativeLanguage.en`：中文正类 vs **英文**负类，`cos_in = 0.9950` —— 那是语言判别，不是「目标人在不在」。前作的 `limitations` 未列出这一条。

**缺陷 3 —— 置换负控的失败被误归因。** 置换后 zh 仍有 `0.8647 / 0.8791`（en 为 `0.5302 / 0.5632`，接近 chance）。固定换一个他人注册、两个域都还分得开 ⇒ **正负类不可交换**（不同语料、不同语言、不同录音条件），而不是「判据在测别的东西」。前作诚实地拒绝把它写成成功的 chance-level 负控（文档原话），但归因写错了。

**缺陷 4 —— 实际失效区间没被测。** `mixed 8` / `partial 26` 被排除，而重叠污染窗口正是判定真正失效的地方；测的全是纯块。

**唯一站得住的读数**：`diff = +0.0031`，CI `[-0.0029, +0.0094]`。差值是在同一组正负类上算的，语料混淆在两域同等作用、相互抵消，所以「在**这些类上**输出域无增量」成立——但只在「这些类上」成立，而这些类是构造出来就近乎可分的，故该读数没有信息量。

### 本任务的三处修正

**① 负类改为同语料、同录音条件、同语言。**

- 负类只能取自 owner pilot / 长目标池**自身**：同一录音文件内、非目标说话人占用的 2 s 块；块内 target 归属为 0 且至少含一个他人说话人。
- **禁止跨语料负类进入主判据**（falcon 不入）。
- 设计目标：使 `AUROC(cos_in)` 落在 **0.8–0.9**。若同语料下 `cos_in` 仍 >0.95，说明该语料无法提供可判别的负类，按「判据余量不足」处理（见 ②），**不得**回退到跨语料负类凑一个可出裁决的负集合。

**② 取消固定 +0.05 绝对门槛，改为余量前置检查。**

- `headroom = 1 − AUROC(cos_in)`。
- `headroom < 0.05` ⇒ 裁决为 **`not_evaluable`**，报告写明「判据余量不足，拒绝出裁决」。**不得判 `no_go`**——这是本任务相对前作最关键的机制修正，防止同一个失败模式重演。
- `headroom ≥ 0.05` 时，go 改用预注册**相对**判据：`AUROC(cos_out) > AUROC(cos_in)` 且二者**配对 bootstrap 95% CI 下界 > 0**。
- 绝对门槛保留为 `AUROC(cos_out) ≥ 0.80`，与余量检查**并列**；不得跳过余量检查单独使用。

**③ 把重叠污染窗口纳入，并作为主判据级。**

- 纯度分级 `pure` / `partial` / `mixed` 各自单列 AUROC，不得合并。
- **主判据级是 `mixed` + `partial`**（部署场景），`pure` 单列为参照。前作以 `pure` 为主是选错了级。
- 任一级 n < 30 ⇒ 该级标 `insufficient-n`、不出该级裁决，且**不得用 `pure` 代替**该级。

### 素材与预注册预算

- **正类**：复用已 hash 校验的 owner 正类块，`positiveTseCalls` 必须为 0。
- **负类**：同语料构造，需要一次清点（来源文件、source SHA、他人段来源、可切完整 2 s 块数）。**预注册**：若同语料负类 < 30 块，裁决为 `not_evaluable` 并写明缺口，不得回退跨语料凑数。
- 负类 TSE 调用上限 **≤240 块**；本地 CPU 单线程、0 上传、0 训练、不付费。
- 跨语料 falcon 只作**外部压力测试**，单列一节，显式声明不进主判据、不参与 `go`/`no_go`。

### 判据契约（预注册，看结果前冻结）

`decision ∈ { go, no_go, not_evaluable }`：

- `not_evaluable` 当：`headroom < 0.05`；或主判据级（`mixed`+`partial`）任一级 n < 30；或同语料负类总数 < 30。
- `go` 当：`headroom ≥ 0.05` 且 `AUROC(cos_out) ≥ 0.80` 且 `AUROC(cos_out) − AUROC(cos_in)` 的配对 bootstrap 95% CI 下界 > 0。
- `no_go` 当：`headroom ≥ 0.05` 且上述条件不满足。
- 常数（0.80、0.05、0.05、n=30）不得事后再调。

### 复用与不改动

- **不修改** `evidence/cascade/output-domain-separability.json`、`docs/experiments/output-domain-separability.md`、`tools/experiments/cascade/output-domain-separability.mjs` 的任何字节。前作报告与其 done 状态原样保留；本任务产出**新**报告。
- **不实现条件门**：即使裁决为 `go`，门的实现属后续独立任务。

<!-- dedup-ref -->
前作 `gap-output-domain-separability-precheck`（done）已承载同一机制的首次预检并返回 `no_go`；本任务是**对同一机制的修正版重做**（负类可交换性 + 余量前置 + 污染窗口入表），不是重复立案：不改写前作报告、不改变其 done 状态、不继承其勾选，且明确说明前作裁决不成立的理由。

### 非目标

- 不判定任何门（输出域门、拒绝门）的收益；本任务只回答「输出域分数是否比输入域分数多带走可分性」。
- 不启动训练路线（personal VAD / TS-VAD）。
- 不改动任何已 done 任务的勾选或状态。

## Acceptance Criteria

- [ ] `node --import tsx --test test/output-domain-precheck-matched-negatives.test.ts` 退出 0，**六个具名子测**实际执行、0 skip：(a) `headroom < 0.05` ⇒ `not_evaluable`，且**不是** `no_go`；(b) `headroom ≥ 0.05` 且差值 CI 下界 > 0 ⇒ `go`；(c) `headroom ≥ 0.05` 且 CI 含 0 ⇒ `no_go`；(d) 主判据级任一级 n < 30 ⇒ `not_evaluable`；(e) `mixed` / `partial` 分数单列，不得并入 `pure` 聚合；(f) 跨语料负类被隔离，不进入主判据聚合。
- [ ] 负类清点命令退出 0，写出同语料负类清单（来源文件、source SHA、他人段来源、可切完整 2 s 块数、`AUROC(cos_in)` 预估区间）；若同语料候选 < 30 块，命令仍退出 0，报告标 `insufficient-same-corpus-negatives` 并进入 `not_evaluable` 分支。
- [ ] 复算命令退出 0，写出 `evidence/cascade/output-domain-precheck-matched-negatives.json`，断言 `positiveTseCalls = 0`、负类 TSE 调用 ≤240、上传与训练均为 0。
- [ ] 报告给出三级纯度（`pure` / `partial` / `mixed`）各自的 `AUROC(cos_in)`、`AUROC(cos_out)`、差值、配对 bootstrap 95% CI 与 n，以及 `headroom` 计算过程与最终 `decision` 三者之一；**主判据级为 `mixed` + `partial`**。
- [ ] 外部压力测试节单列跨语料 falcon 结果并显式声明「不进主判据」；checker 对该节被混入主聚合非零拒绝。
- [ ] checker `check-output-domain-precheck-matched-negatives.mjs` 退出 0；对三类篡改非零拒绝：把 `headroom` 算大以越过门槛、把 `mixed`/`partial` 并入 `pure`、把跨语料负类计入主判据。
- [ ] **不改动断言**：`git diff --exit-code develop -- evidence/cascade/output-domain-separability.json docs/experiments/output-domain-separability.md tools/experiments/cascade/output-domain-separability.mjs` 退出 0（三个前作文件字节不变）。
- [ ] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告合入 develop，给出 `go` / `no_go` / `not_evaluable` 三者之一的明确裁决，并附 `headroom` 数值与三级纯度表。若为 `not_evaluable`，必须写明是哪一条余量或样本条件不满足、需要补什么样的语料；**不得**把 `not_evaluable` 写成「输出域路线不走」。

只给 AUROC 不给裁决、跳过 `headroom` 前置检查、或用跨语料负类充当主判据，均不算落地。

本报告不改变 `gap-output-domain-separability-precheck` 的任何勾选与 done 状态；若裁决与该前作相反，两份报告并存，由 owner 裁定以哪份为准。

## Touches

- `tools/experiments/cascade/output-domain-precheck-matched-negatives.mjs` (new)
- `tools/experiments/cascade/check-output-domain-precheck-matched-negatives.mjs` (new)
- `test/output-domain-precheck-matched-negatives.test.ts` (new)
- `docs/experiments/output-domain-precheck-matched-negatives.md` (new)
- `evidence/cascade/output-domain-precheck-matched-negatives.json` (new)
- `tasks/gap-output-domain-precheck-matched-negatives.md`
