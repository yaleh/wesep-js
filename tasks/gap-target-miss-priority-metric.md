---
id: gap-target-miss-priority-metric
title: 目标漏听为主判据（整段合计 1 s 宽恕 + 增益归一化），泄漏为次预算；含长目标池 338 block 零推理复算
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

owner 给定产品优先序（2027-01-02）：

1. **主：尽可能不漏目标人的语音**——接受**每段合计最多 1 s** 的边界损失；
2. **次：尽量滤掉他人语音与噪声**——"偶尔错放一两秒可以接受"，故为**单次 ≤2 s 且总泄漏 ≤10 s / 10 分钟音频**的预算。

本任务据此**重立判据**，并用零推理回评现有三臂。

**与 `gap-turn-taking-wrong-person-primary-metric`（done, 7/7）的关系**：该任务在其自身契约下已完成并落地（`evidence/cascade/turn-taking-wrong-person.json`），交付了**错人秒数的三口径测量**——那部分**继续有效**，在本任务中作为**次判据的数据来源**被引用，不重算、不改写。该任务把"错人"设为主判据的**优先级排序**与 owner 2027-01-02 的明示优先序相反，本任务负责把顺序纠正过来，**不回溯修改已完成任务**。

### 主判据 `missedTargetSeconds`（增益归一化 + 整段合计 1 s 宽恕 + 段内计罚）

对每条 GT 目标连续段 `[a,b]`（placement 合并后）：

- `miss_run = |[a,b] 中未被交付的样本| / sr`，其中"交付"定义为 **`outputRms_i / g_arm ≥ 0.01`**；`g_arm` 为该臂在目标段的实测中位增益（复用 `metric-corrections` 的口径，B0≈0.18、B2≈1.0）。**必须归一化**，否则 B0 的 −20 dB 输出会被误判成"全丢"。
- `forgiven_run = min(miss_run, 1.0)`；`counted_run = miss_run − forgiven_run`。
- `missedTargetSeconds = Σ counted_run`；并列报 `forgivenTotalSeconds` 与"miss>1 s 的段数"。
- **明确：宽恕按整段合计 1 s，不是两端各 1 s**；段内部漏掉的照罚。

### 次判据 `leak`（单次 ≤2 s + 总预算 ≤10 s/10 分钟）

- `leakEvent`：`nonTarget − target`（独占非目标）上，经同一增益归一化后能量达阈的连续区间，按 0.2 s 间隙合并。
- **单次上限 2 s**：超过 2 s 的事件单独列出并计违约。
- **总预算**：`leakSeconds / listeningSeconds ≤ 1/60`（=10 s / 10 min），逐评测集归一。
- 报告须给：事件数、总泄漏秒、超 2 s 事件清单、预算达成与否。

### 验收裁决顺序

**主判据优先**：先看 `missedTargetSeconds`，再看 `leak`。次判据不得用来掩盖主判据的恶化，反之亦然。

## Plan

1. 红先行 `test/turn-taking-metric.test.ts`（在原 5 个具名子测上扩展到 8 个）：(a) 常数增益不变（整条输出乘任意正标量，两指标均不变）；(b) 段内漏听按比例计罚；(c) **整段 1 s 宽恕**：漏 0.9 s 计 0、漏 1.5 s 计 0.5 s（边界用例）；(d) 两端各漏 0.6 s（合计 1.2 s）应计 0.2 s，验证不是"两端各宽恕 1 s"；(e) 泄漏单次 >2 s 必须被单列；(f) 泄漏总预算按听时长归一；(g) 目标段能量不得计入泄漏（负控）；(h) 绝对能量口径读数仍可复现旧值（向后兼容）。
2. 新增只读模块 + runner：对 **pilot 13 条 heldout**（canonical WAV + placement 标签）算 B0/B1/B2 的两项指标。
3. **长目标池离线复算**：用 `.quay/long-target-outputs/` 的 **338 个 block WAV** 与 `.quay/long-target-pool/` 的 **16 条输入**重建每条文件的完整输出，按**同一口径**算 B0/B2 的主/次判据。
   - 重建必须**自检**：与 `evidence/cascade/long-target-probe.json` 里逐记录的 `outputSha256` 比对；不一致即 fail（说明拼接/补零处理错），不得用近似重建出数。
   - 零推理：`newInferenceCalls` 必须为 0。
