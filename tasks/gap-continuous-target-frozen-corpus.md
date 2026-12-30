---
id: gap-continuous-target-frozen-corpus
title: 冻结中文持续输入校准集与独立测试集
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-continuous-target-eval-contract
---
## Proposal

以 continuous-exploratory-pilot-v1 交付现有授权本地素材的探索性 pilot 冻结语料、标签/来源审计及下游共享契约。依赖 gap-continuous-target-eval-contract，但不修改该已 done 协议任务、canonical proposal、legacy strict 默认或 continuous-metrics@1 的含义。新增显式 `--profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC"`；未传新 profile 仍走原严格门。本轮是人工确认后的版本化范围修订，不是把旧 production 充分性失败改报成功。

用户直接确认“1–6 确认；采用上述实验假设、pilot 预算和覆盖矩阵。”后，本任务允许用六项确认、保存版本音频及工具辅助粗标签完成机制实验的输入冻结。source 角色、已知共同祖先/相同字节隔离、身份事实、资产完整性和隐私仍是硬约束；小样本只限制总体/production 推断，不再把未批准的生产小时数、独立 component/speaker 下限、全中文辅助源或 natural×synthetic×split 的 32 格齐全当 pilot 停车条件。缺自然环境声/自然 overlap 如实标未验证，不阻断其余场景；不能靠缺口清单替代实际 pilot 构造、冻结与复现。

<!-- dedup-ref --> gap-p0-p3-evidence-runner 与 gap-extract-quality-diagnostics 仅作已 done 复用基线，不重立、不扩写、不添加额外依赖。维持三项既有任务独立交付：本任务提供冻结契约与共享 pilot 工具，活动门与 oracle 两个消费者只消费接口；本轮不另建任务或合并任务。

## Plan

1. 保留已有实现及 red-first 历史，为新增 profile 在 test/continuous-pilot.test.ts 写具名红先行；新增 pilot-contract.mjs、pilot-metrics.mjs、prepare-pilot.mjs，扩展 build/audit 但不重解释 legacy@1。旧测试与 signed legacy 正负控必须复跑，不以原勾选自动宣称新实现通过。
2. 消费下列已核验 inventory、source-group/label review 与六项确认，不重新广扫历史或索要相同身份审核。先按已知 ancestor/hash 预分 split，再重建场景/标签/recipe；原 9 drafts 含跨 B/C 与 Libri 混合，不可直接冻结复用。
3. 准备私有 manifest/labels 和精确 selection，分字段记录身份确认与活动边界依据。冻结 event-merge/自动标注/指标约定及 recipe，生成可校验 approval/contract/source-group/manifest/labels/recipe SHA。构造与冻结不运行候选评分。
4. 在真实输入上用 approved profile build/audit，完成态 status=frozen-pilot、pilotReady=true，明确非 production；两次在不同仓外目录独立 freeze 并复算稳定内容 digest。报告支持量与局限，不伪造 labelsReliable=true/corpusSufficient=true。

## Acceptance Criteria

- [x] `node --import tsx --test test/continuous-corpus.test.ts` 退出 0；记录同一专用测试实现前的命名断言失败及实现后通过，覆盖原会话划分、场景矩阵、可靠/不确定标签与确定性冻结，而非仅既有套件绿。
- [x] `node --import tsx --test --test-name-pattern='corpus-negative-controls' test/continuous-corpus.test.ts` 退出 0 且命名子测实际执行；错误 SHA、test 同会话参考、跨 split 共享祖先、合成窗口虚增会话、oracle 参考混入实际注册成绩、无身份确认或可靠标签均被实际 CLI 非零拒绝并有稳定 CAUSE，正控通过。
- [x] `node tools/experiments/continuous/prepare-pilot.mjs --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --private-out "$WESEP_PRIVATE_CORPUS"` 及 `node tools/experiments/continuous/build-corpus.mjs --profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --manifest "$WESEP_CONTINUOUS_MANIFEST" --private-out "$WESEP_PRIVATE_CORPUS" --out evidence/continuous/corpus-audit.json` 均在实际本地输入上退出 0；生成仓外 frozen-pilot manifest/labels/recipe/digest 与仓内脱敏审计，selection、split、source/label provenance 和批准契约一致，pilotReady=true，非 production 充分性。`node --import tsx --test test/continuous-corpus.test.ts test/continuous-pilot.test.ts` 退出 0；原 AC1/2/6 回归及新 profile 的具名红→绿有独立收据，新项不得沿用旧勾选证据或以 fixture/draft 代替实际冻结。
- [x] `node tools/experiments/continuous/audit-corpus.mjs --profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --manifest "$WESEP_PRIVATE_CORPUS/manifest.json" --out evidence/continuous/corpus-audit.json` 退出 0，重算实际字节、approval/contract/selection/labels/source-group/recipe 绑定及跨 split 闭包，覆盖批准的可构造 pilot 场景并单列自然缺项；`node --import tsx --test --test-name-pattern='pilot-approval-and-scope|signed-legacy-controls|pilot-metric-controls' test/continuous-pilot.test.ts` 退出 0 且各具名子测实际执行，无相关 skip。有效固定批准正控通过；错 digest、任意 caller 自签 registry、伪造 human 签名/production claim、缺身份事实、错误来源、label scope 失实、已知 ancestor/hash 泄漏在实际 CLI 评分前非零拒绝且有稳定 CAUSE；signed legacy 正负控不回归，p95 不冒充旧累计/均值。
- [x] `node --import tsx --test --test-name-pattern='two-freezes-same-digest' test/continuous-pilot.test.ts` 退出 0 且真实输入子测实际执行、无 skip；用上述实际批准 selection、标签/recipe 和 source-group 到两个不同仓外目录各执行一次 approved-profile build/audit，四次均 exit 0 且均 frozen-pilot、pilotReady=true，独立重算 manifest/labels/recipe/approval/contract/source-group 的稳定内容身份一致。时间/路径/资源读数不参与稳定 digest；命令、退出码及摘要入收据。相同 draft hash、预置 fixture 或两次失败不满足本项。
- [x] `node --import tsx --test --test-name-pattern='policy-and-privacy' test/continuous-corpus.test.ts` 退出 0；未批准 policy 不得放行评分/充分性声明，数据整理可继续；对真实新增/变更内容的泄露检查与注入负控通过，无音频、embedding、逐字转录或私有 manifest/标签入库，生产/src/npm 接口保持不变。

