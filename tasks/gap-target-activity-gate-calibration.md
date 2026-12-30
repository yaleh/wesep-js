---
id: gap-target-activity-gate-calibration
title: 中文目标活动门的离线校准与误收召回验证
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-continuous-target-frozen-corpus
---
## Proposal

消费 gap-continuous-target-frozen-corpus 的 continuous-exploratory-pilot-v1 / frozen-pilot 版本化语料与真实批准记录，在现有本地资产上实际比较三类必需活动门：本地 VAD 全保留 baseline、中文适用短窗 SV gate、离线 diarization+注册身份匹配。第三臂允许本地 SV embedding 窗口聚类实现，不要求另下载 pyannote；模型版本、整文件 SHA、适用语言与许可须固定，不能静默跳过任何必需臂。个人 VAD v1 不适配中文，不能只调阈值宣称解决；中文 target-VAD 仍为可选而非第四必需臂。

用户已明确批准六项身份/粗区间、实验假设、pilot 预算和覆盖矩阵。本任务新增显式 `--profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC"`；default legacy strict profile 不变，旧 policy pending_review 不改写为 approved。本轮 pilot 不再要求旧 flat policy 的人类签名、未批准的生产样本量 floors、全中文辅助 source 或 natural/synthetic 全格齐备才运行；不把同意 pilot 伪称生产充分性通过。已知 ancestor/same-hash 隔离、实际 selection/labels/recipe/模型身份及许可仍 fail closed。

只在 calibration 选择窗口、阈值、迟滞、hangover、多参考及有限缓存；冻结策略 SHA 后，对本轮 fixed heldout 做一次最终评估，不看 heldout 反推参数、参考或合成选择。unknown 合法、重叠活动分数不是 clean 保证，标签须保留独立身份依据与活动标注方法，不得以受评 SV 输出作为唯一身份真值。逐帧分数/音频/embedding/转录留仓外，仓内只存脱敏聚合；--rebuild 仅由已有分数和收据重建，不重新推理或重评分 heldout。

完成条件是必需三臂真实执行、锁定顺序/指标/报告和复现完备，不是模型一定过预算；experimentStatus=complete 可配 pilotDecision=no_go，不能配 deploymentGo=true。小样本可产生机制点估计，inferentialStatus=insufficient_evidence 只限制总体/production 声明，不整体阻断已批准机制实验。缺必需臂、真实身份/资产缺失、伪审批或 split 泄漏不能完成，不以泛泛“数据不足”或缺口报告代替实际运行。

<!-- dedup-ref --> gap-p0-p3-evidence-runner 与 gap-extract-quality-diagnostics 是已 done 复用基线，不重立、不扩写、不添加额外依赖。保持现有独立交付与依赖 gap-continuous-target-frozen-corpus；oracle 上限实验不成为本任务依赖，共享 pilot-contract.mjs/pilot-metrics.mjs 只读消费，不在本任务重写或复制另一套契约。

## Plan

1. 先写 test/target-activity-gates.test.ts 的具名红先行，再扩展 activity-policy 与 runner 的 pilot adapter；复用上游 pilot-contract/pilot-metrics，保留 legacy 严格默认和准入正负控。
2. 在评分前校验 exact approval digest、contract/frozen-pilot/selection/labels/recipe/source-group 绑定、已知祖先隔离、本地三臂模型 SHA/语言/许可。消费已有六项确认和上游工具辅助标签，不重复索要身份或逐帧人工审核，不把未知 DSP 当停车点。
3. 预先固定 event-merge、自动标注和 p95/事件分母约定；仅 calibration 选择策略并锁定，heldout 访问前再校验锁，写一次最终评估收据。按批准场景分层报告误收时长/事件、duration recall、onset/offset p95、延迟/重返、unknown/拒绝率、最差 source-group 与支持量/可适用 CI。
4. 实际跑完三臂，把分数与推理收据留仓外，稳定指标绑定输入/标签/recipe/approval/模型/策略 SHA，易变资源读数在外层。--rebuild 仅重建聚合。必要资产硬缺口给精确路径、搜索范围、缺文件/版本/许可和命名 CAUSE，不联网补资产；小样本/缺自然场景仅限制相应声明。

## Acceptance Criteria

