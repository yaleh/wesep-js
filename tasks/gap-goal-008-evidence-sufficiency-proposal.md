---
id: gap-goal-008-evidence-sufficiency-proposal
title: GOAL-008 充分性提案：三段式真实证据合取验收 AC（仅供人工裁定）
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
GOAL-008 充分性 insufficient：在域 AC 集合为空

本任务仅提交选项 (a)：一个候选新 AC，编号留待人工分配。不提出退出条件／范围修订，不创建或修改 GOAL/AC 记录，不激活已有 draft AC，不运行实验或实现 checker。是否需要增加这一条 AC 必须由人决定，未经批准不得派发实施。

### 当前未覆盖的退出条件（逐字原文）
> AC-019、AC-020、AC-021 各自以真实运行产物与 checker 通过；判定层允许 no_go，端到端允许 no_go，但接口不变量、标签口径与负控必须真实可复核。缺 checker、以 fixture 或字段存在冒充、以 VAD 派生标签当验收真值、以 eval 调参，均不得判为达成。分离模型不再横向替换（除非出现新的正增益证据）。

### 现状、查重与缺口归因
2027-01-01 经 goal_get 与 goal_list 读取：GOAL-008 为 active，AC-019、AC-020、AC-021 均存在且为 draft；当前在域集合为空，不是记录根本不存在。三条 criterion 分别指向 check-decision-contract.mjs、check-decision-scoring.mjs、check-cascade-v2.mjs，主检出当前均无这些文件。已有 draft expect 已承载大部分组件要求；本提案不声称这些要求从未定义。空在域集合不能覆盖上述任何退出条件；额外的证据缺口是没有总验收把三份真实产物的通过、共同拒绝条款及“不再横向替换分离模型”连接成一个可失败的合取读数。

<!-- dedup-ref -->
已有执行 owner 为 gap-decision-stage-states（AC-019，ready）、gap-decision-stage-scoring（AC-020，todo）、gap-cascade-v2-e2e（AC-021，todo）。它们是实现／实测任务，不是修改 AC 集或退出条件的人工提案，故 separate：本任务仅裁定目标验收契约，不复制其实现与推理工作、不改变 goal_ac 归属或依赖。充分性、退出条件、GOAL-008 及 AC-019 关键词查重未发现本 goal 的在途同机制提案；GOAL-007 的类似提案属于另一目标，不是本目标的 owner。已有 checker 交付并经正常激活后，当前空集合现象可能自行消解；新增 AC 不是既定结论。

### 唯一候选新 AC：三段式真实证据与分离模型冻结总验收
拟议 criterion（单条裸命令；只是候选规格，本次不创建或执行载体）：
```sh
node tools/experiments/cascade/check-goal-008-evidence.mjs --contract-report evidence/cascade/decision-contract.json --contract-private "$WESEP_DECISION_PRIVATE" --scoring-report evidence/cascade/decision-scoring.json --scoring-private "$WESEP_SCORING_PRIVATE" --cascade-report evidence/cascade/cascade-v2-evaluation.json --cascade-private "$WESEP_CASCADE_V2_PRIVATE"
```

拟议 expect：只读总验收器逐一调用 AC-019、AC-020、AC-021 各自原始 checker，传入明确绑定的报告与私有根，要求三者真实重算通过；拒绝以任务状态、AC 状态、文件存在、公开数字回读或 fixture 替代实测。私有根参数为空或产物不可访问必须具名非零，不能回退到 fixture。核验报告字节哈希、真实执行收据、数据源／placement 配方、split、参考身份和校准参数锁之间的引用关系；各组件可有不同职责与语料，但每一份必须自洽，声称共用或可比的素材必须有明确身份映射，不强求活动支撑与验收真值相同。

验收内容逐项为：（1）AC-019 四态穷尽、时间单调、区间覆盖且互斥，target 直通不送分离、other 静音、unknown 有界且不回放、overlap 送分离；（2）AC-020 簇级与窗口基线固定 eval 同表给出召回、独占非目标秒／事件、unknown 比例、严重错人例数，归一化／margin 可从私有分数重算，calibration 选择冻结、eval 只评一次；（3）AC-021 在精确 placement 标签上有 B0/B1/B2/V2 四臂真实证据与指标、分离占空比／耗时及输出回验，旧 canonical 报告不被覆盖。标签仅来自数据源与配方几何，VAD/SV/聚类输出不得进入验收真值。