## DoD

真实六项确认及本地库存经过 approved exploratory-pilot profile 完成实际构造、build、audit 与双次一致冻结；仓外 manifest/labels/recipe/approval/contract/source-group 均绑定可重建，仓内只含脱敏审计和必要 sanitized 契约说明。冻结结果有明确 pilot 版本、pilotReady 与 assumptions/label precision，不冒充 production labelsReliable/corpusSufficient 或此前 untouched blindtest。新 profile 测试、原 AC1/2/6 和 legacy signed 正负控实际 rerun；历史勾选不算新代码的通过证据。未构造/未冻结/双次失败不完成；小样本、未知早期 DSP、允许的粗标签、缺自然 overlap/environment 不再是 pilot 全面停车理由，而必须披露局限并禁止无支持的泛化。身份冲突、字节/祖先泄漏、伪审批或伪造 production 声明仍 fail closed。不修改生产应用、公共 API/npm 或已 done 协议。

## Touches

- tools/experiments/continuous/build-corpus.mjs (new)
- tools/experiments/continuous/audit-corpus.mjs (new)
- tools/experiments/continuous/pilot-contract.mjs (new)
- tools/experiments/continuous/pilot-metrics.mjs (new)
- tools/experiments/continuous/prepare-pilot.mjs (new)
- test/continuous-corpus.test.ts (new)
- test/continuous-pilot.test.ts (new)
- docs/experiments/continuous-pilot.md (new)
- evidence/continuous/corpus-audit.json (new)
- tasks/gap-continuous-target-frozen-corpus.md

## Approved Pilot Contract — continuous-exploratory-pilot-v1

### Authority and profile separation

唯一批准源是已固定本地 `/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/approved-pilot-spec.json`，通过 WESEP_APPROVED_PILOT_SPEC 显式传入。全文件预期 SHA-256=`41e0aa1dbc3300b0d3ef0a32899969b6ea645a8ca5bb47a7fd5367db1fdb9be0`；contractSha256=`afb48e189155034cb525555446d0c621d89c7c90f1e283f31d1a6d9aada6d9d4`。实际 user messageUuid=`3a16e1e8-ac1d-4ddd-aeec-3fadbb7ba92c`、session=`91f35276-6abb-4524-92a7-54c7cbbd0ea9`、timestamp=`2026-12-30T22:52:45.366Z`，文字为“1–6 确认；采用上述实验假设、pilot 预算和覆盖矩阵。”本 ABI 编辑者已 Read 该 JSON；摘要由本轮请求给定，未独立运行 SHA 重算，执行工具必须核验完整文件摘要与 contract canonicalization。

这是 assistant 对实际明确人工确认的记录，不是人类 Ed25519 签名。实现须把上述 exact digest、固定批准 scope 和 fixed selection 绑定到可信代码/已提交的脱敏 docs 契约，不得接受任意 caller 自签 registry 作为批准、生成假 human signature 或用 env 绕过。WESEP_APPROVED_PILOT_SPEC 只定位输入，不授予审批权限。若需 sanitized committed snapshot，承载于 docs/experiments/continuous-pilot.md，不复制私有 review/manifest/labels。legacy policy 的 pending_review 保持原样；pilot 批准不使 legacy production 门绿，不改已 done 协议 canonical proposal。

### Sources, assumptions and split

六项 sample 的路径、整文件 SHA 和精确区间以 approved-pilot-spec.json 为准，不把私有记录内容复制入脱敏 evidence。1–4 同为目标 A 的旧中文 source/reference；5 为 B 非目标 8s，6 为 C 目标 3s，5/6 同文件同祖先 original-B-C。固定 reference3 primary、reference4 prespecified sensitivity；source1 仅 calibration；source2 与原 B/C5/6 整组 heldout。不得用 source6 注册再评同源 B/C，不看 heldout 选 reference、阈值或构造选择。

明确 `sourceBoundary=stored-event`、`sourceProcessing=unverified`，保存音频 as-received 可作为实验 source；旧 v1 role raw 不得据此宣称 DSP-free 原麦克风。若需 manifest@2/labels@2 增加 explicit source/assumption 字段，应新增版本支持，不改变 legacy@1 的语义。身份确认 provenance 与 activity/overlap boundary provenance 分字段保存：六项确认是身份/粗区间确认，不是整条 source 全部连续发声。允许粗 ownership、constructed placement 与工具辅助 VAD 研究标签，写明方法、参数、精度/uncertainty；不是新人工逐帧真值，不得把同一受评 SV 输出作为唯一身份真值。允许 assumptionBased/label provenance 与 pilotReady 独立字段；不得置 production labelsReliable=true/corpusSufficient=true 来迁就旧门。已接受假设不重复送人工停车；真正未知身份不得编为同人 true。

