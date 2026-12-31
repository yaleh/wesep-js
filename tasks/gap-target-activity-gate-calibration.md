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
goal_ac: AC-017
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
4. 实际跑完三臂，把分数与推理收据留仓外，稳定指标绑定输入/标签/recipe/approval/模型/策略 SHA，易变资源读数在外层。--rebuild 仅重建聚合。先主动核对既有资产、官方 docs/历史 pins/转换证据，必要定点获取官方公开资源；这是工程工作，不反复要求人审核六项素材，不以硬编码 license-missing stub 代替调查和实现。真实硬缺口按 affected arm 给精确路径、版本、许可原文/缺项、模型错误与命名 CAUSE；独立可跑臂继续，整体缺 required arm 时仍 blocked 而非完整评分/no_go。小样本/缺自然场景仅限制相应声明。
5. 复用本地 model/card/包及现有 license audit，代码/runtime 与 weights 许可分别核对并记录原文来源、整文件 SHA及 upstream/conversion revision。优先正确 CAM++ `/data/home/yale/work/claudecodeui/models/speaker/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx`，SHA-256 `aa3cfc16963a10586a9393f5035d6d6b57e98d358b347f80c2a30bf4f00ceba2`、28281164B；下文 `53cab...` 仅历史错误诊断件，不作运行模型。Silero 或其他本地 VAD 主动核验精确 weights 的适用许可及转换链；runtime Apache-2.0 不代替 weights 许可，真实禁止不绕过且只点名 affected arm。
6. 实现真正 VAD-all、SV、diarization 三臂 inference→calibration→固定 strategy lock→一次 final fixed heldout→rebuild。diarization 必须产生真实 speaker clustering 并做 target identity match，不能把单阈值窗叫完整 diarization；独立或联合实际 overlap detector 与最终 TSE 路由由级联任务承担，不在本任务暗加第四必需臂。某臂硬阻碍不停止其他独立臂，但缺必需臂仍不能完成；许可文书补齐不等于推理/评分完成。
7. 新增实质 checker `tools/experiments/continuous/check-activity-gates.mjs`，绑定三臂真实预测/分数、原始推理收据与私有文件hash、模型身份、锁顺序及完整场景指标；拒绝 only-refusal/空臂/not_evaluable、假聚类、指标篡改与缺失缓存，真结果正控通过。公开JSON/MD仅脱敏聚合，音频/embedding/逐字稿/逐帧数据与路径索引留仓外0700目录/0600文件；原始float/WAV与gain试听版分开，稳定metrics与timing分层。

## Acceptance Criteria

- [x] `node --import tsx --test test/target-activity-gates.test.ts` 退出 0；记录专用测试实现前具名断言红和实现后绿，覆盖窗口/迟滞/hangover/多参考/有限缓存、unknown、中文适配以及独立标签，不只复用既有全套。
- [x] `node --import tsx --test --test-name-pattern='admission-negative-controls' test/target-activity-gates.test.ts` 退出 0 且具名子测实际执行；实际 runner 的 pilot 正控接受有效固定批准与 frozen-pilot/assumptionBased 标签，不因旧 pending_review、粗标签、小样本或缺自然 overlap/environment 拒绝全部运行。错 approval/contract/selection/策略/模型 SHA、任意自签 registry/假 human 签名、真实缺身份、已知 ancestor/hash 跨 split、伪造 production 充分性在受影响评分前非零并输出稳定 CAUSE；模型/许可缺失拒绝 affected arm，独立可跑臂继续，最终整体非零且不得 complete。核对正确 CAM++ 身份、权重许可不被 runtime 许可冒充，禁止硬编码 missing stub；legacy strict 正负控不回归，不用 env 绕过。子测实际调用新 checker，以真实三臂结果正控与缺臂/拒绝收据负控验证非恒拒绝、非只字段存在。
- [x] `node tools/experiments/continuous/run-activity-gates.mjs --profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --manifest "$WESEP_CONTINUOUS_MANIFEST" --models "$WESEP_CONTINUOUS_MODELS" --private-out "$WESEP_PRIVATE_RESULTS" --out evidence/continuous/activity-gate-evaluation.json` 退出 0；对上游实际 frozen-pilot 输入与本地 VAD-all/SV/真实 speaker clustering+target match 三臂完整执行，不静默跳过，以新版 pilot-metrics 输出批准预算逐项点估计/判定、场景/最差组、实际支持量、适用 CI/局限及 severe wrong-person 个案。experimentStatus=complete 仅表示实际运行/报告完备，pilotDecision 可 no_go；不要求 production go/统计总体充分性。仅 fixture、缺臂、整体未执行或报告缺失不满足本项；随后 `node tools/experiments/continuous/check-activity-gates.mjs --report evidence/continuous/activity-gate-evaluation.json` 必须 exit 0，实质绑定三臂真实预测/聚类身份匹配、收据/文件hash及实际完整分组指标，不接受 only-refusal。
- [x] `node --import tsx --test --test-name-pattern='calibration-test-isolation|pilot-p95-and-budget' test/target-activity-gates.test.ts` 退出 0 且具名子测实际执行，核对上述真实收据：只在 calibration 调参，event/label/metric 约定及策略冻结早于 heldout，一次最终 heldout 评估绑定同一锁；source3 primary/source4 预指定 sensitivity、source1 calibration、source2 与 B/C5/6 整组 heldout。看 heldout 调参/选 reference、同一 SV 冒充唯一身份真值、未锁访问和 p95 冒充 legacy 累计/均值均被非零拒绝；不引入额外 unknown 或 SI-SDRi hard gate。测试实际调用 checker，锁/时间顺序/聚类及指标篡改负控非零拒绝，真实锁正控通过。
- [x] `node tools/experiments/continuous/run-activity-gates.mjs --profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --manifest "$WESEP_CONTINUOUS_MANIFEST" --models "$WESEP_CONTINUOUS_MODELS" --private-out "$WESEP_PRIVATE_RESULTS" --out evidence/continuous/activity-gate-evaluation.json --rebuild` 退出 0；从上述真实私有分数/冻结收据重建相同稳定指标/结论摘要，无新推理、无第二次 heldout 评分；缺失/篡改分数、scope/selection/锁身份漂移非零拒绝，不能只比含时间戳报告或 fixture。重建后 `node tools/experiments/continuous/check-activity-gates.mjs --report evidence/continuous/activity-gate-evaluation.json` exit 0，并核验缓存重建而非重新运行。
- [x] `node --import tsx --test --test-name-pattern='scope-and-privacy' test/target-activity-gates.test.ts` 退出 0；对实际新增/变更内容审计及泄露注入负控均通过，仓内仅脱敏聚合，无逐帧分数/音频/embedding/逐字转录，无音频上传、未经授权网络调用或生产 gate/src/npm 接口变更；官方定点资源获取遵守 Execution Boundary。本项原 tick 仅记录历史范围验证，不认证本轮新实现，须复跑。

## DoD

在实际已批准 frozen-pilot 输入上真实跑完本地 baseline/SV/diarization 三臂，校准→固定策略锁→一次最终 fixed heldout 的顺序和身份有可复核收据；专用红先行、准入/隔离/p95 负控及 legacy 回归通过，--rebuild 不重新评分即可还原稳定读数。完整记录批准预算的实际达成/失败，允许 pilotDecision=no_go；严重错人个案不能平均抹平。experiment completion 与 pilot quality、总体推断及 deployment 决策分别输出，production go 不在批准范围。粗标签/未知 DSP/少独立样本和缺自然 overlap/environment 须披露且不能冒充可靠逐帧真值或全域可靠性，但不构成已批准机制实验的全面停车条件。真实缺必需臂/模型/许可/身份事实、资产或锁不符仍不完成，affected arm 精确 blocked，其余独立臂继续，不用缺口清单冒充运行。所有私有原始/逐帧产物留仓外，不部署生产、不改公共 API/npm。新 checker 必须验证真实三臂而非仅许可文书，完整实跑 NoGo 可完成，not_evaluable/空输出/只拒绝不可完成。

## Touches

- tools/experiments/continuous/run-activity-gates.mjs (new)
- tools/experiments/continuous/activity-policy.mjs (new)
- tools/experiments/continuous/check-activity-gates.mjs (new)
- test/target-activity-gates.test.ts (new)
- evidence/continuous/activity-gate-evaluation.json (new)
- docs/experiments/target-activity-gate-calibration.md (new)
- tasks/gap-target-activity-gate-calibration.md

## Approved Pilot Consumer Contract — continuous-exploratory-pilot-v1

WESEP_APPROVED_PILOT_SPEC 指向 `/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/approved-pilot-spec.json`；预期全文件 SHA-256=`41e0aa1dbc3300b0d3ef0a32899969b6ea645a8ca5bb47a7fd5367db1fdb9be0`，contractSha256=`afb48e189155034cb525555446d0c621d89c7c90f1e283f31d1a6d9aada6d9d4`。批准记录为实际用户文字“1–6 确认；采用上述实验假设、pilot 预算和覆盖矩阵。”，messageUuid=`3a16e1e8-ac1d-4ddd-aeec-3fadbb7ba92c`、session=`91f35276-6abb-4524-92a7-54c7cbbd0ea9`、timestamp=`2026-12-30T22:52:45.366Z`。它是对明确人工文字的记录，不是人类 Ed25519 签名；批准必须由上游固定 exact digest/scope/selection 的可信 pilot-contract 校验，不能 caller 自签 registry、伪 human signature 或 env override。本文仅记录给定摘要，实际 runner 须复算。旧 strict policy pending_review 不擅改，default strict 的证据要求不变。