- [ ] `node --import tsx --test test/target-activity-gates.test.ts` 退出 0；记录专用测试实现前具名断言红和实现后绿，覆盖窗口/迟滞/hangover/多参考/有限缓存、unknown、中文适配以及独立标签，不只复用既有全套。
- [ ] `node --import tsx --test --test-name-pattern='admission-negative-controls' test/target-activity-gates.test.ts` 退出 0 且具名子测实际执行；实际 runner 的 pilot 正控接受有效固定批准与 frozen-pilot/assumptionBased 标签，不因旧 pending_review、粗标签、小样本或缺自然 overlap/environment 拒绝全部运行；错 approval/contract/selection/策略/模型 SHA、任意自签 registry/假 human 签名、真实缺身份、已知 ancestor/hash 跨 split、缺任一必需模型/许可、伪造 production 充分性在评分前非零并输出稳定 CAUSE。legacy strict 未批准/不足仍拒绝且 signed legacy 正负控不回归，不能用 env 绕过。
- [ ] `node tools/experiments/continuous/run-activity-gates.mjs --profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --manifest "$WESEP_CONTINUOUS_MANIFEST" --models "$WESEP_CONTINUOUS_MODELS" --private-out "$WESEP_PRIVATE_RESULTS" --out evidence/continuous/activity-gate-evaluation.json` 退出 0；对上游实际 frozen-pilot 输入与本地 VAD/SV/diarization 三臂完整执行，不静默跳过，以新版 pilot-metrics 输出批准预算逐项点估计/判定、场景/最差组、实际支持量、适用 CI/局限及 severe wrong-person 个案。experimentStatus=complete 仅表示实际运行/报告完备，pilotDecision 可 no_go；不要求 production go/统计总体充分性。仅 fixture、缺臂、整体未执行或报告缺失不满足本项。
- [ ] `node --import tsx --test --test-name-pattern='calibration-test-isolation|pilot-p95-and-budget' test/target-activity-gates.test.ts` 退出 0 且具名子测实际执行，核对上述真实收据：只在 calibration 调参，event/label/metric 约定及策略冻结早于 heldout，一次最终 heldout 评估绑定同一锁；source3 primary/source4 预指定 sensitivity、source1 calibration、source2 与 B/C5/6 整组 heldout。看 heldout 调参/选 reference、同一 SV 冒充唯一身份真值、未锁访问和 p95 冒充 legacy 累计/均值均被非零拒绝；不引入额外 unknown 或 SI-SDRi hard gate。
- [ ] `node tools/experiments/continuous/run-activity-gates.mjs --profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --manifest "$WESEP_CONTINUOUS_MANIFEST" --models "$WESEP_CONTINUOUS_MODELS" --private-out "$WESEP_PRIVATE_RESULTS" --out evidence/continuous/activity-gate-evaluation.json --rebuild` 退出 0；从上述真实私有分数/冻结收据重建相同稳定指标/结论摘要，无新推理、无第二次 heldout 评分；缺失/篡改分数、scope/selection/锁身份漂移非零拒绝，不能只比含时间戳报告或 fixture。
- [ ] `node --import tsx --test --test-name-pattern='scope-and-privacy' test/target-activity-gates.test.ts` 退出 0；对实际新增/变更内容审计及泄露注入负控均通过，仓内仅脱敏聚合，无逐帧分数/音频/embedding/逐字转录，无网络调用或生产 gate/src/npm 接口变更。

## DoD

在实际已批准 frozen-pilot 输入上真实跑完本地 baseline/SV/diarization 三臂，校准→锁定→一次最终 fixed heldout 的顺序和身份有可复核收据；专用红先行、准入/隔离/p95 负控及 legacy 回归通过，--rebuild 不重新评分即可还原稳定读数。完整记录批准预算的实际达成/失败，允许 pilotDecision=no_go；严重错人个案不能平均抹平。experiment completion 与 pilot quality、总体推断及 deployment 决策分别输出，production go 不在批准范围。粗标签/未知 DSP/少独立样本和缺自然 overlap/environment 须披露且不能冒充可靠逐帧真值或全域可靠性，但不再构成已批准机制实验的全面停车条件。缺必需臂/模型/许可/真正身份事实、资产或锁不符仍不完成并给具体收据，不用缺口清单冒充运行。所有私有原始/逐帧产物留仓外，不部署生产、不改公共 API/npm。

## Touches