直接消费 `/home/yale/.local/share/wesep-continuous-private/ac5-reuse-20261231-s8n_k77e/` 的 material-inventory.json、derived-scenes.json、scripts/build_inventory.py，以及 `/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/` 的 source-groups.private.json、group-summary.private.csv、labels.private.json、label-review-queue.private.csv、SOURCE-REVIEW.md。已有 560 索引核验不再重复全量盘点；selection 冻结仍核验实际使用字节。16 Libri 全为 speaker6930/chapter75918 一个身份/祖先证据组；400 EOT 的 96 dataset groups 不是 96 speakers；144 voice 只有 141 unique hashes。不明身份保持 uncertain，仅可作为身份依据明确的辅助来源，不能靠 datasetgroup 或 SV 相似度制造 confirmed identity；辅助源不要求全 zh。

source-group 以已知同录音、共同祖先、same-hash 的传递闭包隔离 enrollment/calibration/heldout；stored-event 是候选分组单位，不证明所有不同文件天然独立。辅助 source 也须先分组分 split 再混合。旧 9 个合成草稿需按新预划 split 重建，不能让混合跨 B/C 或 Libri 祖先泄漏；确定性裁剪、增益、静音插入、拼接、SNR 混合均保留 parent IDs/ranges/gains/seed/recipe 与 SHA，不增加独立会话。既有素材不是全新未接触 blindtest，报告为本轮 fixed heldout。

### Coverage and approved budgets

覆盖 silence（既有可识别无语音段；插入 digital zeros 单列）、environment（有已核实自然证据才报，无则 unverified）、P0（source1/2/6 目标保留、失真和边界）、P1（B5 与其他各自身份明确的干扰，误收/残余）、P2（自然 B→C 与构造轮流，分开 B 拒绝/C 保留）、P3（目标+干扰 synthetic -5/0/5/10 dB）、P4（至少两个确认非目标 source 的 synthetic overlap）及 A present→absent→present 的 return/reacquisition。所有实际构造遵守预分 split。natural/synthetic、source support 和重复 playback 分开统计；无自然 overlap/environment 报未验证不挡其他机制场景，不能用 digital zeros 冒充环境。

唯一批准数值为：maxFalseKeepSecondsPerNonTargetActiveMinute=0.5；maxFalseKeepEventsPerListeningHour=6（点估计）；minTargetDurationRecallOverall=0.90；minTargetOnlyP0DurationRecall=0.95；minOverlapP3DurationRecall=0.85；maxOnsetCutP95Seconds=0.25；maxOffsetCutP95Seconds=0.30。明确错人输出逐例列为 severe failure，不能平均冲掉。不批准 production go。budget-proposal.json/BUDGET-REVIEW 中生产 floors、至少 5 components/3 speakers、小时下限、额外 unknown gate、SI-SDRi≥3dB 等未在最终确认 scope，不得带入 pilot hard gate。

pilot-metrics.mjs 新增显式版本化 p95 字段，不能把 continuous-metrics@1 累计截断/均值改名当 p95；报告每个量的单位、分母、事件定义、quantile 规则、支持量及 applicability。误收时长以非目标独占 active minute 为分母，误收事件以 listening hour 为分母，重复合成不增加独立监听支持；event-merge、自动标注和 quantile 参数必须在候选/heldout 评分前明确固化。不得看 heldout 结果调到过关。unknown 合法且单列，不额外设未批准阈值；noOp/polarity/幅度变化不是通用拒绝门。target absent 的 SI-SDRi=null；natural 无干净 stem 的源依赖指标 null 并写原因，不虚构 source truth。

### Freeze identity and result semantics

稳定内容 digest 必须绑定实际 manifest、labels、批准文件完整 SHA/contract SHA、fixed selection、source-group SHA 与构造 recipe；时间戳、绝对目录、耗时及资源读数放 receipt 外层，不参与可复现 content identity。跨目录双次真实 build/audit 均 exit0、status=frozen-pilot、pilotReady=true 才满足新 AC3–5。pilotReady 不等于 production 可靠标签/语料充分，更不等于模型质量已通过；本任务只冻结输入，不评分。不足统计推断的 CI/支持量局限单列，不自动停车全部机制实验。

## Execution Boundary

本次授权仅对三项既有任务做 body-only 对齐；保留 status、依赖和 checkbox，不恢复、不晋升、不执行构建/评分，不触发任务 5–6 或 goal。后续恢复由主会话另走 recover-dispatch/NEEDS-REAUTHOR；本文不替代该动作。只用现有本地授权资产，不新采集、不联网下载、不上传、不付费。私有媒体、embedding、逐字转录、manifest/labels、逐帧分数留仓外，仓内只存脱敏聚合。缺真实身份事实/模型资产须出具体机器收据，不能笼统“数据不足”。

## ApprovalChangeLog

2026-12-31 / continuous-exploratory-pilot-v1。本轮明确修改活动 Proposal、Plan、DoD 及未满足的 AC3–5；总计仍六条 AC，原 AC1/2/6 的原文、勾选和下述历史证据保留，只代表既有 legacy 工具测试事实，不是新 profile 通过。新增实现的 rerun 义务已置于未勾 AC3/4。旧 unchecked AC3–5 原文以下按非复选框审计保存，不再是 pilot 活动 required AC。历史段中的“预算未批准/32格/可靠 eligible support=0/只准立案/原要求不变/须重做人工 review”等均是当时旧定义与旧输入读数，不是本版 pilot 的当前门；它们不能被悄悄改写成成功，也不能覆盖本轮明确批准。legacy 严格默认仍适用原门。

