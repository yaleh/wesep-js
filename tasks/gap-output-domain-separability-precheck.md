---
id: gap-output-domain-separability-precheck
title: 输出域可分性预检 + 条件门：AUROC(cos_out)≥0.80 且比输入域高 0.05 才往下做，否则自动 no_go
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`gap-b0-target-presence-rejection-gate`（superseded）已实证：B0 的泄漏**不是路由错误，而是 WeSep 自身的发射**——它在非目标语音上照样输出（`source-window-source-5`：−20.1 dB、相关 −0.63）。路由层的门压不住，因为泄漏发生在"送进去之后"。剩下的零训练路线只有一条：**在分离输出上再判一次"这是不是目标"**。

本任务只做**第一步**：**测这个判据到底有没有可分性**，并据此决定要不要往下做。

### 判据定义（预注册）

对每个 2 s 块，令 `e_y = CAM++(WeSep输出)`、`e_x = CAM++(输入)`、`e_r = 注册嵌入`：

- `cos_out = cos(e_y, e_r)` —— **主判据的原始分数**
- `cos_in  = cos(e_x, e_r)` —— 对照（输入域分数，即现行做法的等价物）
- `r = rms(y) / rms(x)` —— 能量比（用于排除 WeSep 吐近静音）

**可分性用 AUROC**：正类 = 纯目标块；负类 = 纯他人块。主指标 `AUROC(cos_out)`，对照 `AUROC(cos_in)`。

### 预注册的 go/no-go 规则（看结果前冻结）

- **go** ⇔ `AUROC(cos_out) ≥ 0.80` **且** `AUROC(cos_out) − AUROC(cos_in) ≥ 0.05`
- 否则 **no_go**，**不实现门、不继续往下做**，报告写出原因并结束

理由：0.80 是"输出域确实带来了输入域没有的信息"的最低门槛；若输出域并不比输入域强（差 <0.05），那这个门只是把现有判决换个位置，没有意义。

### 素材（必须补，现有语料不够）

现有 pilot 的纯非目标块是 **0 个**（标签按 20 ms 能量归属，非目标被停顿切碎）。因此：

- **负类（纯他人）**：`/home/yale/work/falcon-private/shofo_yt/sent_materialized_crs/audio/`（英文，约 4100 段、平均 4.1 s、合计约 4.7 h，无 speaker 标注）与 `/home/yale/work/falcon-private/vw_sem_h3/asr_wav/`（**11 个中文说话人**，每人约 16 s 唯一音频；308 文件含 7 种变体，**必须按内容 SHA 去重**）
- **正类（纯目标）**：既有 pilot 的 B0 canonical 输出中纯目标块（实测 7 块）+ 长目标池的 306 个 model-block 输出中纯目标块
- 两类的 TSE 输出**必须来自同一条管线（B0）**，否则不可比

**负类需要一次小规模推理**：把他人音频按 2 s 块送进 B0（VAD 全送 → WeSep）。规模预注册：**≤120 块/语言**，总计 ≤240 次 TSE 调用，本地 CPU 单线程，不上传、不付费、不训练。

## Plan

1. 红先行 `test/output-domain-separability.test.ts`，六个具名子测：(a) AUROC 在构造分数上正确（完美分离=1.0、完全颠倒=0.0、随机≈0.5）；(b) 打分函数对常数增益不变（输出整体缩放不改 AUROC）；(c) 纯目标/纯他人块按标签判定，边界块（含混合）必须排除并计数；(d) 注册置换负控：把 `e_r` 换成他人嵌入后 AUROC 必须**不达**主判据水平；(e) 变体去重：同一 clip 的 7 种渲染不得计入独立样本；(f) 缺失嵌入/近静音输出（`r < r_min`）必须单列，不得静默丢弃。
2. 素材清单命令：确定性选材（内容 SHA 去重 + 字典序），输出每条的时长、SHA、语言、speaker（若有），并报告可选块数与预算上限。
3. 预检实跑：按上述定义算 `AUROC(cos_out)`、`AUROC(cos_in)`、bootstrap 95% CI（按块重采样）、分语言（zh/en）分表；给 `r` 的分布。
4. **注册置换负控**：把注册换成随机他人嵌入重算一次，两个 AUROC 都必须接近 0.5；若置换后仍然高，说明判据在测"是不是语音"而不是"是不是目标"，直接判 `no_go`。
5. 按预注册规则给出 `go` / `no_go` 裁决；**若 go**，才在同一任务内实现条件门：预注册 `τ_hi` / `Δ_min` / `r_min`（取自预检的正负类分布，不看门的效果），在 pilot 13 条 + 长目标池 16 条上验证——**主：`missedTargetSeconds` 不增（≤+0.5 s）；次：leak 满足单次 ≤2 s 且总 ≤10 s/10 min**。**若 no_go**，写明原因并把门的部分标为"未进入"。
6. 产出 `evidence/cascade/output-domain-separability.json` + docs；旧报告与钉住文件字节不变。