WESEP_CONTINUOUS_MANIFEST 必须定位上游本轮已冻结 manifest，而非旧 9 drafts 或旧 AC5 enrollment-only 子集；绑定真实 labels/approval/contract/recipe/source-group SHA。source1 calibration，source2+同祖先 B/C5/6 heldout，reference3 primary/reference4 prespecified sensitivity；禁止以6作 reference 评同源 B/C，已知同祖先/same bytes 传递闭包不能跨 split，辅助源先分组再混合。既有 560 索引盘点与 source-policy-review 私有分组直接消费，不重复广扫历史或要求人重新提供。旧 drafts 的跨 B/C、Libri 混合须由上游重建，synthetic 不增加独立会话；16 Libri 同 speaker6930/chapter75918，EOT datasetgroup 不是 speaker，未知身份仍 uncertain，只使用有明确身份依据的辅助源，不强求全 zh。

允许 as-received source，记录 sourceBoundary=stored-event/sourceProcessing=unverified；必要 manifest@2/labels@2 additive 支持，不重解释 legacy@1 raw 为 DSP-free。身份确认与 activity/overlap boundary provenance 分字段：六项确认不是全文件连续发声；粗 ownership/constructed placement 和工具辅助 VAD 标签可用于 pilot，披露方法、参数、精度/uncertainty，不冒充人工逐帧真值。pilotReady/assumptionBased 不等于 production labelsReliable/corpusSufficient。已接受假设不再重复人工停车；受评 SV 不可成为唯一身份真值。

只使用批准预算：误收时长≤0.5s/非目标独占 active minute；误收事件≤6/listening hour 点估计；overall target duration recall≥0.90，P0≥0.95，P3≥0.85；onsetCutP95≤0.25s，offsetCutP95≤0.30s。错人输出逐例 severe failure，no_go 不能被均值掩盖。unknown 单独报告且不加未批准 gate；noOp/polarity/幅度变化不是通用拒绝门。通过上游 pilot-metrics.mjs 的显式新版本 p95 字段和冻结 quantile/event-merge/自动标注参数报告，保留 continuous-metrics@1 累计/均值，不改名冒充 p95；分母、单位、可用样本数和重复 playback/独立 source support 都显式列出。target absent SI-SDRi=null，natural 无 clean stems 的源依赖指标 null 并写原因。

按批准 silence、environment（无自然证据则 unverified，zeros 单列）、P0/P1/P2、synthetic P3 -5/0/5/10dB、至少两个确认非目标 source 的 P4、目标消失后返回分层消费上游覆盖。自然与合成分开；缺自然场景只限该项声明，不挡 synthetic 机制执行。统计支持不足可令 inferentialStatus=insufficient_evidence/CI=null并说明，但不是 experimentStatus；完整 required scoring 与报告可 complete/no_go。不要求 production floors、至少5 components/3 speakers、小时下限、额外 unknown 阈值或 SI-SDRi≥3dB；budget-proposal.json/BUDGET-REVIEW 不是本轮新增 hard gate 来源。报告 fixed heldout，不声称新未接触 blindtest，不批准 production go。

## Execution Boundary

直接用户确认已批准探索性 pilot 的假设、预算与覆盖；原“本次仅立案/预算未批准”只属于以下历史，不能作为后续 worker 全面拒跑理由。当前 ABI 编辑动作仅改正文，不勾选、不改 status/goal_ac/依赖、不恢复、不晋升、不启动执行；主会话另行处理恢复调度，worker 按本版 pilot 契约实现并实际运行，无需重复请求六项身份/同一 pilot 批准。任务仍依赖冻结任务，不能越过未完成依赖抢跑；heldout 不用于调参。

2026-12-31 本轮明确更新资源边界：先复用本地模型/card/包与许可审计，必要允许从官方公开来源获取模型、代码、许可证/文档，不向外发送私人信息；每个下载放独立新空目录，自写scripts另目录，Python -I。推理默认本地离线，不上传音频、不新采媒体、不付费服务/算力、不申请云runtime、不训练、不部署生产、不改src/npm流式。AC6已有tick仅代表历史已验证内容，不认证本轮新增checker或资源获取已通过；新增实现必须复跑相应隐私/范围正负控。下文旧 no-network/no-download 限制仅保留历史，不再阻止上述定点官方资源核验；不放宽权重许可本身，缺必需许可/模型/真实执行仍不能完成。

## ApprovalChangeLog

2026-12-31 / activity-engineering-revision-v2：用户要求按建议更新任务并重发，本轮只经 ABI 改正文；六条 AC 与已有 AC1/AC6 两勾、status、AC-017、依赖不变。本版把官方 docs/历史 pins/转换与精确 weights 许可核对作为工程执行，不再按旧禁网停车；优先 aa3cfc... CAM++，53cab... 仅错误诊断历史。活动 AC2 明确 affected-arm 拒绝与独立臂继续，AC6 的旧“无网络调用”改为禁止音频上传/未经授权调用，原 tick 不证明新增行为通过；旧字面要求不再活动。实际 inference/calibration/strategy lock/once-final-heldout/rebuild 均须实现和实跑；missingassets 不是完整 NoGo。历史 Blocker 的“续做只需验证并勾选”是驱动模板，不是执行授权或完成证据。

2026-12-31 / continuous-exploratory-pilot-v1：活动 Proposal/Plan/AC/DoD/Boundary 显式替换旧 production-like 准入；六条 AC 全部仍未勾，status/dependencies 不变，无实验执行或通过声明。旧“无充分大语料/可靠逐帧人工标签/旧flat签名/floors齐全才评分”和“任何 insufficient_evidence 都不能完成”不再是 approved pilot 的活动 required 条款。新版 experiment completion=必需实际执行和报告完备；pilotDecision=no_go 允许，inferentialStatus 不充分只关闭总体声明，不批准 deployment。未执行/缺臂仍不完成。保留以下旧 required 文本与 Existing Material Reuse 作审计，不把旧失败改成成功；严格默认仍检验旧证据要求。

### Superseded gating requirements — original text, not active checklist

旧 Proposal 准入原文：依赖 gap-continuous-target-frozen-corpus，传递消费协议与已批准 policy。未批准锁定质量预算、错 SHA、无独立 test 或样本不足均禁止任何候选评分和测试集评分，稳定 CAUSE 非零拒绝。本轮仅授权立案与范围，并未批准任何数值预算，worker 不得将创建请求当审批。只用 calibration 选择窗口、迟滞、hangover、多参考及有限缓存策略，记录全部参数后冻结；test 仅按锁版本做一次最终评估，不看 test 再反推阈值。训练、校准、测试严格区分。

旧完成语义原文：完整合规且支持量充分的 go/no_go 均可完成实验；insufficient_evidence 或 not_evaluable 不能完成，必须保留未满足 AC 并 park。

AC2 原文：`node --import tsx --test --test-name-pattern='admission-negative-controls' test/target-activity-gates.test.ts` 退出 0 且具名子测实际执行；实际 runner 对未批准 policy、阈值或模型 SHA 漂移、无独立 test、样本不足、缺必需模型/许可均非零且输出稳定 CAUSE，拒绝发生在评分前，正控通过。

AC3 原文：`node tools/experiments/continuous/run-activity-gates.mjs --manifest "$WESEP_CONTINUOUS_MANIFEST" --policy "$WESEP_CONTINUOUS_POLICY" --models "$WESEP_CONTINUOUS_MODELS" --private-out "$WESEP_PRIVATE_RESULTS" --out evidence/continuous/activity-gate-evaluation.json` 退出 0；在实际本地模型与充分冻结语料上完整运行 VAD 全保留/SV/diarization 三类必需臂，不能静默跳过，报告各场景、最差会话、CI、支持量和锁定身份，结论为充分证据的 go/no_go；缺失或 insufficient_evidence/not_evaluable 不满足此项。

AC4 原文：`node --import tsx --test --test-name-pattern='calibration-test-isolation' test/target-activity-gates.test.ts` 退出 0；具名测试核对实际运行收据：只用 calibration 调参，策略冻结早于 test，一次最终 test 评估绑定同一锁版本；重用 test 调参、同一 SV 冒充唯一真值及未锁访问均被非零拒绝。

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

## Evidence — 2026-12-31 partial implementation and refusal

本节记录本轮执行者及独立审计提供的已完成证据；此次 Provider ABI 操作只同步任务正文、勾选有证据的 AC1/AC6 并停泊 needs-human，不重新运行测试、推理、评分或 gates。以上活动及 superseded 契约全文、Touches、依赖与范围保持原样；活动六条 AC 的定义不改，仅 AC1 和 AC6 勾选，AC2/AC3/AC4/AC5 保持未勾。历史段落中“本次仅改正文/六条未勾”等是对应先前编辑动作的原文记录，本节记载本次独立更新，不据此改写合同或历史。