### Superseded AC3–5 — verbatim text, not active checklist

AC3 原文：`node tools/experiments/continuous/build-corpus.mjs --manifest "$WESEP_CONTINUOUS_MANIFEST" --policy "$WESEP_CONTINUOUS_POLICY" --private-out "$WESEP_PRIVATE_CORPUS" --out evidence/continuous/corpus-audit.json` 在现有授权本地数据上实际调用；完成态退出 0，生成仓外私有冻结 manifest/标签/digest，仓内仅脱敏聚合。draft 或缺口报告不能满足此冻结完成项。

AC4 原文：`node tools/experiments/continuous/audit-corpus.mjs --manifest "$WESEP_PRIVATE_CORPUS/manifest.json" --policy "$WESEP_CONTINUOUS_POLICY" --out evidence/continuous/corpus-audit.json` 退出 0；复算锁定 policy 与实际数据，静音及 P0–P4、长缺席重返覆盖、时长、身份及原会话数达到已批准充分性规范，natural/synthetic 分开且无 split 泄漏。未批准规范或不足必须非零，留该项未勾并 park，禁止把缺口清单当达标。

AC5 原文：`node --import tsx --test --test-name-pattern='two-freezes-same-digest' test/continuous-corpus.test.ts` 退出 0；子测对上述真实授权输入调用 build 两次到不同仓外目录并复算相同冻结 digest，不只比较预置 fixture 或时间戳，复跑命令及摘要写入审计。

### Superseded Proposal / Plan / DoD / boundary — audit

旧 Proposal 的预算/充分性条款原文：依赖 gap-continuous-target-eval-contract。数据覆盖/时长/身份/会话数必须满足其真实审查批准并锁定的数据充分性规范，不自行填写小时数或阈值。预算 pending_review 时允许整理元数据与构建草稿，不允许候选评分或测试集评分，也不能声称充分性已通过。本轮只授权立案和范围，不批准任何数值预算；worker 不得把创建请求当审批或伪造审批。可靠人工标签、身份确认或数据不足时 AC 保持未勾，park needs-human 并列明缺哪个场景、时长、会话或身份确认；缺口清单不等于冻结语料达标。

旧 Plan3–4 原文：build 接收 manifest、policy 与仓外 private-out；未批准可产 draft，不运行评分。audit 检查真实锁定规范、覆盖矩阵、身份/会话支持量和隔离，缺口时非零并报告 insufficient_evidence。同一输入独立 freeze 两次比较稳定内容 digest，时间戳/运行目录不参与内容身份；真实审计通过才声明冻结充分，缺数据或审批则保留未满足 AC 并 park，不自行补采。

旧 DoD 原文：build 与 audit 在真实授权本地数据上实际运行，仓外冻结 manifest/可靠标签/digest 可重建，两次 freeze 内容身份一致，仓内审计可复核按原会话隔离、完整场景与锁定充分性规范。完成不是只交脚本、fixture 或缺口报告；没有可靠标签、身份确认、足够时长/会话/场景或批准规范时保持未完成并 park needs-human，列具体缺口与恢复条件。预算未批准不做任何评分，审批不由 worker 自造，不通过看 test 反推阈值；既有生产应用和公共 API 保持不变。

旧 Execution Boundary 原文：本轮仅立案，不执行、晋升或勾选 AC，不创建额外任务或 goal。后续执行只消费协议工具与真实审批；整理数据不能冒充充分性通过，任何资源缺失不构成 done 理由。

## Existing Material Reuse — 2026-12-31

本节为本版批准前的历史原文；与 active pilot 契约冲突处以上述 ApprovalChangeLog 为准，保留以供审计。

本节记录用户本轮的执行约束，仅补充 Plan/Execution Boundary，不新增 AC，不改变既有 AC/DoD、预算、身份、许可或 split 门语义。此次 ABI 更新只改正文，不勾 AC、不 done、不恢复、不晋升、不启动 worker，不创建任务 5–6 或改变 goal。此前立案/范围文字保留为历史；本节要求主动复用与构造，不把旧 schema 不兼容视为素材缺失结论，也不保证数据必然充分。