- tools/experiments/continuous/run-activity-gates.mjs (new)
- tools/experiments/continuous/activity-policy.mjs (new)
- test/target-activity-gates.test.ts (new)
- evidence/continuous/activity-gate-evaluation.json (new)
- tasks/gap-target-activity-gate-calibration.md

## Approved Pilot Consumer Contract — continuous-exploratory-pilot-v1

WESEP_APPROVED_PILOT_SPEC 指向 `/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/approved-pilot-spec.json`；预期全文件 SHA-256=`41e0aa1dbc3300b0d3ef0a32899969b6ea645a8ca5bb47a7fd5367db1fdb9be0`，contractSha256=`afb48e189155034cb525555446d0c621d89c7c90f1e283f31d1a6d9aada6d9d4`。批准记录为实际用户文字“1–6 确认；采用上述实验假设、pilot 预算和覆盖矩阵。”，messageUuid=`3a16e1e8-ac1d-4ddd-aeec-3fadbb7ba92c`、session=`91f35276-6abb-4524-92a7-54c7cbbd0ea9`、timestamp=`2026-12-30T22:52:45.366Z`。它是对明确人工文字的记录，不是人类 Ed25519 签名；批准必须由上游固定 exact digest/scope/selection 的可信 pilot-contract 校验，不能 caller 自签 registry、伪 human signature 或 env override。本文仅记录给定摘要，实际 runner 须复算。旧 strict policy pending_review 不擅改，default strict 的证据要求不变。

WESEP_CONTINUOUS_MANIFEST 必须定位上游本轮已冻结 manifest，而非旧 9 drafts 或旧 AC5 enrollment-only 子集；绑定真实 labels/approval/contract/recipe/source-group SHA。source1 calibration，source2+同祖先 B/C5/6 heldout，reference3 primary/reference4 prespecified sensitivity；禁止以6作 reference 评同源 B/C，已知同祖先/same bytes 传递闭包不能跨 split，辅助源先分组再混合。既有 560 索引盘点与 source-policy-review 私有分组直接消费，不重复广扫历史或要求人重新提供。旧 drafts 的跨 B/C、Libri 混合须由上游重建，synthetic 不增加独立会话；16 Libri 同 speaker6930/chapter75918，EOT datasetgroup 不是 speaker，未知身份仍 uncertain，只使用有明确身份依据的辅助源，不强求全 zh。

允许 as-received source，记录 sourceBoundary=stored-event/sourceProcessing=unverified；必要 manifest@2/labels@2 additive 支持，不重解释 legacy@1 raw 为 DSP-free。身份确认与 activity/overlap boundary provenance 分字段：六项确认不是全文件连续发声；粗 ownership/constructed placement 和工具辅助 VAD 标签可用于 pilot，披露方法、参数、精度/uncertainty，不冒充人工逐帧真值。pilotReady/assumptionBased 不等于 production labelsReliable/corpusSufficient。已接受假设不再重复人工停车；受评 SV 不可成为唯一身份真值。

只使用批准预算：误收时长≤0.5s/非目标独占 active minute；误收事件≤6/listening hour 点估计；overall target duration recall≥0.90，P0≥0.95，P3≥0.85；onsetCutP95≤0.25s，offsetCutP95≤0.30s。错人输出逐例 severe failure，no_go 不能被均值掩盖。unknown 单独报告且不加未批准 gate；noOp/polarity/幅度变化不是通用拒绝门。通过上游 pilot-metrics.mjs 的显式新版本 p95 字段和冻结 quantile/event-merge/自动标注参数报告，保留 continuous-metrics@1 累计/均值，不改名冒充 p95；分母、单位、可用样本数和重复 playback/独立 source support 都显式列出。target absent SI-SDRi=null，natural 无 clean stems 的源依赖指标 null 并写原因。

按批准 silence、environment（无自然证据则 unverified，zeros 单列）、P0/P1/P2、synthetic P3 -5/0/5/10dB、至少两个确认非目标 source 的 P4、目标消失后返回分层消费上游覆盖。自然与合成分开；缺自然场景只限该项声明，不挡 synthetic 机制执行。统计支持不足可令 inferentialStatus=insufficient_evidence/CI=null并说明，但不是 experimentStatus；完整 required scoring 与报告可 complete/no_go。不要求 production floors、至少5 components/3 speakers、小时下限、额外 unknown 阈值或 SI-SDRi≥3dB；budget-proposal.json/BUDGET-REVIEW 不是本轮新增 hard gate 来源。报告 fixed heldout，不声称新未接触 blindtest，不批准 production go。