### Implementation boundary and dedicated red/green

- 隔离分支 `task/gap-target-activity-gate-calibration`；部分实现提交 `b769535`、`c92964e`。新增 `tools/experiments/continuous/activity-policy.mjs` 只实现纯单元策略机制；`tools/experiments/continuous/run-activity-gates.mjs` 只接入上游 corpus admission 和 fail-closed model admission。真实 inference adapters、calibration、heldout aggregation、rebuild 尚未实现或完成，不是只待打开一个开关。
- AC1 红先行：模块存在前，具名测试 `window-hysteresis-hangover-multireference-cache: activity policy exists` exit 1，断言 `short-window gate must implement hysteresis and hangover`。实现后用实际环境运行 `node --import tsx --test test/target-activity-gates.test.ts` exit 0，21 pass / 0 fail / 0 skip。覆盖窗口、hysteresis、hangover、多 reference、bounded cache、unknown、中文模型语言拒绝以及独立 ownership labels。
- 独立审计复跑专用测试 21/21，通过后仍发现 hangover overrun。主执行者复现新的具名 coarse-window 断言红：actual `[0,1]`，expected `[0,0.7]`；修复 clipping 后再跑 21/21 green。随后 reviewer 对 `c92964e` 直接检查 `tools/experiments/continuous/activity-policy.mjs:67` 及 `test/target-activity-gates.test.ts:27–28`，独立复跑 window-hysteresis filter，exit 0，1 pass / 0 fail，并共同确认 hangover 修复。该审计没有认证完整推理或实验完成，不主张任何实际模型质量。
- 精确 filter 命令 `node --import tsx --test --test-name-pattern='admission-negative-controls' test/target-activity-gates.test.ts` exit 0，16 pass / 0 skip；`node --import tsx --test --test-name-pattern='calibration-test-isolation|pilot-p95-and-budget' test/target-activity-gates.test.ts` exit 0，3 pass / 0 skip；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/target-activity-gates.test.ts` exit 0，1 pass。前两组绿色只证明单元机制/拒绝，不是所需的成功评分或真实评估收据；AC2 与 AC4 仍未满足，不能因 filter exit 0 勾选。
- AC6：实际四文件 committed delta 经审计，且 leak-injection negatives 通过；生产 src/npm 接口未改、无网络调用，公开报告不含 raw media、逐帧分数、embeddings、transcripts 或私有 paths。独立审计确认隐私/范围，不将隐私通过当成模型质量通过。

### Literal runner outcomes and actual environment

本轮实际环境绑定如下；models manifest 和 private-out 是准入输入/未来私有输出位置，不是已完成结果。

- `WESEP_APPROVED_PILOT_SPEC=/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/approved-pilot-spec.json`，沿用以上现行批准契约路径与摘要。
- `WESEP_CONTINUOUS_MANIFEST=/home/yale/.local/share/wesep-continuous-private/exploratory-pilot-final-20261231-cc4901/manifest.json`，为实际上游 frozen-pilot manifest。
- `WESEP_CONTINUOUS_MODELS=/home/yale/.local/share/wesep-continuous-private/activity-gate-calibration-20261231/models.json`。
- `WESEP_PRIVATE_RESULTS=/home/yale/.local/share/wesep-continuous-private/activity-gate-calibration-20261231`。

AC3 的原文 pilot runner 命令 `node tools/experiments/continuous/run-activity-gates.mjs --profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --manifest "$WESEP_CONTINUOUS_MANIFEST" --models "$WESEP_CONTINUOUS_MODELS" --private-out "$WESEP_PRIVATE_RESULTS" --out evidence/continuous/activity-gate-evaluation.json` 实际 exit 1，`CAUSE=activity-model-license-missing`。收据为 `corpusAdmitted=true`、`admitted=false`、`scoringStarted=false`、`finalHeldoutEvaluations=0`、`executedArms=[]`、`experimentStatus=not_evaluable`、`pilotDecision=not_evaluated`、`deploymentGo=false`。`evidence/continuous/activity-gate-evaluation.json` 仅为 refusal receipt，不是实验完成证据，也不是质量 no_go。

AC5 原文同命令加 `--rebuild` 实际 exit 1，`CAUSE=activity-rebuild-missing`；无 scoring fallback，没有真实 scores 或 policy lock 产出。随后重跑原始不带 `--rebuild` 的命令，将 canonical public report 恢复为缺模型权重许可的拒绝收据。AC3/AC5 均不满足；没有真实三臂评分、校准/冻结锁、一次最终 heldout 或可重建的评分结果。

### Byte-pinned local candidates and license provenance blocker

- VAD candidate `/data/home/yale/work/voice-vad-engines/silero/silero_vad.onnx`，整文件 SHA-256 `1a153a22f4509e292a94e67d6f9b85e8deb25b4988682b7e174c65279d8788e3`，size `2327524` bytes。
- SV/diarization candidate `/data/home/yale/work/personal-vad-validation/models/speaker-campplus/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx`，整文件 SHA-256 `53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b`，size `28281165` bytes。嵌入 metadata 为 Chinese-English、16kHz、192-D、3d-speaker、`iic/speech_campplus_sv_zh_en_16k-common_advanced`；本地模型名/hash 还见 `/data/home/yale/work/personal-vad-validation/scripts/finalize.py` 与 `/data/home/yale/work/personal-vad-validation/results/pvad-20261224-104717/manifest.json`。
- 已建立 byte-pinned local versions；immutable upstream/conversion revision 未记录。两个权重均未发现将授权与这些精确字节关联的 authoritative local model-weight license/model card。
- `/data/home/yale/work/voice-vad-engines/venv/lib/python3.12/site-packages/sherpa_onnx-1.13.8.dist-info/licenses/LICENSE` 为 runtime Apache-2.0，整文件 SHA-256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`；这是 runtime license，不是任何模型权重的授权证明。
- 只读资产调查覆盖定点 `voice-vad-engines`、`personal-vad-validation` 模型/adapter/results manifests、相关 `~/.local/share/wesep-*` provenance，以及对应 ModelScope/HF cache 名称；ModelScope 目录不存在，未找到相关 HF model cache。未下载、上传、新采集、付费或执行推理；未用 Personal VAD 替代中文不匹配问题。硬阻碍明确为模型权重 license provenance 缺失，不是泛泛样本不足，也不重复索要六项身份确认。

### Verification and integration limits

- 已报告的 `verify-run` exit 0 但 classification=`not-evaluated`、reason=`no-scoped-command-declared`，没有实际 verifier test；`verify-rerun` exit 0 但 state=`not-evaluated`、reason=`verify-state-missing`。没有运行 full suite，不能把这两次 exit 0 当完整验证通过。
- 当时 merge develop 已 up to date，检查时 `HEAD..develop=0`；这是当时读数，不是本次 ABI 写入后的祖先/同步保证。
- `registry --check` exit 1：known-sample `supervisor-bus-identity.sh` missing；pristine store 同样基线，非 quay-shaped root 没有 plugin/scripts universe。`--scan` 为 0 refs / 26 carriers / universe 0；`--check-delta` exit 3、not-evaluated，不是 pass。
- anti-drift 对已提交四个实际文件检查，均在五条 declared Touches 内，exit 0；主执行者将于本次任务同步后另行重跑。此次 ABI 操作不声称已执行该后续复验。

## Dark-axis

该轴仍暗,理由:本轮完整三臂离线实验与缓存复算已验证，未运行架构测量；实验complete/no_go不构成生产可靠性或架构轴读数。

## Needs-Human

原停车理由与下方 Blocker 留作历史。activity-engineering-revision-v2 已授权定点官方公开资源核验与必要获取，不再等待人重复提供既有 model/card 或确认六项素材；精确 weights 许可、历史 pins/转换链与实际 inference/calibration/锁/一次 heldout/rebuild 是续做工程范围。当前 status 保持 needs-human，恢复仅由主会话另行处理；AC2–AC5 未满足，原 refusal 不是质量 NoGo，不因文书更新自动勾选。

- 历史阻碍原因：Selected local Silero and CAM++ weight-specific license provenance is absent; provide authoritative local license/model-card evidence associating a grant with the exact byte identities (and upstream/conversion revision if available), or authorize a separately scoped acquisition. Current no-network/no-download boundary is unchanged. No approval or identity re-confirmation is requested. After evidence is supplied, executor must implement and verify actual inference/calibration/once-only-heldout/rebuild pipeline; do not simply reset ready and tick boxes. Do not claim quality no_go or complete for this refusal. Required AC2–AC5 remain unmet.

## Blocker

**2026-12-30T23:41:08.986Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 2/6，剩余未勾 4）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：c9df1a77-299c-4f2f-ba76-a3a306df0fd0

## Evidence — 2026-12-31 engineering continuation and partial baseline execution

本节为 append-only 续做记录，来源为协调者提供的执行结果与独立初审反馈；本次 ABI 记录者未重新运行测试、推理或审计。完整保留以上活动及历史正文，不改变 Proposal/Plan/六条 AC/DoD/Touches 定义或任何勾选，不改 AC-017 与依赖。AC1/AC6 历史两勾保持，AC2–AC5 未勾；本次按协调者明确请求将 ready 停泊 needs-human，不 done。下列当前进展更新历史 refusal 的执行范围，不把历史拒绝改写为成功。