1. 先检索本项目历史会话中的既有授权/素材记录及相关 manifest/脚本，再定点核对本地字节的整文件 SHA-256、WAV 头、采样区间、raw/derived/processed 角色、祖先录音/原会话，以及 target/enrollment 身份依据。优先复用 voice-tse-round1 冻结数据、wesep-multireference-private 已验证 references、personal-vad-validation 已记录 raw 资产与同人 reference、parity 已有源。历史文字只作素材线索，不作为任务状态或 identity authority；最终用字节、manifest 与既有确认依据复核。严禁未检索便称素材不足，或仅把 legacy manifest 交给新 schema 校验失败就停车；应先做有依据的 legacy→continuous 转换。
2. 对上述已有授权素材，允许确定性裁剪、显式增益/混音、静音插入、顺序重排、长时间拼接及不同重叠比例/SNR 构造；这些是已有素材的合法合成扩展，不是新增采集授权。每个产物保留 parent IDs、采样区间、种子/规则、增益与整文件 SHA-256，并标 synthetic=true；原始自然素材仍按真实角色记录。不得复制 derived 充新独立会话、把 processed 当 raw、虚增目标身份或伪造身份确认。reference/calibration/test 共享祖先必须隔离；无法隔离时显式指出冲突并保持拒绝，不得暗中放行。
3. 用现有数据先做真实来源 material inventory、原会话/祖先分组和可复现合成扩展，再判断静音、P0–P4、长缺席重返等复杂场景覆盖。分别报告自然录音、独立源与 synthetic 的来源和支持量；复杂合成不能冒充自然录音，也不能声称增加独立会话、目标身份或统计独立性。冻结 inventory 与派生规则供后续任务复用。覆盖的明确限制可以记录，但不得伪造满足已批准的充分性规范；草稿和缺口报告仍不能替代原冻结完成项。
4. 默认不新采集、不联网取得更多媒体、不上传、不付费，不自动批准预算，不提前评分。预算批准并锁定前只整理/构建允许的草稿，不做候选或测试集评分；原身份、许可、祖先隔离、可靠标签与冻结 split 要求不放宽。媒体、私有 manifest、标签及其他既有私有数据仍留仓外，仓内只存允许的脱敏审计。
5. 仍有不可推导事实或不可满足覆盖时，逐项提交机器可复核缺口：已搜索会话/路径清单、现有 source 数量及 SHA、已尝试的转换/构造与规则、为何不成立及具体差多少；区分缺事实、缺资产、覆盖不足和审批未完成。不接受笼统“素材不足”，不允许伪造或降低原验收；任一原 required AC 未满足仍保持未完成。

## Existing-material verification evidence — 2026-12-31

本节与后续 Evidence 保留原始历史读数，不是本次新 pilot 执行结果；旧“未批准”等表述仅对应当时状态。

以下是主会话报告的本轮实际执行结果，本 ABI 记录者未独立重跑命令或重算文件 SHA。本节只追加证据，不改变原 AC/DoD、checkbox、状态或依赖，不代表恢复授权、预算批准或冻结验收通过。

主会话已检索历史会话并核对本地字节。身份线索来自直接用户表述，而非单独模型相似度：claudecodeui session79b771fd 的 2026-12-21T16:45:13.252Z 确认两个中文目标/参考是用户声音；同 session 的 2026-12-23T07:48:37.105Z 说明前 10 秒非目标，09:36:50.721Z 提供原音，12:21:30.973Z 说明参考更像最后 3s 说话人。wesep session381cc1ee 的 2026-12-24T04:55:21.462Z 提供当前 voice input 作 reference。这些记录用于素材定位与既有身份依据复核，不作为当前任务状态或新增授权依据。

可直接复用的私有根为 /home/yale/.local/share/wesep-continuous-private/ac5-reuse-20261231-s8n_k77e，实际构造脚本为该根下 scripts/build_inventory.py。material-inventory.json 已对 560 个索引项重新哈希并核对 WAV 头：corpus 416/416、5174.830375s、416 distinct hashes；voice-data 144/144、1743.24s、141 distinct hashes。inventory SHA-256 为 a42cac7091878b044ed9b8399f189e6ba85b6a76ab5d0743c828f4f2af0a04d7。计数与时长是索引量，不是独立会话数或唯一监听支持量；后续应消费该 inventory 和构造规则，不再让人重新寻找这些已有素材，使用时仍复核字节与 lineage。

已实际构造 9 个 synthetic draft 场景、共 820s：目标/非目标带长静音、B→C 切换/返回、SNR -5/0/5/10 overlap、300s 长缺席后目标返回、双 source 非目标 overlap 草稿。parent ranges、gains 与文件 SHA 保存在私有 derived-scenes.json，SHA-256 为 a89c8751371ffd0192671c7c49b9ee25493a41d46a257bd99cefce6e4c472ee7，全部 scoringEligible=false。它们是可复现草稿，不是冻结语料达标证据；重复扩展没有增加独立会话或统计独立性，自然 overlap 和精确活动标签也不能由构造自动证明。

协议原 AC5 已在不改 validator/schema/AC5 的前提下实际验证真实小子集：私有 continuous-ac5-manifest.json SHA-256 为 a0a3fbbe98fc94c310804dc159731978d04b8c8a16cd1c9d7676b4affa54ba9a，仅含原始用户附件 [192000,240000) 目标标注区间，依据既有 B/C region mapping；3s 粗说话人区间不是 sample-accurate VAD。single real enrollment、1 个已知 source-event group、0 calibration/0 test。主会话在 /data/home/yale/work/wesep-js-worktrees/gap-continuous-target-eval-contract 按原 AC5 命令连跑两次均 exit 0，审计字节一致，SHA-256 为 3f030018802d235408f0fae3267b21f559271bad899cbf22c254c5f7c591d768；metadataValid=true、assetBytesHashed=true、corpusSufficient=false、policyStatus=pending_review、scoringStarted=false、testAudioRead=false。命令/exit/hash 位于私有 receipts/ac5-command-runs.json，旧失败审计保存在 receipts/previous-protocol-audit.json。元数据有效不能替代本任务冻结、独立 test 或统计充分性验收。

主会话报告专项测试 45/45、无 skip，npm run typecheck exit 0，实际 policy-not-locked 仍 exit 1，为正确拒绝；任务分支 faf6a65 已提交 docs/experiments/continuous-target-filtering.md 与 evidence/continuous/protocol-audit.json，anti-drift OK，尚未落 develop。本任务冻结数据集、独立 test、可靠精确标签及统计充分性尚未通过；预算仍未批准，禁止候选/测试评分，不将 9 个草稿当冻结达标，不移除或降低原要求。未进行模型推理、评分、上传、付费或新采集，本任务保持未完成。