## Acceptance Criteria

- [x] `node --import tsx --test test/output-domain-separability.test.ts` 退出 0，六个具名子测实际执行、0 skip。
- [x] 素材清单命令退出 0：负类按内容 SHA 去重后列出 zh/en 两组的唯一音频数、总时长、可选块数，且不超预注册上限（≤120 块/语言）。
- [x] 预检实跑退出 0，写出 `evidence/cascade/output-domain-separability.json`；报告 `AUROC(cos_out)`、`AUROC(cos_in)`、二者差值、bootstrap 95% CI、分语言分表、`r` 分布，以及被排除的混合/近静音块计数。
- [x] **注册置换负控**结果写入报告：置换后两个 AUROC 均落在 0.5±0.1 内（否则直接 `no_go` 并写明判据在测别的东西）。
- [x] 报告按预注册规则给出明确 `go` / `no_go`；**不得事后调整 0.80 / 0.05 两个常数**。
- [x] **条件分支（必须二选一并在报告中标明）**：若 `go`，实现条件门并给出 pilot+池上的 `missedTargetSeconds` 增量（≤+0.5 s）与 leak 是否满足单次 ≤2 s / 总 ≤10 s per 10 min；若 `no_go`，写明"未进入门实现"并列出该结论所依据的 AUROC 数值。
- [x] checker `check-output-domain-separability.mjs` 退出 0；对三类篡改非零拒绝：把 AUROC 抬高、把置换负控结果替换成主控结果、把混合块计入正类。
- [x] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告合入 develop，并给出**可直接决定下一步的裁决**：`go` 或 `no_go`（附 AUROC 与 CI），以及在 `go` 时门的效果读数。若 `no_go`，必须写明"输出域验证这条路不走"，并指出剩余唯一路径是训练型目标存在判定（personal VAD / TS-VAD），需另行批准外部中文语料。只给 AUROC 不给裁决、或没有置换负控不算落地。

## Touches

- `tools/experiments/cascade/output-domain-separability.mjs` (new)
- `tools/experiments/cascade/check-output-domain-separability.mjs` (new)
- `test/output-domain-separability.test.ts` (new)
- `docs/experiments/output-domain-separability.md` (new)
- `evidence/cascade/output-domain-separability.json` (new)
- `tasks/gap-output-domain-separability-precheck.md`

## Verification

本节依据本次提供的已实跑验证证据记录 AC 勾选，不改写 AC 判据；本次任务簿记仅经 Provider ABI 读取、检查和更新正文，未自行重跑推理、测试、checker 或全量套件，也未改变任务状态。

### 证据来源与产物

- 实现分支：`task/gap-output-domain-separability-precheck`。提交：`3463650`（推理前冻结协议）、`f76c4dc`（实测）、`e6f0f22`（验证）、`0f29ae6`（review corrections）。
- 已提交公开产物：`evidence/cascade/output-domain-separability.json` 与 `docs/experiments/output-domain-separability.md`；原有报告及钉住代码未改变，所有新增文件均在原始 Touches 内。
- 最终报告 SHA-256：`c40162b09a5ad5d65fd1ee416f0d79fedd367be0c9fc93cb3dd832cb64bf1fb1`。
- 派生 receipt SHA-256：`551fb540a2b5ed1147c7d2cafe250afe391360e0893e69178b3120cdf1c10a03`。

### AC1–AC3：测试、选材与实跑