## Execution Boundary

直接用户确认已批准探索性 pilot 的假设、预算与覆盖；原“本次仅立案/预算未批准”只属于以下历史，不能作为后续 worker 全面拒跑理由。当前 ABI 编辑动作仅改正文，不勾选、不改 status、不恢复、不晋升、不启动执行；主会话另行恢复调度后，worker 按本版 pilot 契约实现并实际运行，无需重复请求六项身份/同一 pilot 批准。任务仍依赖冻结任务，不能越过未完成依赖抢跑；heldout 不用于调参。只用现有本地数据/权重，不新采集、不联网下载、不上传、不付费，不生产部署，不新建任务5–6/goal。真实模型/许可/身份事实硬缺口出具体 receipt，不用已接受研究假设停车。

## ApprovalChangeLog

2026-12-31 / continuous-exploratory-pilot-v1：活动 Proposal/Plan/AC/DoD/Boundary 显式替换旧 production-like 准入；六条 AC 全部仍未勾，status/dependencies 不变，无实验执行或通过声明。旧“无充分大语料/可靠逐帧人工标签/旧flat签名/floors齐全才评分”和“任何 insufficient_evidence 都不能完成”不再是 approved pilot 的活动 required 条款。新版 experiment completion=必需实际执行和报告完备；pilotDecision=no_go 允许，inferentialStatus 不充分只关闭总体声明，不批准 deployment。未执行/缺臂仍不完成。保留以下旧 required 文本与 Existing Material Reuse 作审计，不把旧失败改成成功；严格默认仍检验旧证据要求。

### Superseded gating requirements — original text, not active checklist

旧 Proposal 准入原文：依赖 gap-continuous-target-frozen-corpus，传递消费协议与已批准 policy。未批准锁定质量预算、错 SHA、无独立 test 或样本不足均禁止任何候选评分和测试集评分，稳定 CAUSE 非零拒绝。本轮仅授权立案与范围，并未批准任何数值预算，worker 不得将创建请求当审批。只用 calibration 选择窗口、迟滞、hangover、多参考及有限缓存策略，记录全部参数后冻结；test 仅按锁版本做一次最终评估，不看 test 再反推阈值。训练、校准、测试严格区分。

旧完成语义原文：完整合规且支持量充分的 go/no_go 均可完成实验；insufficient_evidence 或 not_evaluable 不能完成，必须保留未满足 AC 并 park。

AC2 原文：`node --import tsx --test --test-name-pattern='admission-negative-controls' test/target-activity-gates.test.ts` 退出 0 且具名子测实际执行；实际 runner 对未批准 policy、阈值或模型 SHA 漂移、无独立 test、样本不足、缺必需模型/许可均非零且输出稳定 CAUSE，拒绝发生在评分前，正控通过。

AC3 原文：`node tools/experiments/continuous/run-activity-gates.mjs --manifest "$WESEP_CONTINUOUS_MANIFEST" --policy "$WESEP_CONTINUOUS_POLICY" --models "$WESEP_CONTINUOUS_MODELS" --private-out "$WESEP_PRIVATE_RESULTS" --out evidence/continuous/activity-gate-evaluation.json` 退出 0；在实际本地模型与充分冻结语料上完整运行 VAD 全保留/SV/diarization 三类必需臂，不能静默跳过，报告各场景、最差会话、CI、支持量和锁定身份，结论为充分证据的 go/no_go；缺失或 insufficient_evidence/not_evaluable 不满足此项。

AC4 原文：`node --import tsx --test --test-name-pattern='calibration-test-isolation' test/target-activity-gates.test.ts` 退出 0；具名测试核对实际运行收据：只在 calibration 调参，策略冻结早于 test，一次最终 test 评估绑定同一锁版本；重用 test 调参、同一 SV 冒充唯一真值及未锁访问均被非零拒绝。

AC5 原文：`node tools/experiments/continuous/run-activity-gates.mjs --manifest "$WESEP_CONTINUOUS_MANIFEST" --policy "$WESEP_CONTINUOUS_POLICY" --models "$WESEP_CONTINUOUS_MODELS" --private-out "$WESEP_PRIVATE_RESULTS" --out evidence/continuous/activity-gate-evaluation.json --rebuild` 退出 0；从已记录私有分数重建得到相同稳定指标/结论摘要，无新推理、无第二次 test 评分，缺失或篡改分数时非零拒绝。