### Commits and post-fix scoped verification

- 续用 worktree `/data/home/yale/work/wesep-js-worktrees/gap-target-activity-gate-calibration`，分支 `task/gap-target-activity-gate-calibration`；worktree 已重新 provision 并干净合并 develop，分支含 merge `4d7518c`。这不是对后续 develop 漂移或本次 ABI 提交祖先关系的保证。
- `npm run typecheck` 初次因 `test/target-activity-gates.test.ts:117` 的 literal `.mjs` import 报 TS7016；以 URL-based dynamic import 最小修复，提交 `209e7ec`。
- 提交 `3289ced` 包含五个已声明文件的 runner/policy/checker/test/public aggregate 实现；后续审计修复提交 `173dbf2`。不把这些代码提交或测试绿色等同于三臂实验完成。
- `173dbf2` 后真实输入环境下 `npm run typecheck` exit 0；`node --import tsx --test test/target-activity-gates.test.ts` exit 0，26/26 pass、0 skip。
- `node --import tsx --test --test-name-pattern='admission-negative-controls' test/target-activity-gates.test.ts` exit 0，18/18 pass、0 skip。
- `node --import tsx --test --test-name-pattern='calibration-test-isolation|pilot-p95-and-budget' test/target-activity-gates.test.ts` exit 0，4/4 pass、0 skip。
- `node --import tsx --test --test-name-pattern='scope-and-privacy' test/target-activity-gates.test.ts` exit 0，3/3 pass、0 skip。新增覆盖包括 bounded runtime-startup failure control、privateDirectory 拒绝每个 git-linked worktree root，以及下文两项审计缺陷的回归。
- 上述为最新 scoped 复跑；早期 21/22/24 tests 及 admission17/calibration3/privacy1 是阶段读数，不冒充最终计数。AC1/AC6 新复跑证据追加于此，不新增 tick；过滤测试 exit 0 不足以补齐 AC2/AC4 所需真实三臂正控。

### Official provenance investigation and precise affected-arm admission

- Silero 本地 `/data/home/yale/work/voice-vad-engines/silero/silero_vad.onnx`，SHA-256 `1a153a22f4509e292a94e67d6f9b85e8deb25b4988682b7e174c65279d8788e3`，与官方 v6.2 revision `bfdc0193023f121ea5b3cc7b176dbed570a68a59` 的直接 ONNX 字节一致。原始 MIT LICENSE 已核验，整文件 SHA-256 `2e63e9a38b6e8fc0c7bc37ce174caca1862870856c6daf5697cfb785e925520b`。不再沿用历史 Silero 许可缺失 stub 阻止独立 VAD 臂运行。
- 正确 CAM++ 为 Plan 指定的 `/data/home/yale/work/claudecodeui/models/speaker/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx`，SHA-256 `aa3cfc16963a10586a9393f5035d6d6b57e98d358b347f80c2a30bf4f00ceba2`；相同字节在 converter HF immutable revision `0743f301363dec56491a490f6d6cbc9d67f9a3bf` 可定位，introduction revision `8be2a75c9ed7a590538b268e46fbb65e1aa9d208`。历史 `53cab...` 仍仅作错误诊断历史，不作运行模型。
- ModelScope 原始 revision `8f015938038d619e4e94227f320c6c78e5321315` 的 card/API 有 Apache 声明，但调查未取得绑定该 weights 的原始 grant 文本：所查 `LICENSE` / `License.txt` 返回 404，API `LicenseLink` / `LicenseName` 为空。runtime/code grant 不代替 weights grant；声明与字节 provenance 已记录，不伪称已取得原始权重授权，也不将未确认扩大成权重被明确禁止的法律结论。
- 96 个 provenance 文件与 SHA 索引已复制到仓外私有位置，目录0700/文件0600；独立初审核验了96个 provenance hashes。私有 calibration/heldout/result SHA 检查与公开 partial report 绑定的 hashes 相符，相关文件0600。公开实际报告未发现音频、embedding 或 labels；私有原始/逐帧数据与路径索引不入仓。

### Actual environment and real partial execution

本轮执行使用下列路径；这是本轮运行定位，不改写上文批准摘要，不在未核验时将历史 `/home/yale/...` 拼写与本轮 `/data/home/yale/...` 静默等同。

- `WESEP_APPROVED_PILOT_SPEC=/data/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/approved-pilot-spec.json`
- `WESEP_CONTINUOUS_MANIFEST=/data/home/yale/.local/share/wesep-continuous-private/exploratory-pilot-final-20261231-cc4901/manifest.json`
- `WESEP_CONTINUOUS_MODELS=/data/home/yale/.local/share/wesep-continuous-private/activity-gate-engineering-20261231-b464ff/models.json`
- `WESEP_PRIVATE_RESULTS=/data/home/yale/.local/share/wesep-continuous-private/activity-gate-engineering-20261231-b464ff`

- 使用本地 CPU、sherpa-onnx1.13.8、1 thread。实际 VAD baseline 顺序为 calibration3 records（VADcalls3668、SVcalls0）→固定 lock/reservation→fixed heldout13 records 一次（VADcalls3794、SVcalls0）。独立初审确认真实 inference/calibration/heldout chronology，并重算全部13条 baseline scores/summaries。
- 正确 CAM++ 权重 grant 尚未确认，SV 与 diarization 被 affected-arm 拒绝，`CAUSE=activity-model-license-missing`；独立可运行 VAD 臂并未被整体拒绝。当前公开报告 schema@2，`executedArms=["vad-all"]`、整体 `experimentStatus=not_evaluable`、`pilotDecision=not_evaluated`、`deploymentGo=false`。
- 完整三臂口径 `finalHeldoutEvaluations=0`；局部 baseline 口径 `baselineHeldoutEvaluations=1`，SVcalls0。完整口径为0不表示从未访问 heldout，续做须保留 baseline 锁和访问历史，不重置计数、不看 heldout 调参、不无记录重跑已执行的 baseline heldout。
- baseline 聚合：target duration recall `0.9934676102340775`；falseKeepSecondsPerNonTargetActiveMinute `42.825278810408825`；false keep events/listeningHour `534.6534653465347`；exclusiveNonTargetSupport `16.14s`；listening support `121.2s`。baseline 局部决定为 no_go，误收时长/事件点估计超批准预算。局部 no_go 不等于完整三臂实验 complete/no_go，不由 overall recall 推断未在本节列出的分层预算通过，也不作总体或 production 可靠性声明。

### Independent initial audit, reproduced defects and cache-only correction

- 独立初审除上述 provenance/chronology/13条重算外，还确认实际 checker 对 incomplete 报告 exit 1；同时发现两项真实问题：severe-case inclusive-boundary 算法不一致导致21 cases对18 events，以及 nested public schema 可接受 labels 注入。不能因实际公开报告未泄露就抹去注入缺陷。
- 两项均以具名测试复现红（2/2失败），随后用一致 endpoint-addition arithmetic 与 recursive closed nested schemas 修复，最终修复提交 `173dbf2`，上述26/18/4/3 scoped 复跑全绿且无 skip。
- severe cases 从21更正为18，来自已有不可变 cached inference 的派生纠正，main metrics 与 kept intervals 不变。无新 inference/heldout call，无调参或 reference 变更。
- 原始 private score bytes 保留，原 SHA-256 `8c7cd48848992f7792db0552d0dee7b3dc65c473a59bf5516bf4ce6ea6865386`；更正 score SHA-256 `c34809d7813d9cb6c03ac1042e17b2d2d38dedcc30b1d33922e2313585b30df0`。`derived-event-correction.json` 绑定 historical/current producer hashes 及不变 inference/lock。原始 invocation code hash 故意保留历史身份，不声称始终与当前代码相同。
- 截至本次写入，独立 narrow post-fix follow-up 仍在运行，尚无通过结论。本节记录执行者复现/修复/复跑与已收到的初审事实，不冒充最终独立复核通过。

### Checker, rebuild and integration limitations

- 新 checker 已有实质实现；实际 `node tools/experiments/continuous/check-activity-gates.mjs --report evidence/continuous/activity-gate-evaluation.json` exit 1，`CAUSE=activity-report-incomplete`。缺 SV grant 下真实三臂正控尚不能执行，不将正确拒绝当成完整验收通过。
- 实际 pilot runner 加 `--rebuild` exit 1，`CAUSE=activity-rebuild-missing`；无 fallback/new inference，未覆盖 canonical partial-baseline report。上文 cache-only event correction 不等于本条 required successful rebuild 通过。完整 calibration/SV/真实 clustering+target match/成功 rebuild 路径仍未实际验证，AC2–AC5 保持未勾。
- 最终迭代 `verify-run` 与 `verify-rerun` 均 exit 0，但分别 classification/state=`not-evaluated`，reason=`no-scoped-command-declared` / `verify-state-missing`；不是 pass。`registry --check` exit1 为非 quay-shaped baseline 的 known-sample missing，`--check-delta` exit3、not-evaluated，不作绿色证据。
- anti-drift exit0，五个实际实现/测试/公开聚合文件均在 declared Touches 内。未运行 full suite 或 fan-in，不声称代码已落地或全套验证完成。本次 ABI 同步不执行新的实验、不请求云runtime、不部署、不改生产src/npm接口。