- AC1：精确命令 `node --import tsx --test test/output-domain-separability.test.ts` 退出 0，10/10 pass、0 skip；六个具名机制子测及 checker/privacy/review 检查实际执行。
- AC2：素材 `--select` 两次实际执行均退出 0，输出逐字节相同。zh：308 个渲染按内容 SHA 归并为 44 个 canonical 唯一 clip、11 位说话人、179.52 s、88 个完整块，选择 88 块；en：4115 个 sentence leaves、17657.69075 s、6734 个候选块，选择 120 块。实际选择量分别为 88/120，均不超过每语言 120 块。
- AC3：完整预检实际运行退出 0，写出上述 JSON 与文档；分语言分表及 `r` 分布见已提交报告。新增负类 TSE 调用 208 = 88 zh + 120 en；CPU threads=1、uploads=0、training=0、positiveTseCalls=0。
- 排除项：mixed=8、partial=26、silence=2、nearSilent=89、unknown=0、missingEmbedding=0；最终 positive=339、negative=137。
- canonical 来源认证与语言表修正均由保留的既有 raw outputs 派生，未产生额外模型调用。

### AC3–AC6：数值与条件裁决

| pooled 指标 | 实测值 | bootstrap 95% CI |
| --- | --- | --- |
| `AUROC(cos_out)` | 0.9855521822449024 | [0.9763365846306225, 0.9927437934672609] |
| `AUROC(cos_in)` | 0.9824300755765132 | [0.9702000301444782, 0.992011713282949] |
| `AUROC(cos_out) − AUROC(cos_in)` | 0.0031221066683891907 | [-0.002949852507374673, 0.009387851775294442] |

- AC4：置换后 input AUROC=0.6713605925543139、output AUROC=0.6960790646599057，二者均在 [0.4, 0.6] 之外。负控未达到 chance-level，不能声称负控通过。报告已明确记录 confounding：判据在测别的东西，不能把高 AUROC 解读为目标身份可分性，按 AC4 原文的“否则直接 no_go 并写明判据在测别的东西”替代分支勾选此项。
- AC5：预注册常数 0.80 / 0.05 保持不变。尽管输出 AUROC 超过 0.80，增量 0.0031221066683891907 低于 0.05，且置换负控失败，裁决为 `no_go`，未事后调整阈值。
- AC6：选择 `no_go` 分支，报告明确“未进入门实现”及“输出域验证这条路不走”，依据为上表主控数值与置换负控结果；未实现条件门，未声称已做 go 分支的 pilot+池门效果验证。剩余路径为训练型目标存在判定（personal VAD / TS-VAD），外部中文数据需另行批准，本任务未开展训练。

### AC7–AC8：checker、变异与隐私

- AC7：checker 从实际 raw 重推导退出 0；`--rebuild` 退出 0。`--mutate` 创建三份真实报告变异，分别为抬高 AUROC、以主控替换置换负控、将混合块计入正类；三份变异各自验证均退出 1，不以变异自测汇总退出码冒充逐份拒绝证据。
- 另外五种实际输入 CLI 变异均在推理前退出 1：修改 labels 并重算 self hash、移除 block、重复 block、移除 receipt、替换为另一个有效 enrollment。
- AC8：`npm run typecheck` 退出 0，`scope-and-privacy` 子测通过；交付物的仓内隐私检查通过，未把本地音频、嵌入、逐帧分数或私有绝对路径加入新产物。

### 独立审查与尚未完成的外层验证

- 已取得独立 review 并修复五处缺陷。补充协调方传回的最新结果：focused independent re-review 已完成，对五项修复全部 co-sign，并独立执行两个 review-regressions 测试，2/2 pass；文档已更新，evidence JSON 与 receipt SHA 均未改变。该轮复审未复跑私有 mutations、raw checker、typecheck 或 full suite，不将其扩写为这些项目的独立复验。
- driver `--verify-run` 与 `--verify-rerun` 命令均退出 0，但语义结果分别为 NOT-EVALUATED（`no-scoped-command-declared` / `verify-state-missing`），不是绿门。
- required registry `--check` 退出 1，原因为 Quay canary 缺失，pristine develop 同样复现；`--scan` 为 refs=0、universe=0；`--check-delta` 退出 3、NOT-EVALUATED，不记为通过。
- 提交后 anti-drift 退出 0。未执行全量套件、fan-in 或 done；报告合入 develop 的 DoD 尚由 driver 承担，不能声称已经合入。集成、全量套件及最终状态继续由 driver 决定，任务保持 `ready`。

该轴仍暗,理由:本任务为本地音频可分性实测，未运行可解释的架构 L_D/L_G 仪器，不将测试计数冒充架构读数。