4. 按场景分组（P1/P2 轮替、P3 重叠、P4 双非目标源）与按池分桶（`≥20 s` / `8–12 s` / `<8 s`）分别给读数。
5. 产出 `evidence/cascade/turn-taking-wrong-person.json`（沿用该文件名，schema 升版为 `target-priority-metrics@2`）+ docs；零推理断言。
6. ⚠️ 不得修改钉住文件（`codeBindings()` 18 文件 + reader map 20 文件），不得改写既有报告字节。

## Acceptance Criteria

- [ ] `node --import tsx --test test/turn-taking-metric.test.ts` 退出 0，**8 个具名子测**实际执行、0 skip（含整段 1 s 宽恕的边界用例）。
- [ ] 回评命令退出 0，写出 `evidence/cascade/turn-taking-wrong-person.json`，断言 `newInferenceCalls = 0`。
- [ ] 报告复现既有事件总数与原始秒数：B0 = 15 条 / 4.36 s、B1/B2 各自既有读数（容差 ±0.02 s），逐条列出记录、场景、起止、三口径读数（作为次判据的对照列）。
- [ ] 报告**准确披露实际分布**并标注与早期 Proposal 的差异：B0 错人为 P1/P2 **14 条** + P4 **1 条** + P3 **0 条（原始口径）**；另给 P3 的**增益归一化**读数（缓存实测 0.34 s），不得把原始口径的 0 外推；`constructed-B-then-C` 为 **6 条**。
- [ ] 三种口径的排序差异显式写出（含归一化后排序/量级变化的幅度）。
- [ ] 主判据阈值预注册并披露 ±6 dB 敏感性全表；checker 对篡改 fixture 非零拒绝。
- [ ] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。
- [ ] **主判据（新）**：报告对 pilot 三臂给出 `missedTargetSeconds`、`forgivenTotalSeconds`、`runsWithMiss>1s`，并逐记录列出；判定按"主判据优先"给出三臂排序。
- [ ] **次判据（新）**：报告给出每臂的 leak 事件数、总泄漏秒、超 2 s 事件清单、以及是否满足 `≤10 s/10 min`；逐记录列出。
- [ ] **长目标池复算**：338 个 block WAV 重建逐记录与 `outputSha256` **全部一致**（任一不一致即 fail）；给出 B0/B2 的 `missedTargetSeconds` 与 leak 读数，按三档分桶与总体并列。
- [ ] checker 对以下三类篡改非零拒绝：把某臂 `missedTargetSeconds` 改小、把超 2 s 的泄漏事件从清单删掉、把池重建的 hash 自检跳过。

## DoD

报告合入 develop，并**按产品优先序给出可执行结论**：在主判据（漏听）上哪一臂占优、差距多少秒；在次判据（泄漏）上是否各自落在预算内、超出多少；并明确写出"下一版路由/判决改动必须以不恶化主判据为前提"。只给次判据读数或只给排序不给秒数不算落地。

## Touches

- `tools/experiments/cascade/turn-taking-wrong-person.mjs` (new)
- `tools/experiments/cascade/check-turn-taking-wrong-person.mjs` (new)
- `test/turn-taking-metric.test.ts` (new)
- `docs/experiments/turn-taking-wrong-person.md` (new)
- `evidence/cascade/turn-taking-wrong-person.json` (new)
- `tasks/gap-target-miss-priority-metric.md`

## Author note — 判据按 owner 优先序重立（2027-01-02）

前身 `gap-turn-taking-wrong-person-primary-metric`（done）把"错人"设为主判据，与 owner 明示的优先序（**先不漏目标，再尽量滤他人**）相反，属作者错误。**本任务是纠正后的独立任务，不是对它的事后改写**（该任务已落地，不回溯修改）。本次判据：

- 主判据 → `missedTargetSeconds`（增益归一化、**整段合计最多 1 s** 宽恕、段内计罚）
- 次判据 → `leak`（**单次 ≤2 s** 且 **总 ≤10 s/10 分钟**）
- 新增长目标池离线复算（338 个 block WAV，零推理，hash 自检）
- 原"三口径错人"测量**保留为次判据的对照列**，不删除
- 本任务起始状态为 **0 条 AC 已勾**（不继承前身任务的勾选）
- 前身任务的报告与 7/7 勾选保持原样，仅作次判据数据源引用