### Dark-axis continuation

该轴仍暗,理由:本轮已实际运行独立 VAD baseline 并做局部收据/指标核验，但未运行架构测量；SV与diarization仍因精确CAM++权重grant未确认而未执行，完整三臂实验未完成。上文旧暗轴说明保留为历史执行范围。

## Needs-Human

本节为本轮最新阻碍记录，替代历史“只需验证并勾选”作为续做依据；活动契约及所有AC定义/勾选保持不变。此次仅经 Provider ABI 追加证据并按 expectedStatus=ready 停泊 needs-human，不 done，不自动重派或绕过许可。

- 阻碍原因：已完成定点官方 provenance 调查并实际执行独立 VAD baseline，不能再以旧 missing-license stub、历史禁网文字或泛泛数据不足停车。当前精确缺口是 CAM++ 权重 `aa3cfc16963a10586a9393f5035d6d6b57e98d358b347f80c2a30bf4f00ceba2` 的权威原始 weights grant 仍未取得；immutable binary provenance 与 ModelScope card/API Apache 声明不代替该原文。需取得能关联精确权重/转换链的权威授权文本，或由有权方明确具备可核验授权且满足原中文SV/真实diarization契约的有效模型路径，不以风险接受、权限绕过、伪审批或放宽AC替代。独立VAD baseline仅为局部no_go，完整required三臂仍not_evaluable/not_evaluated、deploymentGo=false；许可补齐后仍须实际完成并验证SV、真实speaker clustering+target match、校准锁顺序、剩余required heldout、checker真实三臂正控和缓存rebuild。baseline已访问heldout一次，必须保留既有锁、私有分数及访问历史，不重置、不看heldout调参。AC2–AC5未满足，AC1/AC6历史两勾保持；最终独立post-fix follow-up尚未返回，不能声称通过。无需重复索要六项身份或同一pilot批准，不能只reset ready后勾选。

## Evidence — final independent narrow follow-up and exact private bindings

协调者已提供本轮最终独立 narrow follow-up 结果：两项初审问题均已修复，follow-up 范围内无剩余 material finding。此追加更新上文“follow-up pending”历史句，不扩展为完整实验或full-suite通过，也不改status、契约或AC勾选；实现仍为 `173dbf2`，无额外实现变更。

- Reviewer 验证18 severe cases=18 events；closed nested schema 接受实际报告，并在全部399个object locations拒绝label-key注入。独立从cached inference重算更正后的13条scores及summaries；correction receipt绑定original/corrected score与producer hashes，calibration/heldout inference hashes及lock不变，kept intervals深度相等。移除wrongPersonEvents及其count字段后，原/更正score文档深度相等。targeted4 tests green；checker仍exit1、`CAUSE=activity-report-incomplete`。Reviewer未运行新inference/downloads/task writes/full suite。本次ABI记录者只同步已提供的审计结论。
- 私有根 `/data/home/yale/.local/share/wesep-continuous-private/activity-gate-engineering-20261231-b464ff` 下 `provenance-index.json` SHA-256=`9f6b2bffe5d0815d20c8a29d1294b735f77d24df7a60b7c1f575ca3b952a5c4a`（96文件hash+0600已复核），`models.json` SHA-256=`05e3bf743d7af4f2ae8681dc11ed0128e7624ceb7fd6dc408d7fda9413c5f137`；correction receipt SHA-256=`7f21ddc5566f7240253f80dc178b9958b5b3b8b0692d6bc087d10175ed6c18ee`。
- 仅approved spec这一对路径别名已证明同一realpath：`/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/approved-pilot-spec.json` 与 `/data/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/approved-pilot-spec.json`，两者整文件SHA-256均为`41e0aa1dbc3300b0d3ef0a32899969b6ea645a8ca5bb47a7fd5367db1fdb9be0`。不作其他alias路径的概括性声明。协调者最后检查worktree HEAD=`173dbf2`、clean、无unmerged paths，develop `a4a34dd`为ancestor；这是ABI写入前的最后检查，不证明本次任务提交已进入该分支。

## Needs-Human

- 阻碍原因：最终独立narrow follow-up已确认两项修复，审计pending不再是当前阻碍；仍缺正确CAM++ `aa3cfc16963a10586a9393f5035d6d6b57e98d358b347f80c2a30bf4f00ceba2` 精确weights的权威原始grant，需取得该授权或明确符合原契约且可核验授权的有效模型路径，不绕过许可、不弱化AC。baseline已访问heldout一次，保留锁和访问历史；完整三臂与成功rebuild仍未验证、整体not_evaluable，AC2–AC5保持未勾，status保持needs-human，其他契约与两项历史tick不变。

## Human Decision — weights-license evidence standard (2026-12-31)

用户在被问及 CAM++ `aa3cfc…` 许可证据应如何收口时，明确选择「认可发布方逐模型声明」。以下为该决定的可核验记录与执行边界；它是本任务许可准入的定义来源，不是新的 AC，也不解除任何其他模型/权重的各自核对。

证据形态（全部逐字记录，不得改写为更强的声明）：

- 发布方逐模型许可声明：ModelScope 模型 id `iic/speech_campplus_sv_zh_en_16k-common_advanced`，API `https://modelscope.cn/api/v1/models/iic/speech_campplus_sv_zh_en_16k-common_advanced` 返回 `License: "Apache License 2.0"`；同响应 `LicenseName` 与 `LicenseLink` 均为空字符串，`model_revision=v1.0.0`、`Revision=master`、`LastUpdatedTime=1719208861`。2026-12-31 两次独立读取（浏览器渲染 + 直接 curl）结果一致。
- 上游项目许可原文：`https://raw.githubusercontent.com/modelscope/3D-Speaker/main/LICENSE`，Apache License Version 2.0，11357 bytes，整文件 SHA-256 `c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4`。
- 权重字节与转换链：`aa3cfc16963a10586a9393f5035d6d6b57e98d358b347f80c2a30bf4f00ceba2`，28281164 bytes；introduction revision `8be2a75c9ed7a590538b268e46fbb65e1aa9d208`、converter HF revision `0743f301363dec56491a490f6d6cbc9d67f9a3bf`。
- 必须同时记录的事实：该模型仓在该 revision **没有独立 LICENSE 文件**（历史调查中 `LICENSE`/`License.txt` 均 404）。报告与 `models.json` 的 reason 字段不得删去这一事实，也不得写成「取得独立授权函」或「仓库内含 LICENSE」。

准入含义：

- 上述组合（逐模型许可声明 + 上游仓库 Apache-2.0 原文 + 精确字节/转换链 identity）在本 pilot 内构成 CAM++ 权重 `aa3cfc…` 的**已核验权重许可**，`models.json` 的 `sv.license.status` 可由 `missing` 更新为 `verified`，同时保留 `declaration`、`source`、`upstreamRevision`、`artifactRevision` 与 `no-standalone-license-file` 这一 caveat。
- 本决定只覆盖这一个精确字节与这一个模型 id。其他模型/权重（含 WeSep、USEF、Laura、Silero 之外的任何替代）仍各自核对，不得援引本决定；若发现发布方声明与实际字节归属或转换方引入的条款不一致，仍须停止并报告，不得以「已决定」压过新事实。
- 使用边界不变：本地研究、不再分发、不商用、不对外发布；若将来要分发或商用，须按当时条款重新评估。

执行要求（在原有 AC 不变的前提下）：

- 更新 `models.json` 后，实际运行 SV 与真实 speaker clustering + target match 两臂；baseline 已在同一冻结锁下访问 heldout 一次，必须保留该锁、私有分数与访问历史，不重置计数、不看 heldout 调参；三个臂在同一锁下评估，报告分臂写明访问次序。
- 完成后 checker 必须由 `activity-report-incomplete` 转为真实三臂正控 exit 0，`--rebuild` 必须从缓存成功重建；AC2–AC5 仍须各自证据，本决定不勾选任何 AC、不解除 post-fix 独立复核要求、不改变 AC-017 与依赖。
- 若 SV 或 diarization 臂实测不过批准预算，按原契约记 pilotDecision=no_go，不得因本许可决定而调阈值或降门。

## ApprovalChangeLog

- 2026-12-31 / license-standard-publisher-declaration：用户以选择项形式明确批准「认可发布方逐模型声明」作为 CAM++ `aa3cfc…` 的权重许可证据标准（见上节）。本轮只经 ABI 追加该决定，不改 Proposal/Plan/六条 AC/DoD/Touches、不改 AC-017 与依赖、不勾 AC、不 done；随后由主会话另行 recover 重发。此前 Needs-Human 中「需取得绑定精确字节的权威原始 grant 文本」由本决定收口为可满足形态；其余阻碍（SV/diarization 未执行、checker/rebuild 未通过、post-fix 复核）仍然成立，不因本决定自动满足。

## Evidence — 2026-12-31 publisher-standard implementation and shared-lock continuation boundary

This continuation implements the current Human Decision license standard, not the superseded original-grant-only premise. Worktree reused/reprovisioned at /data/home/yale/work/wesep-js-worktrees/gap-target-activity-gate-calibration, implementation commit 95a4d9e; develop5f52be7 merged without conflict in370b3d4. No redo of prior implementation, new inference, network fetch, full suite, fan-in, production deployment or public API/npm change.