## Evidence

2026-12-31。本节按 coordinator 转交的 implementation worker 实际执行结果记录；本 ABI 记录者未独立重跑测试、构建、审计、git 命令或 SHA 重算。仅将原 AC1、AC2、AC6 勾选；原 AC3、AC4、AC5 保持未勾，原 AC/DoD 文字、Touches 和依赖不变，不新增验收项或外部豁免，不代表预算批准、冻结充分、落地或 done。

### 实现与 red-first

- 工作树 /data/home/yale/work/wesep-js-worktrees/gap-continuous-target-frozen-corpus，分支 task/gap-continuous-target-frozen-corpus。
- red-first commit 9e94afa：`node --import tsx --test --test-name-pattern='corpus-contract:' test/continuous-corpus.test.ts` exit 1，0 pass / 1 fail；命名断言 `versioned deterministic corpus builder must exist` 实现前失败。implementation commits a1b35b4、5c364d5。
- AC1 原完整文件命令在未设置真实数据 env 时 exit 0，27 pass / 0 fail / 1 explicit skip；跳过项为 `real-authorized-input-two-freezes`，该 skip 不作为 AC5 通过。专用测试覆盖原会话划分、场景矩阵、标签可靠性与确定性冻结；不是仅以既有套件绿代替。
- AC2 原命令 exit 0，19/19 pass、0 skip；真实 CLI 负控覆盖 SHA、参考与 split/祖先泄漏、合成会话虚增、oracle、身份与标签，并验证稳定 CAUSE 与正控。
- AC6 原命令 exit 0，6/6 pass、0 skip；涵盖未批准 policy 的 fail-closed、真实变更隐私检查与注入负控。`npm run typecheck` exit 0；上游 continuous-eval-contract 专用文件 44 pass / 0 fail / 1 owner-only scope skip。未运行完整项目 suite。

### 独立复核后修复的边界

fresh-context 独立审查发现并复验已修复的五项具体问题：`..private` 仓库 containment、duplicate-raw/session inflation、gain variant support inflation、natural matrix 被 synthetic 掩盖、tools 下允许私有 JSON/m4a。精确 parent-ancestry closure 也拒绝虚构 synthetic sessions。支持量下限使用去重且核验的原始 source windows，不按变换后播放时长计数；连通的 sessions、ancestors、相同字节哈希合并独立支持量。每个 evaluation split 分别检查 natural/synthetic 场景矩阵。source-pool support 不声称是 sample-accurate 的 transformation-used provenance；标签真值仍需有权所有者证据，不以模型断言代替。

### 真实已授权素材复用与限制

- 已主动复用并本地重算 560/560 个索引资产与全部 9 个 synthetic scene WAV 的整文件 SHA 和 WAV 头。原 inventory digest a42cac7091878b044ed9b8399f189e6ba85b6a76ab5d0743c828f4f2af0a04d7；保留的精确 recipes digest a89c8751371ffd0192671c7c49b9ee25493a41d46a257bd99cefce6e4c472ee7；本轮 private inventory recheck digest c4a7b05c7bd1fa0f9e459627c78850257ec2e16d86b83353220506daed9a2ab9。
- 9 个 draft playback scenes 共 820s，不增加独立原会话。既有 multireference 中文 references 明确来自同录音，与 target passage 的原会话独立性尚未建立。无新增采集、联网、上传、模型推理或评分。
- 实际以真实 synthetic scene 和原 enrollment ancestry 尝试转换，不是只提交旧 schema 校验失败；exit 1，CAUSE=manifest-split-leakage。其余 9 项 recipes 保留仓外，不把 processed 改称 raw，不声称精确 VAD 或独立 enrollment。
- 当前可接受元数据子集为 1 enrollment / 1 known source-event / 3 coarse target seconds / 0 calibration / 0 test；可靠 eligible support 为 0。calibration/test × natural/synthetic 的每个场景矩阵均为 0/8 verified scene categories，合计 32 个 evaluation scene cells 均缺可靠证据。充分性 floors 未批准且为 null，不能编造数值短缺量。

### 原 AC3–5 的真实执行：拒绝而非完成

- 真实既有输入 manifest 整文件 SHA 为 a0a3fbbe98fc94c310804dc159731978d04b8c8a16cd1c9d7676b4affa54ba9a。
- 原 AC3 命令设置真实 env 路径后实际执行 exit 1，CAUSE=corpus-labels-unreliable；生成的是仓外 PRIVATE DRAFT manifest/labels/digest，不是完成冻结。原 AC4 命令实际执行 exit 1，同一 CAUSE。
- 已提交脱敏审计 evidence/continuous/corpus-audit.json 的 worker 报告 SHA 为 9b56a9595da39c77f8e5e3e4ff6190bd3d148fa601cbd8462ef2f347144f9c2d；status=draft、metadataValid=true、labelsReliable=false、corpusSufficient=false、policyStatus=not_admitted、scoringStarted=false、testAudioRead=false。gaps 为 corpus-labels-unreliable、policy-not-locked、corpus-scenario-missing、corpus-scene-missing。
- 原 AC5 命令带真实 env 实际调用 build 两次到不同仓外目录，复算 canonical content hashes 均为 1847244b2955b41d71a027217e2fa38f312de4c01c5d477f58b90915433e9192；两次 build 均 exit 1，criterion 命令 exit 1（0 pass / 2 fail / 0 skip），命名断言 `real frozen completion required; equal draft digests do not satisfy AC5`。两份耐久 private draft manifest 字节比较 cmp exit 0。相同 draft identity 不等于 AC5 完成，因此该项保持未勾。
- 私有素材与 receipts 在仓外保留于 /home/yale/.local/share/wesep-continuous-private/frozen-corpus-worker-brzbbnn6，是既有授权 recovery root 的 sibling。input.json、one/ 与 two/ drafts、inventory-recheck.json、existing-scene-recipes.json、prepare-local-corpus.py、actual-final-build.txt、actual-final-audit.txt、actual-two-freezes.txt 可供本地恢复；本任务正文与仓内 evidence 不嵌入私有 manifest、标签或音频内容。

