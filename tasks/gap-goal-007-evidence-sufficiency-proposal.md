---
id: gap-goal-007-evidence-sufficiency-proposal
title: GOAL-007 充分性提案：新增真实执行证据总验收 AC（仅供人工裁定）
status: needs-human
labels:
  - gap
  - proposal
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
  manualExecution: true
---
## Proposal
GOAL-007 充分性 insufficient：在域 AC 集合为空

本任务仅提交选项 (a)：一个候选新 AC，编号由人工分配；不同时提出退出条件或范围修订，不创建 AC 记录，不激活任何现有 AC，不执行实验或实现判据。该提案被批准以前不得作为工作派发。

### 未被在域 AC 覆盖的退出条件（原文）
> AC-016、AC-017、AC-018均取得真实执行证据并通过各自checker：有实际推理/音频、实际检测器级联、固定素材/参考/参数身份、分场景指标与严重失败案例、资源读数、试听索引和可重建报告。完整评估可以得出no_go，goal表示研究覆盖与决策证据完成，不表示模型质量或生产已达标。not_evaluable、空输出、缺候选/臂或仅基础设施完成不能达成。若有真实资产/许可阻碍只限制对应臂且保持相关AC未满足，不把计划或转述作为实测。

### 现状与缺口归因
2026-12-31 经 goal_get 读取 GOAL-007 与 AC-016/017/018：三个 AC 均为 draft，各自 criterion 的 checker 文件缺失而被能力闸拒绝激活，因此在域 AC 集合为空；不是没有实验任务，也不能把该快照解释为永久无人承载。现有 draft AC 对各组件已有详细契约，但当前在域集合不能覆盖上述任何退出条件，也没有一条在域的总验收将三个组件的完整实测和共同证据身份连接起来。

<!-- dedup-ref -->
已有执行 owner 为 gap-tse-candidate-inference-comparison（AC-016）、gap-target-activity-gate-calibration（AC-017）、gap-real-diarization-tse-cascade（AC-018）。cascade 已消费前两份报告，这与总验收存在重叠，必须由人评估是否值得额外 AC；本提案不复制三个任务的推理、校准或级联实现工作，不改变其归属和依赖。当前 checker 缺失造成的 insufficient 可能随既有任务交付而自行消解，故新增 AC 不是既定决策。

### 唯一候选新 AC：三组件真实执行证据总验收与同素材决策闭环
拟议 criterion（单条裸命令，仅为提案，不在本任务创建或执行其载体）：
```sh
node tools/experiments/check-goal-007-evidence.mjs --candidate-report evidence/candidates/tse-comparison.json --activity-report evidence/continuous/activity-gate-evaluation.json --cascade-report evidence/cascade/real-cascade-evaluation.json
```

拟议 expect：只读总验收器必须逐一调用并要求 AC-016/017/018 的原始 checker 成功，且核验其所读报告及实际产物身份；不能以任务 done、AC 状态或报告自称 complete 代替证据。它必须对齐三份报告中的同一 frozen pilot、样本/祖先 split、主参考及敏感性参考分列、模型/checkpoint、calibration 参数锁和候选选择锁；参数有意不同应具名绑定各自配置，不能要求不同模型使用相同参数值。引用统一决策表应可追溯到原始报告和私有音频哈希/试听索引，覆盖全部必需候选及各自规定的臂、实际检测器与路由、分场景指标和严重错人/失败案例、资源实测及不重新推理的 rebuild 证据。实际 WAV/收据由组件 checker 验证，不复制或公开私有音频、embedding、转录。

只有三个组件全部完成规定实测、各自 checker 与跨报告身份核对均通过时 criterion 才 exit 0；完整评估结论为 no_go 也可 exit 0，不要求模型胜出或生产达标。任一报告/输出为空、缺候选或必需臂、not_evaluable、blocked、仅设施/拒绝报告、伪 Oracle 替代实际检测器、身份错配、篡改或 rebuild 不成立必须非零并给出具名原因。资产/许可问题只限制对应臂，不能令总验收通过，也不妨碍独立臂继续执行。

它覆盖缺口的理由：expect 显式连接退出条件中的“三者均有真实执行证据并通过各自 checker”以及固定身份、指标/失败、资源、试听和重建各项，形成一个可失败的合取证据读数；保留所有拒绝条件与 no_go 语义，不降低退出标准。它不替代三个既有 AC，也不宣称现有 draft expect 缺失所有这些要求。

### 人工批准后的实施边界（本任务不执行）
拟议专用载体 tools/experiments/check-goal-007-evidence.mjs 与测试 tools/experiments/check-goal-007-evidence.test.mjs 当前均未创建，不声称 criterion 已可评估或通过。若批准，另行授权实施：先落真正只读且在缺证据时具名非零的 red-first 载体，覆盖完整 no_go 正控及缺臂、not_evaluable、身份错配、报告/音频篡改、伪 Oracle 和缺 rebuild 负控；再经能力与 fidelity 闸裁定候选 AC 的登记/激活。在载体交付前在域集仍可能为空，此提案本身不修复运行态。禁止恒绿占位、复用无关既有 suite、--force 或内联包装绕过能力闸。

合并候选检查：none found。task-granularity-advice 对本任务唯一 self-touch 返回 evaluated=true、peers=[]、mentions=[]、substantiveInputs=[]。这是独立的目标契约人工裁定提案，不是第四个实验任务。

## AC
- [ ] `node /home/yale/.claude/plugins/cache/quay/quay/0.39.0/scripts/dist/task-schema-check.js tasks/gap-goal-007-evidence-sufficiency-proposal.md` exit 0；任务为 proposal 形状，保留逐字退出条件、唯一候选 AC 的裸命令及非空 expect。
- [ ] 用已安装 ready-pool-check 的 detectShape 与 artifactsComplete 对本任务正文作只读检查：shape=proposal，所需 Proposal、AC、DoD 三节均完整且 missing=[]；不要求当前状态的 CLI task check 提供 missing 字段，未勾选项与待裁定状态不得解释为实验通过或 goal 达成。
- [ ] 经 task_get 读回本任务 status=needs-human、extra.manualExecution=true，且无 goal_ac 绑定；当前变更面只能是本任务记录，未新增 criterion/test/实验输出或改写 goals 文件。

## DoD
本次真实交付对象是通过任务 ABI 写入且可由任务读面读取的单个待审提案，status 必须为 needs-human；不得仅停留在会话草稿。读回确认正文、人工裁定问题与未勾 AC 完整，并完成 schema 与 shape completeness 检查。人工批准、拒绝或要求修订均须以后续明确决定为准；本任务不代为作决定，不运行实验、不勾实验 AC、不声称总验收完成。

## Touches
- tasks/gap-goal-007-evidence-sufficiency-proposal.md

仅 proposal 文档及其任务状态为本次写面，无产品代码或测试变更；上文载体与测试路径是审批后可能实施的对象，不属于本任务授权 Touches，因此不为凑测试条目创建文件。

## Needs-Human
需要人工裁定：是否接受这一条额外的总验收 AC，还是认为已有三个 draft AC 的 expect 加既有 cascade 消费关系足够、只需等待既有 checker 交付。后者可以拒绝本提案，不能据此削弱退出条件或把未实测项目算完成。未经明确批准不实施，不分配 AC 编号，不写 goal store，不更改任何 GOAL/AC 状态。