- Exact real CAM++ aa3cfc... and Silero1a153... bytes rehashed. run-activity-gates now admits only exact CAM++ weight identity/languages plus pinned publisher API snapshot aa291d6795a220479d3291d531d58be6cf31342dcecc85df68a5ba59450fd134, upstream Apache original c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4 and task-approved upstream/artifact/conversion revisions. Model/runtime substitution, declaration drift, different model, conversion drift, missing caveat and false standalone grant reject. Actual registry updated to verified under approved standard, reason=no-standalone-license-file and local-research/no-redistribution/no-commercial/no-publication restriction retained. Source files stay private/offline, not downloaded anew.
- Private root /data/home/yale/.local/share/wesep-continuous-private/activity-gate-engineering-20261231-b464ff: models.json SHA=bcd80b8d55a4bf8b6b50df9841a15e74d226acfa7455a06d8644f65ad218ad57. Exact original registry SHA05e3bf743d7af4f2ae8681dc11ed0128e7624ceb7fd6dc408d7fda9413c5f137 preserved as models-before-publisher-declaration-05e3bf743d7af4f2ae8681dc11ed0128e7624ceb7fd6dc408d7fda9413c5f137.json, both0600. No partial inference/lock/reservation/score bytes modified by this continuation.
- complete/refusal public reports and closed schema disclose licenseEvidenceStandards.sv including no-standalone-license-file. Canonical historical partial report changed only by addition of this standards disclosure: every original field/metric remains unchanged, including historical missing-license cause; that cause describes the old baseline attempt, not current admission. It is still not a complete experiment.
- Red-first publisher named test initially exit1 (actual admitted=[vad], expected=[vad,sv]); after fix7/7 green. Report-caveat regression initially exit1 missing disclosure, fixed. Continuation regression initially exit1 (old generic activity-run-exists versus expected precise cause), fixed. Final actual-environment dedicated tests33/33, admission filter25/25, calibration-test-isolation|pilot-p95-and-budget4/4, scope-and-privacy3/3, zero skips; npm run typecheck exit0. Adjacent contract/pilot regressions47pass/3skip; real fixed-approval/refusal filter separately16/16 with actual paths. These tests do not supply absent three-arm/checker positive control, so AC2–AC5 stay unchecked.
- Actual --admission-only now exit0 admitted=true, corpusAdmitted=true, scoringStarted=false. Actual continuation using same frozen inputs/cache but omitting --out to preserve original report exits1 CAUSE=activity-continuation-lock-incomplete, before any inference/artifact writes. Actual --rebuild (also no --out) exit1 CAUSE=activity-rebuild-missing; checker canonical report exit1 CAUSE=activity-report-incomplete. No successful AC3/AC5 run claimed; historical baseline18 severe events/metrics unchanged.
- Concrete protocol gap: existing partial-vad-lock.json has only bindings/policy/conventions/createdAt, fixes VAD window0.5 threshold0 hysteresis0 hangover0, has no full selected SV/diarization payload, policySha256 or calibrationSha256. Its reservation binds that original baseline lock; assertLock rejects it with activity-lock-drift. Thus evidence proves a baseline-only pre-heldout lock, not a common selected three-arm strategy frozen before baseline heldout. The runner now refuses to relabel/rewrite this evidence. A superficial full-shape partial lock still cannot resume (activity-run-exists); guard grants no new execution authority. Passing license admission cannot create the missing historical order.
- Independent read-only audit already confirmed partial-only experiment, no full required artifacts, exact baseline recomputation. Follow-up reviewed approved publisher-standard delta: named7/7 passed; no concrete substitution bypass. Final narrow follow-up independently ran publisher+partial+scope11/11, actual-admission controls15/15, actual --admission-only0; no new blocking issue. It confirmed disclosure caveat and nested private-path mutations rejected with activity-public-payload, guard refuses before inference/writes, registry/original0600 and partial-* snapshots byte-identical; removing new public disclosure restores all historical report fields. Audit did no inference/network/cache/task writes/full suite. This is narrow admission/lock/privacy evidence, not completion.
- Iterative verify-run and verify-rerun process exits0 but classification/state not-evaluated (no-scoped-command-declared / verify-state-missing); not green evidence. Registry --check exit1 missing known-sample carrier in non-quay-shaped baseline; --scan0refs/universe0, --check-delta3 not-evaluated. Anti-drift initial5 actual implementation files within6 Touches passed; final rerun will follow ABI synchronization. No full-suite/fan-in claim.

该轴仍暗,理由:本轮验证许可准入、已有baseline锁与隐私边界，未运行架构测量；SV/diarization与完整三臂实验尚未执行，不能以准入成功代替完成。

## Needs-Human

Current blocker is experimental-protocol adjudication, NOT missing CAM++ license evidence, model bytes, six-source identity approval, insufficient sample floors, or audit pending. The approved publisher standard now admits both actual models. The already-exposed baseline has only a VAD-specific historical lock, whereas current task requires all three arms under one common pre-heldout strategy lock; this cannot be created retroactively. Task author must explicitly decide whether to permit a disclosed linked-lock comparison reusing the immutable baseline and selecting/freezing remaining SV/diarization strategy using calibration only, or define another valid evaluation protocol preserving all prior access history. Executor has not authorized either protocol or altered AC/DoD, does not reset counters, does not rerun baseline, and does not use heldout to choose parameters/reference. No new inference until that decision. AC1/AC6 historical ticks retained, AC2–AC5 unmet, overall not_evaluable/not_evaluated and deploymentGo=false. Park needs-human, not done; license paperwork/admission alone must not trigger reset-and-tick.

## Human Decision — two-access heldout protocol (2026-12-31)

执行者正确停在了「历史 baseline 只有 VAD-only 锁、无法事后伪装成三臂共同锁」这一点。用户在被问及如何收口时明确选择「新根三臂重跑 + 披露两次访问」。以下为该裁定的完整内容，它是本任务评估协议的定义来源，不是新的 AC，也不放宽任何预算或覆盖要求。

裁定：

- 允许在一个**新的私有输出根**（新的 `--private-out`，例如 `activity-gate-three-arm-20261231-<runid>`）执行完整三臂流程：calibration（含 SV）→ `selectPolicy` 在 calibration 上选 window/threshold/hangover → 写 `policy-lock` → 写 heldout reservation → **一次** heldout → 三臂评分。历史根保持只读，不重置计数、不改写任何 `partial-*` 字节。
- 参数只允许由 calibration 选出。VAD 参数若与历史 `partial-vad-lock.json` 不同，必须写明来源；不得用 heldout 结果反推任何窗口、阈值、迟滞、hangover、参考或合成选择。
- heldout 访问事实必须如实披露为**两次**：T1 = 历史 baseline-only（锁 L1，已发生在先）；T2 = 本次三臂（锁 L2）。报告、`docs/experiments` 与任务 Evidence 都不得声称「heldout 只被读过一次」「untouched blind test」或「单一 pre-heldout 共同锁」。T2 的 `policy-lock.json` 必须先于 T2 的首次 heldout 模型调用落盘。
- T2 的 baseline 数值必须与 T1 的 `partial-vad-result.json` 对账：逐指标记录 T1/T2 与差值。若出现非确定性漂移，记录漂移与原因并在报告局限中说明；**不得静默用 T2 覆盖 T1**，也不得为了让两侧一致而调参或改实现。
- 覆盖 canonical 公开报告之前，先把当前 `evidence/continuous/activity-gate-evaluation.json` 的原始字节复制到私有根留档（git 历史之外的第二份），文件名带其 SHA-256。公开报告为闭集 schema，T1↔T2 对账不进 JSON 字段，写进任务 Evidence 与文档。
- 本裁定只解决「评估顺序如何诚实可复核」，不改变 AC/DoD、不改变预算、不允许因许可或准入通过而勾选任何 AC；checker 真实三臂正控与 `--rebuild` 成功重建仍是必需证据。实测不过预算即按原契约记 `pilotDecision=no_go`。

## ApprovalChangeLog

- 2026-12-31 / two-access-heldout-protocol：用户以选择项形式明确批准「新根三臂重跑 + 披露两次访问」（见上节），并同时决定候选任务暂缓。本轮只经 ABI 追加该裁定，不改 Proposal/Plan/六条 AC/DoD/Touches、不改 AC-017 与依赖、不勾 AC、不 done；随后由主会话另行 recover 重发。此前 Needs-Human 要求的「历史共同锁顺序」由本裁定替换为可执行的两次访问口径；其余阻碍（SV/diarization 未执行、checker/rebuild 未通过）仍然成立。

## Evidence — 2026-12-31 final three-arm T2 execution, rebuild and independent audit

本节记录协调者提供的实际执行、测试与新独立审计证据；ABI记录者读取了当前任务与已提交文档，仅同步正文及有证据的AC2–AC5勾选，保留AC1/AC6勾选。未自行重跑推理、测试、rebuild、审计或full suite。本次不改status（保持ready）、goal_ac=AC-017、depends_on、AC/DoD措辞或Touches，不执行生命周期转换。以上所有历史停车、拒绝、partial结果和阶段测试原文保留；历史common-lock停车已由two-access Human Decision替代，本节不新增needs-human阻碍，也不把原失败追认成成功。