### 工程门读数及适用性

- worker-driver `--verify-run` 后台进程 exit 0，但 classification=not-evaluated、reason=no-scoped-command-declared、mustFix=[]；`--verify-rerun` exit 0，state=not-evaluated、reason=verify-state-missing、fellBackToScopedGate=true。两者都不是 scoped pass，未写 green cache。
- worker 已执行 `git merge --no-edit develop`，报告当前 up to date。registry `--check` exit 1，known-sample supervisor-bus-identity.sh missing；pristine `git archive develop` 同样 exit 1。此仓无 Quay plugin/scripts universe；`--scan` 为 0 refs / 25 carriers / universe 0，仍有 known-sample 0 hits warning。不声称 registry pass，不修补插件或伪造 carrier。
- task ABI 导入前 anti-drift hard gate exit 0：4 个实际文件均在 5 个 Touches 内。parent 仍需在最终导入后复核；本次不声称最终 fan-in、部署或全套 suite 通过。

该轴仍暗,理由:本任务只验证离线语料、隐私与充分性门，未执行可复现的架构暗轴测量。

## Needs-Human

以下三条为旧 strict 定义下的停车审计原文，不再是 pilot 的当前恢复条件；状态仍保留 needs-human。本次未恢复，当前未满足项为本版 AC3–5 所要求的新 profile 实现与真实冻结证据，不要求重复六项身份审核、未知 DSP 澄清或未批准的生产 floors。

- 阻碍原因：真实审批尚未完成且 policy 未锁定；可靠中文活动/场景标签与 source-event ancestry 未经有权所有者核验，现有 3 秒粗区间不是精确活动标签；enrollment/calibration/test 独立性和 natural/synthetic 场景支持不足。真实 build 与 audit 均 exit 1，仅有 draft；当前 0 calibration / 0 test、全部 32 个 evaluation scene cells 缺可靠证据、可靠 eligible support 为 0。原 required AC3–5 和 DoD 未完成，按原定义停 needs-human，不以元数据有效、相同草稿 digest、缺口清单或测试绿替代完成。
- 恢复条件：有权审查所有者批准并锁定 policy，提供可认证 receipt/trust；所有者提供或核验可靠中文 activity/scene labels 与原 source-event ancestry，使 enrollment/calibration/test 可按祖先隔离；natural 和 synthetic 的静音、P0–P4、长缺席重返场景层均有真实可核支持，并满足届时已批准 floors。未经批准的 null floors 不由 worker 填写；身份、许可、可靠性、split 和充分性要求均不放宽。
- 恢复路径：继续消费已有授权 inventory 与 9 个 retained recipes，复核本轮仓外 receipts 与原始字节，补齐真实事实及审批后重跑原 AC3、AC4、AC5。不得由文件数量推断独立会话，不新增或伪造审批，不提前评分 test；不自动新采集、不联网补媒体、不上传、不付费。不增加 AC，不加外部豁免，不标 done。

## Blocker

历史 worker 结果，保留审计；“续做只需验证并勾选 AC”不是本版可勾结论，新 AC3–5 仍须实际实现/运行通过。

**2026-12-30T17:39:01.981Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 3/6，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：f04aca2a-151b-4119-b73e-a570dce61a8a

## Pilot Execution Evidence — 2026-12-31

本节记录 coordinator 转交的 implementation worker 与 fresh-context independent reviewer 实际执行报告；本 ABI 写入者未自行运行测试、prepare/build/audit、git 工程门或 SHA 重算。基于这些新 pilot 执行报告，仅将当前活动 AC3、AC4、AC5 从未勾改为已勾；原 AC1/2/6 勾选不变，六项 AC 原文、Proposal、Plan、DoD、Touches、依赖及全部历史段落保留。历史 strict draft/拒绝/needs-human 文字仍是当时审计，不改写成成功；本次 status 保持 ready，不执行 done、lifecycle 或 goal 操作，不声称 full suite、fan-in、落地或部署。

### Implementation, authority and red-first receipts

- coordinator 报告实现已提交 955a7d6，前置 red-first commit ce792ac，仅涉及声明的 9 个实现/测试/文档/证据路径。复用工作树 /data/home/yale/work/wesep-js-worktrees/gap-continuous-target-frozen-corpus。
- ce792ac 实现前具名断言 `fixed exact approved pilot authority must exist` 实际 exit 1，0 pass / 1 fail / 0 skip；私有 red log SHA-256=7fda7fac22ce9dc0a210de58dc18f7127a23b6337fe5abf7e752323e053dca2f。这是新增 profile 的独立红先行收据，不沿用旧 AC 勾选。
- coordinator 报告固定批准文件完整 SHA-256=41e0aa1dbc3300b0d3ef0a32899969b6ea645a8ca5bb47a7fd5367db1fdb9be0 与 Python canonical contract SHA-256=afb48e189155034cb525555446d0c621d89c7c90f1e283f31d1a6d9aada6d9d4 均已实际核验。批准输入仍是上述 fixed approval，不接受 caller registry 或伪 human signature，不改变 legacy canonical policy、metrics 或 API。
- docs/experiments/continuous-pilot.md 保存脱敏 contract/API/run record，不复制私有 manifest、labels 或媒体。