旧 DoD 原文：真实本地 baseline/SV/diarization 在批准锁定 policy 与充分独立语料上完成实际调用，校准与一次最终 test 的顺序、身份、参数和收据可复核；专用测试红先行和负控实际通过，--rebuild 不触发新评分即可重建稳定读数。结论允许充分证据的 no_go，不强求实验胜出；insufficient_evidence/not_evaluable、缺模型/许可/可靠标签或支持量不足一律不能 done，park needs-human 并具体列缺口。原始与逐帧数据全在仓外，不把离线策略部署生产，不改变公共 API 或流式承诺。

旧 Execution Boundary 原文：本轮仅立案，所有 AC 未勾，不执行实现或晋升，不创建额外任务/goal。预算审批是独立真实证据，创建请求不是审批；未锁不得候选评分或测试集评分，缺资产禁止联网补齐。

## Existing Material Reuse — 2026-12-31

本节为本版批准前历史原文，与 approved pilot 冲突处由上述 ApprovalChangeLog 显式覆盖，不作为当前额外 required AC。

本节记录用户本轮的执行约束，仅补充 Plan/Execution Boundary，不新增 AC，不改变既有 AC/DoD、预算、身份、许可或 split 门语义。此次 ABI 更新只改正文，不勾 AC、不 done、不恢复、不晋升、不启动 worker，不创建任务 5–6 或改变 goal。此前立案/范围文字保留为历史；本节要求主动复用与构造，不把旧 schema 不兼容视为素材缺失结论，也不保证数据必然充分。

1. 先检索本项目历史会话中的既有授权/素材记录及相关 manifest/脚本，再定点核对本地字节的整文件 SHA-256、WAV 头、采样区间、raw/derived/processed 角色、祖先录音/原会话，以及 target/enrollment 身份依据。优先复用 voice-tse-round1 冻结数据、wesep-multireference-private 已验证 references、personal-vad-validation 已记录 raw 资产与同人 reference、parity 已有源。历史文字只作素材线索，不作为任务状态或 identity authority；最终用字节、manifest 与既有确认依据复核。严禁未检索便称素材不足，或仅把 legacy manifest 交给新 schema 校验失败就停车；应先做有依据的 legacy→continuous 转换。
2. 对上述已有授权素材，允许确定性裁剪、显式增益/混音、静音插入、顺序重排、长时间拼接及不同重叠比例/SNR 构造；这些是已有素材的合法合成扩展，不是新增采集授权。每个产物保留 parent IDs、采样区间、种子/规则、增益与整文件 SHA-256，并标 synthetic=true；原始自然素材仍按真实角色记录。不得复制 derived 充新独立会话、把 processed 当 raw、虚增目标身份或伪造身份确认。reference/calibration/test 共享祖先必须隔离；无法隔离时显式指出冲突并保持拒绝，不得暗中放行。复杂合成不能冒充自然录音或增加统计独立性。
3. 优先消费冻结 material inventory 及其可复现派生规则，复用已验证来源、分组与身份依据，不重新要求人提供已经存在的已授权数据。补齐元数据或复杂场景构造时保留上游 lineage，不另造无关 inventory。本地必需模型/权重/版本/许可缺资产与数据、标签、身份或覆盖缺口分别描述，不把缺模型笼统写成缺素材；可选 target-VAD 不可用仍按原契约单列，不据合成改变中文适配结论。
4. 默认不新采集、不联网取得更多媒体、不上传、不付费，不自动批准预算，不提前评分；原预算批准锁、模型身份/许可、可靠独立真值、充分性、祖先隔离与冻结 split 门不放宽。只在 calibration 调参与冻结策略、一次最终 test 及 --rebuild 边界均保持原文语义。媒体、私有 manifest、标签及其他既有私有数据仍留仓外，仓内只存允许的脱敏审计。
5. 仍有不可推导事实或不可满足覆盖时，逐项提交机器可复核缺口：已搜索会话/路径清单、现有 source 数量及 SHA、已尝试的转换/构造与规则、为何不成立及具体差多少；区分缺事实、缺资产、覆盖不足和审批未完成。不接受笼统“素材不足”，不允许伪造或降低原验收；任一原 required AC 未满足仍保持未完成。