### Artifact bindings and execution boundary

- 继续使用worktree `/data/home/yale/work/wesep-js-worktrees/gap-target-activity-gate-calibration`。协调者报告提交 `a1f4044` 包含本轮test/report/docs，文档为 `docs/experiments/target-activity-gate-calibration.md`；其Touches声明由 `7f59d4b` 添加并已同步合并。此处不宣称本次ABI提交已进入worktree或已经fan-in。
- canonical公开 `evidence/continuous/activity-gate-evaluation.json` 整文件SHA-256=`aec327cab678a0962b4c530c214cc39f273aef90634420bdcaf934d229638e44`；执行及cache-rebuild的相同stable SHA-256=`d6837578cc6668ae0eeb55fba8bb806e9b8fbf7bd0e3d126d111338a6962d532`。稳定指标与易变执行模式/计时分层，不把整文件与stable摘要混为同一摘要。
- T2新私有根及 `WESEP_PRIVATE_RESULTS`：`/data/home/yale/.local/share/wesep-continuous-private/activity-gate-three-arm-20261231-44f4d19`，目录0700、文件0600。所有私有音频、embedding、逐帧分数、标签、输入路径索引与推理收据留仓外。
- `WESEP_APPROVED_PILOT_SPEC=/data/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/approved-pilot-spec.json`；`WESEP_CONTINUOUS_MANIFEST=/data/home/yale/.local/share/wesep-continuous-private/exploratory-pilot-final-20261231-cc4901/manifest.json`；`WESEP_CONTINUOUS_MODELS=/data/home/yale/.local/share/wesep-continuous-private/activity-gate-engineering-20261231-b464ff/models.json`。既有exact approval与模型身份继续绑定，CAM++按已批准publisher标准准入并保留no-standalone-license-file caveat，不冒充独立授权函或独立weights LICENSE。
- 在任何canonical覆盖之前，原始T1公开报告已完整复制到T2根 `T1-public-report-9a89fc1ba0edc19de632fb1e2d04b7c7f61350045bafe15cd440f116e0fa3029.json`，0600，字节SHA匹配文件名。`T1-readonly-snapshot.json` 绑定历史根 `/data/home/yale/.local/share/wesep-continuous-private/activity-gate-engineering-20261231-b464ff` 内六个原始partial工件（两份inference、invocation、lock、reservation、scored result），独立审计复核六份hash未变。
- 真实required arms=`vad-all/sv/diarization`全部执行；整体experimentStatus=complete，各臂与整体pilotDecision=no_go，inferentialStatus=insufficient_evidence，deploymentGo=false。完整运行与质量失败分别记录，不能从complete推出生产可靠性。

### Per-AC evidence

- AC1：保留原始策略模块及hangover具名红绿历史。本轮T2前新增具名 `actual complete three-arm checker positive is not a refusal-only test` 在T1上真实exit1、activity-report-incomplete；T2完成后完整 `node --import tsx --test test/target-activity-gates.test.ts` exit0、49/49 pass、0 skip，`npm run typecheck` exit0。
- AC2：真实环境exact admission-negative-controls filter exit0、37/37 pass、0 skip。实际corpus+model admission正控通过；publisher license controls与legacy严格拒绝保留；新测试实际调用checker，完整三臂正控通过，缺臂、only-refusal、missing cache负控非零拒绝。旧T1 continuation仍拒绝并保持partial工件不变，不用env绕过准入。
- AC3：以上真实环境下字面AC3 pilot runner exit0；紧随其后的实际checker exit0（execution模式），不是fixture/only-refusal或仅字段存在。真实heldout13 records、56 clusters、567 assigned activity bins、22 target-matched clusters，经新独立审计复核。报告包含批准预算、分场景、最差组、实际支持量、适用CI局限与逐例severe wrong-person events；预算失败如实no_go。
- AC4：字面calibration-test-isolation|pilot-p95-and-budget filter exit0、19/19 pass、0 skip；真实三臂锁正控通过。复制真实cache并重新绑定hash后，semantic lock、chronology、clustering、score、reference与public metric篡改均被拒绝，不仅测试未更新hash的表面完整性。只在calibration选策略，source1 calibration/source3 primary/source4 sensitivity及heldout组保持既定划分；不增加unknown或SI-SDRi hard gate。评估顺序按已批准T1+T2裁定，不声称lifetime-once。
- AC5：字面AC5 `--rebuild` exit0，之后checker exit0（cache-rebuild模式），stable SHA与execution一致。全部七份冻结T2工件字节未变，无新inference、无heldout重评分。真实cache-only rebuild与missing/corrupt scores、scope/selection/锁漂移负控通过。独立审计另行实际执行CLI rebuild（不带--out）exit0。
- AC6：字面scope-and-privacy filter exit0、3/3 pass、0 skip；闭集公开schema与泄露注入负控、所有git-linked worktree输出排除仍通过。新独立文档复核未见material privacy finding；无cloud/network/audio upload/production/src/npm变更。此次Evidence内私有定位属于任务执行绑定，不将原始逐帧产物或私有输入路径索引放入公开JSON/文档。

### Disclosed T1/T2 chronology and calibration-only policy

历史有两次heldout访问：T1=baseline-only/L1，T2=授权新根full-three-arm/L2。T2的finalHeldoutEvaluations=1仅为T2内计数，不是lifetime计数；不声称untouched blindtest、历史单一共同锁或T1已有SV锁。

- L1 canonical-object digest=`38857a1d763787812a081b077eba9ff8744c59945a02d030e4d4e05efd22cd84`，原VAD策略window0.5/threshold0/hysteresis0/hangover0，无selected SV payload。
- L2 canonical-object digest=`11f2344997a8e5885d8eebaaf481bd1a99ac891dd3f8491d7011b1a23f2a89c9`，calibration选择window1.5/threshold0.3/hysteresis0.05/hangover0.2。VAD本身仍threshold0/hysteresis0/hangover0、同一固定detector，不用SV窗口扩展VAD bins。window元数据从0.5到1.5仅使offline availability/return-delay约定增加1s，不是实测流式延迟或为对账强行调参。
- 本地sherpa-onnx1.13.8、CPU、1 inference thread；calibration3 records（VADcalls3668/SVcalls2255），heldout13 records（VADcalls3794/SVcalls567），embedding cache limit128、recorded hits0。真实192-D normalized embeddings、per-record greedy cosine centroids threshold0.65、enrollment target match；不是overlap detector。

| Boundary | Recorded value |
| --- | --- |
| admitted | 1798710562005 |
| calibrationFinishedNs | 1798710588436100062 |
| locked | 1798710589309 |
| heldoutReserved | 1798710589316 |
| heldoutStartedNs | 1798710589400461334 |
| heldoutFinishedNs | 1798710599803958371 |
| scored | 1798710599962 |

上述wall边界单位ms，model边界单位ns。calibration完成早于L2写盘，L2与reservation早于T2首次heldout模型调用。checker从实际私有工件重算selection、identity match、clustering、scores与报告并校验顺序。独立审计指出闭集JSON单独不表达lifetime上下文，此处与已提交文档明确两次访问，正是Human Decision要求的分层披露，不扩展JSON schema。

### Approved budget table and limitations

以下表格从已读取的 `docs/experiments/target-activity-gate-calibration.md` 复用；新独立follow-up已核对全部21个预算数值单元。rates为playback分母，不是独立source小时或总体保证。

| Metric | Approved limit | VAD-all | SV | Diarization |
| --- | --- | --- | --- | --- |
| falseKeepSecondsPerNonTargetActiveMinute | ≤ 0.5 | 42.825278810408825 (fail) | 19.405204460966527 (fail) | 21.933085501858717 (fail) |
| falseKeepEventsPerListeningHour | ≤ 6 | 534.6534653465347 (fail) | 297.029702970297 (fail) | 297.029702970297 (fail) |
| targetDurationRecall | ≥ 0.9 | 0.9934676102340775 (pass) | 0.958628198149157 (pass) | 0.9384866630375618 (pass) |
| targetDurationRecallP0 | ≥ 0.95 | 1 (pass) | 1 (pass) | 1 (pass) |
| targetDurationRecallP3 | ≥ 0.85 | 1 (pass) | 0.8615702479338858 (pass) | 0.7851239669421491 (fail) |
| p95OnsetCutSeconds | ≤ 0.25 | 0 (pass) | 0.06000000000000005 (pass) | 0.08000000000000007 (pass) |
| p95OffsetCutSeconds | ≤ 0.3 | 0 (pass) | 0.2799999999999998 (pass) | 0.3799999999999999 (fail) |
| Severe wrong-person events | individually retained | 18 | 10 | 10 |

Actual heldout listening support=121.2s、target-active=36.74s、exclusive non-target-active=16.14s。frozen corpus7 sources、6 known source components、70.8 source seconds；enrollment/calibration/heldout record counts=2/3/13，重复与synthetic playback不增加独立支持。natural environment/overlap缺证据仍unverified。JSON保留natural/synthetic strata、SNR -5/0/5/10、worst groups、primary/sensitivity、rejection/return/unknown与severe个案。CI=null并有too-few-independent-components原因，粗工具辅助energy/ownership标签不是人工逐帧真值；source processing/辅助身份distinctness假设继续披露。SI-SDRi=null，不将活动保留冒充clean extraction。