各组件的具名负控必须实际运行并被对应 checker 非零拒绝：至少包含 unknown 回放、target 送分离、区间重叠、缺 state、模型派生标签、eval 选参及报告／产物篡改。总验收须保留真实子进程退出码与失败原因，不得以“存在负控字段”代替执行。另需绑定结果前冻结的 WeSep 模型／checkpoint 身份；没有事先可复核的新正增益证据及其模型身份绑定时，任何横向替换均拒绝。不能用事后解释、模型名字符串或本轮 eval 选出的赢家当例外凭据。

仅在三份规定实测、原 checker、跨报告绑定、模型冻结与真实负控全部成立时 criterion exit 0。判定层与端到端的质量结论允许 no_go，仍保留完整对比读数；但 no_go 不能豁免接口不变量、标签来源或负控。任一 checker／必需产物缺失、空结果、not_evaluable、只提供设施／fixture、身份错配、VAD 派生真值、eval 调参或未获证据支持的模型替换都必须非零。不得覆盖旧 canonical 报告，不公开音频、embedding、逐帧分数或私有路径索引。

为什么覆盖：拟议 expect 显式承载引文中“三者各自真实产物与 checker 通过”的合取、no_go 的边界、全部拒绝条件和分离模型冻结条款；不是只检查三个文件是否存在。它是额外的总证据见证，不替代或放宽 AC-019/020/021，也不能靠新增一条记录立即使空在域集合消失。

### 人工批准后的边界（本任务不执行）
拟议载体 tools/experiments/cascade/check-goal-008-evidence.mjs 与测试 test/goal-008-evidence.test.ts 当前均不存在，不声称 criterion 已可评估或已通过。若批准，应另行授权实施并先落真正 red-first 的只读载体；测试覆盖完整真实 no_go 证据的正臂及缺 checker／产物、fixture 冒充、标签污染、eval 调参、模型替换无证据、篡改与子 checker 失败不被吞掉的负臂。fixture 只可用于 checker 回归测试，不能用来取得 goal 验收通过。随后才经能力与 fidelity 闸决定候选 AC 的登记／激活；不使用 --force 或内联包装绕过缺载体闸。本次不分配新 AC 编号，不绑定本任务到任何已有 AC。

合并候选检查：none found。已安装 task-granularity-advice 对唯一 self-touch 返回 evaluated=true、peers=[]、mentions=[]、substantiveInputs=[]；本任务不触碰三个执行 owner 的代码与产物。

## AC
- [ ] `node /home/yale/.claude/plugins/cache/quay/quay/0.39.0/scripts/dist/task-schema-check.js tasks/gap-goal-008-evidence-sufficiency-proposal.md` exit 0；提案保留逐字退出条件、唯一候选新 AC 的裸命令、expect 与拒绝条件。
- [ ] 用已安装 ready-pool-check.js 导出的 detectShape(body) 与 artifactsComplete(body, shape) 对本任务只读检查，要求 shape=proposal 且 missing=[]；不把未勾选的提案 AC 或 CLI task check 的状态失败当作实验完成。
- [ ] 经 task_get 读回 status=needs-human、extra.manualExecution=true 且无 goal_ac；核对任务正文仅提出一条候选 AC，不含退出条件修订，没有创建载体、测试、实验产物或改写 goals 文件。

## DoD
真实交付对象是经任务 ABI 写入并可读回的唯一待审提案，而不是会话草稿。完成 schema 与 shape completeness 检查后保持 needs-human，保留未勾 AC 及人工裁定问题；不得把立案、checker 计划或现有任务状态当作真实实验／goal 达成证据。人工作出批准、拒绝或修订决定以后，才讨论另行授权的实施；本任务不代作决定。

## Touches
- tasks/gap-goal-008-evidence-sufficiency-proposal.md

本次只写提案自身及其状态，不改代码或测试；上文命令／测试路径属于待批准的候选规格，不属于本任务授权 Touches。不为凑测试条目创建文件，不编辑 goals/*.md。

## Needs-Human
请裁定是否接受这一条额外总验收 AC，特别是三条子 AC 合取及分离模型冻结的独立证据要求；或者认为已有 draft AC 与执行任务足够、拒绝额外 AC 并等待其 checker 正常交付／激活。后者不是降低退出条件的授权。本任务不写 goal store，不改任何 GOAL/AC 状态，不派发实验。需要人工决定后才能继续，当前停车不归因于某个已注册判据的红绿变化。