### Actual approved prepare, build, audit and independent freezes

- coordinator 报告最终真实 `prepare-pilot.mjs`、带 `--profile exploratory-pilot` 及 `--out evidence/continuous/corpus-audit.json` 的 approved build、带同一 canonical `--out` 的 approved audit 均实际 exit 0。不是 fixture、draft 或仅比较失败产物。
- 最终仓外私有根 /home/yale/.local/share/wesep-continuous-private/exploratory-pilot-final-20261231-cc4901；input.json、manifest.json、labels.json、recipe.json、selection.json、source-group.json、approval.json、contract.json、digest.sha256 及 audio 均保留该根。该根 receipts/execution.json 的报告整文件 SHA-256=84a4f80ecb368eda11b0137f1adf0d580789fd17c27801d60df2e78603debeb0。
- 双次独立冻结收据以 coordinator 报告的 `pilot-two-freezes-ISmcGm/receipt.json` 标识保留；该标识未在本次消息中给出绝对父目录，本 ABI 写入者不推断其路径。收据保存两个不同仓外目录的独立 prepare/build/audit sequences，全部六次 exit 0；两次 content identity 与 detached component-file hashes 一致，覆盖 manifest/labels/recipe/approval/contract/source-group 绑定。时间、路径及资源读数不参与 stable identity。
- 报告稳定 content identity=742fd4c6c2f6e123cb9774b2ea8faee42a9276a42b248d34b1a6e95026c3e29f；仓内 evidence/continuous/corpus-audit.json 整文件 SHA-256=222056f35810023f40714e301ff4262f7cf1f8f5b8eddc0e9d1bdc7eccd790a9。
- 最终结果 status=frozen-pilot、pilotReady=true、labelsReliable=false、corpusSufficient=false、productionReady=false、scoringStarted=false。pilot 输入冻结不等于 production 充分性、模型质量通过或 untouched blindtest；未通过置 production true 迁就旧门。

### Final exact-command regression and profile controls

- 当前 AC3 的 combined actual-env 命令 `node --import tsx --test test/continuous-corpus.test.ts test/continuous-pilot.test.ts`：exit 0，49 pass / 0 fail / 1 skip。唯一 skip 是旧 legacy strict real-input 子测，不是新 pilot，也不用于 AC5。
- 原 AC1 exact command：exit 0，29 pass / 0 fail / 1 skip；原 AC2 exact command：exit 0，21 pass / 0 skip；原 AC6 exact command：exit 0，6 pass / 0 skip。以上为新实现后的实际 rerun，不是旧历史读数沿用。
- 当前 AC4 exact pattern `pilot-approval-and-scope|signed-legacy-controls|pilot-metric-controls`：exit 0，19 pass / 0 skip；具名批准/scope、signed legacy 正负控及版本化 pilot metric 控制均实际执行。
- 当前 AC5 exact pattern `two-freezes-same-digest`：exit 0，1 pass / 0 skip；真实 prepare/build/audit 两遍全部 exit 0，独立内容身份一致。
- fresh-context independent reviewer 报告最终完整 pilot test file：20 pass / 0 fail / 0 skip。实际 exercised rendered-byte tamper、source/identity/split/label/production claim、forged approval/caller registry、output symlink/hardlink/parent-link 拒绝且 victim bytes 不变、prepare schema refusal 及有效正控。reviewer 发现的 legacy synthetic lineage 与 mixture dependency overcount 已在允许的 audit 文件修复并补测试；legacy canonical policy/metrics/API 未改。

### Support, assumptions and limitations

- 7 selected source regions / 6 known components / 70.8 source seconds / 254.66 playback seconds / 18 records；known components 不是 independent sessions，重复构造不增加独立支持量。split/family/tool-active/unknown support 分开记录。
- calibration 没有 interferer/overlap；environment 与 natural-overlap 仍 unverified。标签为明确披露的 coarse energy+ownership 方法，辅助 dataset 的 distinct identity assumptions 单列，不冒充新人工逐帧真值。
- 使用本轮 fixed heldout，不称 production 或 untouched blindtest；上述覆盖缺项与小样本局限保留，不冒充自然支持或生产统计充分性。

### Engineering checks and non-claims

- coordinator 报告 typecheck exit 0、diff --check clean；此前工作树 clean、merge develop at 4dcbd95 无冲突、setup passed。此前 anti-drift OK 为 4 actual files / 10 globs 的当时读数；实现提交及本次 ABI 后仍须由 worker 复跑，不能当最终 post-ABI anti-drift。
- dark-axis check exit 0，DISCLAIMed，报告 line 163；既有 ADR 暗轴免责声明仍有效，不宣称完成架构测量。
- `--verify-run` exit 0 但 classification=not-evaluated、reason=no-scoped-command-declared；`--verify-rerun` not-evaluated、reason=verify-state-missing。不是 scoped pass，不写或宣称 green cache。
- registry `--check` exit 1，known-sample missing；同 baseline snapshot 亦 exit 1。`--scan` 为 0 references / 25 carriers / universe 0，按非适用 canary 披露，不声称 registry --check pass，不修补插件以造绿。
- 本节不声称完整 suite、fan-in、done、部署或任何候选/heldout 评分完成。状态保留 ready，供后续正常工程流程处理。