### Full 73-row T1–T2 baseline reconciliation

以下从已读取文档逐值复用。retained intervals及所有metric/support/denominator读数完全相同，无非确定性指标漂移，也没有为强行一致而改参。只有offline availability与return-delay元数据因calibration选出的window约定增加1s；null保持null，units/conventions不变，event identifiers与severe labels匹配。新独立follow-up核对全部73行，无material numeric finding。

| Numeric field | T1 | T2 | T2 − T1 |
| --- | --- | --- | --- |
| metrics.conventions.mergeGapSeconds | 0.2 | 0.2 | 0 |
| metrics.conventions.quantile.p | 0.95 | 0.95 | 0 |
| metrics.p95OnsetCutSeconds | 0 | 0 | 0 |
| metrics.p95OffsetCutSeconds | 0 | 0 | 0 |
| metrics.targetDurationRecall | 0.9934676102340775 | 0.9934676102340775 | 0 |
| metrics.targetDurationRecallP0 | 1 | 1 | 0 |
| metrics.targetDurationRecallP3 | 1 | 1 | 0 |
| metrics.falseKeepSecondsPerNonTargetActiveMinute | 42.825278810408825 | 42.825278810408825 | 0 |
| metrics.falseKeepEventsPerListeningHour | 534.6534653465347 | 534.6534653465347 | 0 |
| metrics.unknownSeconds | 1.5 | 1.5 | 0 |
| metrics.unknownRate | 0.012376237623762375 | 0.012376237623762375 | 0 |
| metrics.wrongPersonEvents.0.falseKeepSeconds | 1.299999999999999 | 1.299999999999999 | 0 |
| metrics.wrongPersonEvents.1.falseKeepSeconds | 0.3000000000000007 | 0.3000000000000007 | 0 |
| metrics.wrongPersonEvents.2.falseKeepSeconds | 2.4200000000000004 | 2.4200000000000004 | 0 |
| metrics.wrongPersonEvents.3.falseKeepSeconds | 0.15999999999999992 | 0.15999999999999992 | 0 |
| metrics.wrongPersonEvents.4.falseKeepSeconds | 0.020000000000000018 | 0.020000000000000018 | 0 |
| metrics.wrongPersonEvents.5.falseKeepSeconds | 0.15999999999999992 | 0.15999999999999992 | 0 |
| metrics.wrongPersonEvents.6.falseKeepSeconds | 0.020000000000000018 | 0.020000000000000018 | 0 |
| metrics.wrongPersonEvents.7.falseKeepSeconds | 0.15999999999999992 | 0.15999999999999992 | 0 |
| metrics.wrongPersonEvents.8.falseKeepSeconds | 0.020000000000000018 | 0.020000000000000018 | 0 |
| metrics.wrongPersonEvents.9.falseKeepSeconds | 0.15999999999999992 | 0.15999999999999992 | 0 |
| metrics.wrongPersonEvents.10.falseKeepSeconds | 0.020000000000000018 | 0.020000000000000018 | 0 |
| metrics.wrongPersonEvents.11.falseKeepSeconds | 2.56 | 2.56 | 0 |
| metrics.wrongPersonEvents.12.falseKeepSeconds | 0.3800000000000001 | 0.3800000000000001 | 0 |
| metrics.wrongPersonEvents.13.falseKeepSeconds | 1.379999999999999 | 1.379999999999999 | 0 |
| metrics.wrongPersonEvents.14.falseKeepSeconds | 0.34000000000000075 | 0.34000000000000075 | 0 |
| metrics.wrongPersonEvents.15.falseKeepSeconds | 0.5200000000000014 | 0.5200000000000014 | 0 |
| metrics.wrongPersonEvents.16.falseKeepSeconds | 1.299999999999999 | 1.299999999999999 | 0 |
| metrics.wrongPersonEvents.17.falseKeepSeconds | 0.3000000000000007 | 0.3000000000000007 | 0 |
| metrics.counts.onsetCutSamples | 44 | 44 | 0 |
| metrics.counts.offsetCutSamples | 44 | 44 | 0 |
| metrics.counts.falseKeepEvents | 18 | 18 | 0 |
| metrics.counts.wrongPersonEvents | 18 | 18 | 0 |
| metrics.support.listeningSeconds | 121.2 | 121.2 | 0 |
| metrics.support.targetSeconds | 36.74000000000004 | 36.74000000000004 | 0 |
| metrics.support.targetKeptSeconds | 36.50000000000004 | 36.50000000000004 | 0 |
| metrics.support.p0TargetSeconds | 9.019999999999996 | 9.019999999999996 | 0 |
| metrics.support.p0TargetKeptSeconds | 9.019999999999996 | 9.019999999999996 | 0 |
| metrics.support.p3TargetSeconds | 9.679999999999978 | 9.679999999999978 | 0 |
| metrics.support.p3TargetKeptSeconds | 9.679999999999978 | 9.679999999999978 | 0 |
| metrics.support.nonTargetActiveSeconds | 20.059999999999985 | 20.059999999999985 | 0 |
| metrics.support.targetNonTargetOverlapSeconds | 3.9199999999999307 | 3.9199999999999307 | 0 |
| metrics.support.nonTargetExclusiveActiveSeconds | 16.140000000000054 | 16.140000000000054 | 0 |
| metrics.support.keptSeconds | 56.69999999999998 | 56.69999999999998 | 0 |
| metrics.support.falseKeepSeconds | 11.520000000000012 | 11.520000000000012 | 0 |
| metrics.support.unknownSeconds | 1.5 | 1.5 | 0 |
| metrics.denominators.p95OnsetCutSeconds | 44 | 44 | 0 |
| metrics.denominators.p95OffsetCutSeconds | 44 | 44 | 0 |
| metrics.denominators.targetDurationRecall | 36.74000000000004 | 36.74000000000004 | 0 |
| metrics.denominators.targetDurationRecallP0 | 9.019999999999996 | 9.019999999999996 | 0 |
| metrics.denominators.targetDurationRecallP3 | 9.679999999999978 | 9.679999999999978 | 0 |
| metrics.denominators.falseKeepNonTargetActiveMinutes | 0.2690000000000009 | 0.2690000000000009 | 0 |
| metrics.denominators.falseKeepListeningHours | 0.033666666666666664 | 0.033666666666666664 | 0 |
| metrics.denominators.unknownRateSeconds | 121.2 | 121.2 | 0 |
| budgetReadings.0.limit | 0.5 | 0.5 | 0 |
| budgetReadings.0.value | 42.825278810408825 | 42.825278810408825 | 0 |
| budgetReadings.1.limit | 6 | 6 | 0 |
| budgetReadings.1.value | 534.6534653465347 | 534.6534653465347 | 0 |
| budgetReadings.2.limit | 0.9 | 0.9 | 0 |
| budgetReadings.2.value | 0.9934676102340775 | 0.9934676102340775 | 0 |
| budgetReadings.3.limit | 0.95 | 0.95 | 0 |
| budgetReadings.3.value | 1 | 1 | 0 |
| budgetReadings.4.limit | 0.85 | 0.85 | 0 |
| budgetReadings.4.value | 1 | 1 | 0 |
| budgetReadings.5.limit | 0.25 | 0.25 | 0 |
| budgetReadings.5.value | 0 | 0 | 0 |
| budgetReadings.6.limit | 0.3 | 0.3 | 0 |
| budgetReadings.6.value | 0 | 0 | 0 |
| rejectionRate | 0.5321782178217823 | 0.5321782178217823 | 0 |
| returnSupport | 1 | 1 | 0 |
| returnMisses | 0 | 0 | 0 |
| returnDelaySeconds.0 | 0.5 | 1.5 | 1 |
| offlineAvailabilityDelaySeconds | 0.5 | 1.5 | 1 |

### Fresh independent audit and integration limits

- 新独立审计实际执行checker exit0、CLI rebuild exit0（无--out）、20个scoped real-cache tests green；复核全部七份T2 hash、六份T1原始hash、13 records/56 clusters/567 assigned activity bins/22 target-matched clusters、chronology及permissions。该审计不是独立重跑49条完整测试或full suite，不能扩大认证范围。
- 独立follow-up复核文档全部21个预算cells与73行T1/T2 reconciliation，无material numeric/privacy findings。JSON单独缺lifetime上下文的问题按批准closed JSON + explicit docs/task Evidence解决，不扩schema、不隐瞒T1。
- verification-run/rerun分别no-scoped-command-declared/verify-state-missing、not-evaluated，不作pass。registry required --check exit1，非quay-shaped root缺known sample；--scan refs0/universe0，--check-delta exit3 not-evaluated，均不冒充绿色。
- post-commit anti-drift exit0：六个实际实现/测试/report/docs文件在七条Touches内。worker未运行full suite/fan-in；无cloud/network/audio upload/production/src/npm变更。本次ABI同步后协调者将另行merge/anti-drift复跑，此处不预先声称该后续复验已完成。
