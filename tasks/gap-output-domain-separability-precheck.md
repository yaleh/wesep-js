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

- [ ] `node --import tsx --test test/output-domain-separability.test.ts` 退出 0，六个具名子测实际执行、0 skip。
- [ ] 素材清单命令退出 0：负类按内容 SHA 去重后列出 zh/en 两组的唯一音频数、总时长、可选块数，且不超预注册上限（≤120 块/语言）。
- [ ] 预检实跑退出 0，写出 `evidence/cascade/output-domain-separability.json`；报告 `AUROC(cos_out)`、`AUROC(cos_in)`、二者差值、bootstrap 95% CI、分语言分表、`r` 分布，以及被排除的混合/近静音块计数。
- [ ] **注册置换负控**结果写入报告：置换后两个 AUROC 均落在 0.5±0.1 内（否则直接 `no_go` 并写明判据在测别的东西）。
- [ ] 报告按预注册规则给出明确 `go` / `no_go`；**不得事后调整 0.80 / 0.05 两个常数**。
- [ ] **条件分支（必须二选一并在报告中标明）**：若 `go`，实现条件门并给出 pilot+池上的 `missedTargetSeconds` 增量（≤+0.5 s）与 leak 是否满足单次 ≤2 s / 总 ≤10 s per 10 min；若 `no_go`，写明"未进入门实现"并列出该结论所依据的 AUROC 数值。
- [ ] checker `check-output-domain-separability.mjs` 退出 0；对三类篡改非零拒绝：把 AUROC 抬高、把置换负控结果替换成主控结果、把混合块计入正类。
- [ ] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告合入 develop，并给出**可直接决定下一步的裁决**：`go` 或 `no_go`（附 AUROC 与 CI），以及在 `go` 时门的效果读数。若 `no_go`，必须写明"输出域验证这条路不走"，并指出剩余唯一路径是训练型目标存在判定（personal VAD / TS-VAD），需另行批准外部中文语料。只给 AUROC 不给裁决、或没有置换负控不算落地。

## Touches

- `tools/experiments/cascade/output-domain-separability.mjs` (new)
- `tools/experiments/cascade/check-output-domain-separability.mjs` (new)
- `test/output-domain-separability.test.ts` (new)
- `docs/experiments/output-domain-separability.md` (new)
- `evidence/cascade/output-domain-separability.json` (new)
- `tasks/gap-output-domain-separability-precheck.md`
