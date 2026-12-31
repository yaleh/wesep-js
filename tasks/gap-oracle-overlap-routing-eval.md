---
id: gap-oracle-overlap-routing-eval
title: Oracle活动与重叠标签下的分流可达收益评估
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

在 gap-continuous-target-frozen-corpus 的 continuous-exploratory-pilot-v1 / frozen-pilot 上实际完成离线 oracle 路由机制/上限实验，不实现真实检测器、不部署。相同冻结输入、参考、模型与时间轴比较三臂：全部 VAD 语音跑 WeSep；oracle target gate+WeSep；oracle 非目标置零、目标单人原音直通、仅目标重叠跑 WeSep。标签可为已批准的粗 ownership/constructed placement 与工具辅助活动边界，须披露 provenance/精度；因此 oracle 是给定研究标签条件下的实验上限，不是新人工逐帧真值或生产可达保证。

用户已直接批准六项身份/粗区间、实验假设、pilot 预算与覆盖矩阵。实际 runner 使用新增 `--profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC"`，只读消费上游 pilot-contract.mjs/pilot-metrics.mjs 与冻结证据；default legacy strict 和旧 policy pending_review 保持原样，不更改已 done 协议任务/canonical proposal。本轮不再以生产 floors、全中文辅助 source、natural/synthetic 完整格数或旧 flat policy 的人类签名作为 pilot 准入门；真正审批/selection/字节/身份/祖先隔离/模型许可不符仍评分前 fail closed。

保持有效样本帧、总长度及时间轴，禁止变长去静音拼接；第三臂目标单人区间逐样本等于输入、非目标置零不删帧，模型异常不得 fallback 原始混合。模型版本/整文件 SHA/许可、本地 VAD 身份及适用性固定，三臂不能静默跳过。natural 无独立 clean stems 的源依赖分离指标必须 null 并写原因，target absent SI-SDRi=null；保留可实际测量的失真/误收/边界指标，不虚构 source truth。

依赖仍仅 gap-continuous-target-frozen-corpus，不依赖活动门校准，两项在依赖满足后保持独立。任何待选参数仅 calibration 选定、heldout 之前锁定；baseline 双跑和三臂复核只作预先声明的可复现性验证，不用于调参、选 reference 或挑测试子集。experimentStatus=complete 要求三臂真实执行、报告/身份/复现完备，可配 pilotDecision=no_go；小样本总体推断不足单列 inferentialStatus，不再全面阻断机制实验，不批准 production go。缺必需臂或真实模型/身份/资产硬缺口不能完成，不以缺口报告替代运行。

<!-- dedup-ref --> gap-p0-p3-evidence-runner 与 gap-extract-quality-diagnostics 是已 done 复用基线，不重立、不扩写、不增加额外依赖。维持 oracle 上限与真实活动门两项独立交付，本任务不改写上游共享契约/metrics，不新增任务5–6或 goal。

## Plan

1. 先写 oracle-routing 专用具名红先行，再实现 pilot 准入、固定时间轴与三臂路由；复用上游版本化 approval/metrics，不以旧全套绿或 fixture 冒充实际推理。
2. 评分前校验 frozen-pilot、exact approval/contract/selection、manifest/labels/recipe/source-group SHA、reference split、输入/模型 SHA 与许可；接受已确认研究假设，不重复要求六项身份或逐帧人工审核。event-merge/自动标注/quantile 及路由参数在 heldout 之前锁定，有待选参数只用 calibration。
3. 用实际本地模型跑完同输入三臂，检查目标单人逐样本直通、非目标零值、不删帧、不 fallback；按 silence/P0–P4/return 与 natural/synthetic 逐项报告收益、误收、duration recall、边界 p95、延迟/重返与 TSE 占空比，缺自然环境/overlap 明示 unverified 而不挡 synthetic。
4. 实际 baseline 双跑并复核三臂稳定产物/指标/身份；绑定 approval/contract/输入/参考/标签/recipe/模型/输出 SHA，计时/路径等放易变 receipt 外层。给出真实 pilotDecision、严重失败、支持量和可适用 CI/局限，不把 oracle 或小样本当生产承诺。

## Acceptance Criteria

- [x] `node --import tsx --test test/oracle-routing.test.ts` 退出 0；记录同一专用测试实现前具名断言红与实现后绿，覆盖三臂、固定时间轴/有效帧、逐样本单人直通、非目标零值及模型错误不回退原混合。
- [x] `node --import tsx --test --test-name-pattern='admission-negative-controls' test/oracle-routing.test.ts` 退出 0 且具名子测实际执行；实际 pilot runner 正控接受固定批准、frozen-pilot 与如实声明的粗/工具辅助标签，不因旧 pending_review/小样本/未知早期 DSP/缺自然 overlap 或环境声拒绝其余实验。错 approval/contract/selection/输入/参考/模型 SHA、任意 caller 自签 registry/假 human 签名、错误身份或来源、已知 ancestor/hash 跨 split、缺必需本地模型/许可、伪 production claim 在评分前非零且有稳定 CAUSE；default strict 及 signed legacy 正负控不回归，不允许 env 绕过。
- [x] `node tools/experiments/continuous/run-oracle-routing.mjs --profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --manifest "$WESEP_CONTINUOUS_MANIFEST" --model "$WESEP_MODEL_DIR" --audio-dir "$WESEP_PRIVATE_AUDIO_DIR" --out evidence/continuous/oracle-routing-evaluation.json` 退出 0；在上游实际 frozen-pilot 与本地模型上完整跑三臂，不静默跳过，报告逐场景/最差组的单人失真、可适用重叠分离、误收、duration recall、onset/offset p95、延迟/重返、TSE 占空比、真实支持量/适用 CI与局限，以及批准预算逐项点估计/判定和 severe wrong-person 个案。experimentStatus=complete 表示实际运行与报告完备，允许 pilotDecision=no_go，不要求 production go 或总体充分性；缺臂、仅 fixture、整体未执行或报告缺失不满足本项。
- [x] `node --import tsx --test --test-name-pattern='identity-boundary-source-controls|pilot-p95-and-budget' test/oracle-routing.test.ts` 退出 0 且具名子测实际执行，核对实际输出：错误身份/非法或伪精确边界拒绝，但如实粗标签可用；natural 无 clean stems 不虚构 SI-SDRi/源依赖 retention/leakage，target absent SI-SDRi=null，oracle 同录音参考独立标记且不计实际注册成绩。目标单人逐样本等于输入、非目标零值且总帧/时间轴不变；新版 pilot p95 不是 legacy 累计/均值，不引入额外 unknown/SI-SDRi 预算门。
- [x] `node --import tsx --test --test-name-pattern='real-run-reproducibility' test/oracle-routing.test.ts` 退出 0 且真实输入子测实际执行、无相关 skip；实际驱动同一冻结输入 baseline 双跑并复核三臂，报告 approval/contract/selection/输入/参考/标签/recipe/source-group/模型/输出 SHA 与稳定指标一致，命令使用本版显式 exploratory-pilot profile，收据可复核。参数/标注/事件规则早于 heldout 锁定，重复仅作预注册复核，不调参、不改 heldout 选择；时间/路径/资源读数不参与稳定 digest。
- [x] `node --import tsx --test --test-name-pattern='scope-and-privacy' test/oracle-routing.test.ts` 退出 0；检查实际新增/变更内容及泄露注入负控，无音频、embedding、逐字转录或私有逐帧标签入库，无网络/生产 gate/src/npm 接口改动，报告明确 oracle 不是可部署检测器。

## DoD

已在真实已批准 frozen-pilot 输入上离线跑完三臂并实际复核同输入 baseline 双跑/三臂 SHA；时间轴、总帧数、目标单人逐样本直通与非目标置零有实际验证，模型失败没有混合 fallback。专用红先行、准入/身份/边界/无源/p95 负控、legacy 回归和真实复现收据齐全。报告批准预算逐项达成/失败、严重错人输出与支持量/局限，pilotDecision 可 no_go；experiment completion 不等于模型胜出、统计总体可靠或 deployment go。natural 无 clean stem 源依赖指标 null，缺自然 overlap/environment 或少独立样本只限制相应声明，不阻止 synthetic 机制实验；粗标签与未知 DSP 如实披露，不冒充人工逐帧真值/DSP-free。缺必需臂、真正身份/资产/模型/许可硬缺口或批准锁不符仍不完成并给具体 receipt；不可用缺口清单替代实际执行。不部署、不修改生产/src/npm，不创建任务5–6或 goal，私有原始/逐帧结果留仓外。

## Touches

- tools/experiments/continuous/run-oracle-routing.mjs (new)
- test/oracle-routing.test.ts (new)
- evidence/continuous/oracle-routing-evaluation.json (new)
- tasks/gap-oracle-overlap-routing-eval.md

## Approved Pilot Consumer Contract — continuous-exploratory-pilot-v1

WESEP_APPROVED_PILOT_SPEC 指向 `/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/approved-pilot-spec.json`，预期全文件 SHA-256=`41e0aa1dbc3300b0d3ef0a32899969b6ea645a8ca5bb47a7fd5367db1fdb9be0`、contractSha256=`afb48e189155034cb525555446d0c621d89c7c90f1e283f31d1a6d9aada6d9d4`。实际用户直接文字“1–6 确认；采用上述实验假设、pilot 预算和覆盖矩阵。”，messageUuid=`3a16e1e8-ac1d-4ddd-aeec-3fadbb7ba92c`、session=`91f35276-6abb-4524-92a7-54c7cbbd0ea9`、timestamp=`2026-12-30T22:52:45.366Z`。这是 assistant 对实际人工确认的记录，不是人类 Ed25519 签名；通过上游可信 pilot-contract 验 exact digest/scope/fixed selection，不能任意 caller 自签 registry、生成假人类签名或 env 绕过。本文记录给定摘要，实际 runner 须重算；旧 pending_review policy 与默认 legacy 严格门不擅改。

WESEP_CONTINUOUS_MANIFEST 消费上游本轮 frozen-pilot/pilotReady manifest，绑定实际 labels、recipe、approval/contract、selection 和 source-group SHA，不能用旧 enrollment-only 子集或 9 drafts 冒充冻结。reference3 primary、reference4 prespecified sensitivity；source1 calibration，source2 和原 B/C5/6 整组 fixed heldout；source6 不可注册评同源 B/C。已知同录音/ancestor/same bytes 传递闭包不能跨 split，辅助 source 先分组分 split 再混合，合成不增独立会话。既有素材不是新未接触 blindtest，报告 fixed heldout；旧跨 B/C/Libri 混合 drafts 由上游按预划 split 重建。直接消费已核验 560 索引 inventory 和 source-policy-review 私有分组/labels，不重复广扫历史或索要相同身份审核。16 Libri 同 speaker6930/chapter75918；EOT datasetgroup 不等于 speaker；未知身份保持 uncertain，不造同人 true，仅用身份依据明确的辅助 source，不强制全 zh。

保存版本 as-received source 合法，明确 sourceBoundary=stored-event/sourceProcessing=unverified；如需 additive manifest@2/labels@2，不改变 legacy@1 raw 的含义，不伪称 DSP-free 原麦克风。六项确认仅身份/粗区间，不是所有样本连续发声；身份 provenance 与活动/重叠边界 provenance 分字段。粗 ownership、constructed placement、工具辅助 VAD 研究标签可用于 pilot，冻结方法/参数并披露精度/uncertainty，不冒充人工逐帧真值；不得以同一受评 SV 为唯一身份真值。pilotReady/assumptionBased 不置 production labelsReliable/corpusSufficient 为 true。已接受假设不再当需人停车点，真实冲突/未知必要身份仍必须指出。

coverage 为 silence（既有无语音段与 digital zeros 分开）、environment（缺真实自然证据则 unverified）、P0 目标保留/失真、P1 非目标误收、P2 B→C/轮流、synthetic P3 -5/0/5/10dB、至少两个确认非目标 source 的 P4、目标出现→缺席→重返。natural 与 synthetic 分开统计，无自然 overlap/environment 不挡 synthetic；natural 无 stems 不造源依赖分离指标，target absent SI-SDRi=null。三臂均保留同输入有效样本帧/长度/时间轴，第三臂 P0 原样本直通，异常不 fallback；上游可构造输入不等于 runner 可改变冻结时间轴。

只采用批准数值：误收时长≤0.5s/非目标独占 active minute，误收 events≤6/listening hour 点估计；overall target duration recall≥0.90、P0≥0.95、P3≥0.85；onsetCutP95≤0.25s、offsetCutP95≤0.30s。明确错人输出逐例 severe failure，不能均值抵消。pilot-metrics.mjs 显式新版本输出 p95，保留 continuous-metrics@1 累计/均值语义；事件合并、自动标注、quantile 规则及所有参数在 candidate/heldout 评分前固定，待选参数仅 calibration，不按 heldout 调到过关。报告单位/分母/样本数、独立 source support 与重复 playback；unknown 单列但不加未批准 hard gate，noOp/polarity/幅度变化不是通用拒绝。budget-proposal.json/BUDGET-REVIEW 的生产小时 floors、至少5 components/3 speakers、额外 unknown gate、SI-SDRi≥3dB 等不是本轮 hard gate 来源。

experimentStatus=complete 只承载 required 三臂实际评分及报告完备，允许 pilotDecision=no_go；inferentialStatus=insufficient_evidence/部分 natural unverified 或 CI=null 必须解释，但不偷换成整体未执行，也不阻断其余已批准机制实验。不批准 production go；缺臂/真实资产或身份硬缺口不算完成。锁定 baseline 复跑只验证可复现性，不能作为多次挑结果的借口；稳定产物与易变计时/路径 receipt 分层。

## Execution Boundary

本轮直接用户确认已批准探索性 pilot；下述旧“仅立案/预算未批准/充分语料齐全才运行”属于历史，不作为后续 worker 全面停车理由。当前 ABI 编辑只写 body，不改 status/依赖/checkbox，不恢复、不晋升、不启动推理或评分；主会话另走恢复调度后，按本版契约实现并实际运行，无需重复六项身份/同一 pilot 批准。依赖冻结任务未完成不得抢跑，不看 heldout 反推参数。只用现有本地素材/权重，不新采集、不联网下载、不上传、不付费、不生产部署；缺模型/许可或真正身份事实要给精确路径/版本/SHA/搜索与失败收据，不笼统“素材不足”。不创建额外任务5–6或 goal。

## ApprovalChangeLog

2026-12-31 / continuous-exploratory-pilot-v1：活动 Proposal/Plan/AC/DoD/Boundary 显式切换已批准探索性 profile；六条 AC 仍全未勾，status/依赖原样，无执行或通过声明。旧生产式充分性/可靠逐帧人工真值/旧flat签名/全自然合成格齐备等不得继续作为本轮 active required 条款；default legacy 严格门保留。新版允许完整实际执行后 complete/no_go，不把 pilot/no_go 当 production 成功；统计推断不足另列，不是整体未执行。以下旧 required 文本与复用段保留审计，不抹去旧要求或伪造旧通过。

### Superseded gating requirements — original text, not active checklist

旧 Proposal 准入原文：依赖 gap-continuous-target-frozen-corpus，传递消费协议与充分语料；不依赖活动门校准任务，两项可并行。未批准并锁定 policy 前严禁候选评分及测试集评分，审批/版本/身份检查在评分前 fail-closed。本轮只授权创建任务与范围，不批准任何数值预算，worker 不得把创建请求当审批或自造审批。报告 go/no_go/insufficient_evidence，支持量充分且完整合规的 no_go 可完成；insufficient_evidence/not_evaluable 或缺样本不能完成，必须 park needs-human 列具体缺口。

AC2 原文：`node --import tsx --test --test-name-pattern='admission-negative-controls' test/oracle-routing.test.ts` 退出 0 且具名子测实际执行；实际 runner 对未批准/漂移 policy、输入/参考/模型身份 SHA 不符、缺可靠标签、无独立 test、支持量不足或缺本地模型/许可均非零返回稳定 CAUSE，评分前拒绝，合法正控通过。

AC3 原文：`node tools/experiments/continuous/run-oracle-routing.mjs --manifest "$WESEP_CONTINUOUS_MANIFEST" --policy "$WESEP_CONTINUOUS_POLICY" --model "$WESEP_MODEL_DIR" --audio-dir "$WESEP_PRIVATE_AUDIO_DIR" --out evidence/continuous/oracle-routing-evaluation.json` 退出 0；批准锁后在真实本地语料/模型上完整跑三臂，报告单人失真、重叠分离、边界、误收、TSE 占空比、支持量/CI及真实 go/no_go。insufficient_evidence/not_evaluable 或缺失臂不满足此项。

AC4 原文：`node --import tsx --test --test-name-pattern='identity-boundary-source-controls' test/oracle-routing.test.ts` 退出 0；具名子测断言错误身份和边界标签被拒绝、自然录音缺干净源不得产生虚构 SI-SDRi/retention/leakage、无目标 SI-SDRi=null、oracle 同录音参考独立标记不计实际注册成绩，目标单人输出逐样本等于输入且总帧数不变。

AC5 原文：`node --import tsx --test --test-name-pattern='real-run-reproducibility' test/oracle-routing.test.ts` 退出 0；子测实际驱动同一冻结输入 baseline 双跑并复核三臂，报告输入/参考/模型/policy/输出 SHA 与稳定指标一致，记录可复跑命令及执行收据；重复只作预注册复核，不调参或改测试集选择。

旧 DoD 原文：已在批准锁定 policy 下真实离线运行三臂并复核同输入 baseline 双跑 SHA，时间轴/帧数和单人逐样本直通有实际验证，模型失败没有混合回退；natural 无独立源不伪造分离指标。专用测试红先行、身份/边界/无源负控与真实复现收据齐全，脱敏报告可复核结论与支持量。充分证据的 no_go 可如实完成，不要求收益为正；缺样本、标签、模型或审批及 insufficient_evidence/not_evaluable 都必须保持未完成并 park needs-human 列具体缺口。只交实验上限证据，不部署、不自动创建任务 5–6 或 goal，不改变任何生产承诺。

旧 Execution Boundary 原文：本轮仅立案，AC 全部未勾，不执行实现/评分/晋升。预算审批与后续执行授权均不能由 worker 自造；未锁 policy 必须拒绝候选评分和测试集评分，数据不足不能以缺口报告冒充实验完成。

## Existing Material Reuse — 2026-12-31

本节为本版批准前历史原文，与 active approved pilot 冲突处由 ApprovalChangeLog 显式覆盖，不作为当前额外 required AC。

本节记录用户本轮的执行约束，仅补充 Plan/Execution Boundary，不新增 AC，不改变既有 AC/DoD、预算、身份、许可或 split 门语义。此次 ABI 更新只改正文，不勾 AC、不 done、不恢复、不晋升、不启动 worker，不创建任务 5–6 或改变 goal。此前立案/范围文字保留为历史；本节要求主动复用与构造，不把旧 schema 不兼容视为素材缺失结论，也不保证数据必然充分。

1. 先检索本项目历史会话中的既有授权/素材记录及相关 manifest/脚本，再定点核对本地字节的整文件 SHA-256、WAV 头、采样区间、raw/derived/processed 角色、祖先录音/原会话，以及 target/enrollment 身份依据。优先复用 voice-tse-round1 冻结数据、wesep-multireference-private 已验证 references、personal-vad-validation 已记录 raw 资产与同人 reference、parity 已有源。历史文字只作素材线索，不作为任务状态或 identity authority；最终用字节、manifest 与既有确认依据复核。严禁未检索便称素材不足，或仅把 legacy manifest 交给新 schema 校验失败就停车；应先做有依据的 legacy→continuous 转换。
2. 对上述已有授权素材，允许确定性裁剪、显式增益/混音、静音插入、顺序重排、长时间拼接及不同重叠比例/SNR 构造；这些是已有素材的合法合成扩展，不是新增采集授权。每个产物保留 parent IDs、采样区间、种子/规则、增益与整文件 SHA-256，并标 synthetic=true；原始自然素材仍按真实角色记录。不得复制 derived 充新独立会话、把 processed 当 raw、虚增目标身份或伪造身份确认。reference/calibration/test 共享祖先必须隔离；无法隔离时显式指出冲突并保持拒绝，不得暗中放行。复杂合成不能冒充自然录音或增加统计独立性。
3. 优先消费冻结 material inventory 及其可复现派生规则，复用已验证来源、分组与身份依据，不重新要求人提供已经存在的已授权数据。补齐元数据或复杂场景构造时保留上游 lineage，不另造无关 inventory。本地模型/权重/版本/许可缺资产与数据、真值标签、身份或覆盖缺口分别描述。synthetic 的独立源可追溯不代表 natural 获得干净源；natural 缺源仍按原契约输出 null 与原因，oracle 仍只是实验上限。
4. 构造权限仅适用于评分前的语料准备，不授权 runner 改变冻结输入时间轴：三臂仍用相同冻结输入/参考/模型，保持有效样本帧和总长度，单人原音逐样本直通、非目标置零不删帧、模型错误不回退混合。默认不新采集、不联网取得更多媒体、不上传、不付费，不自动批准预算，不提前评分；原预算批准锁、身份/许可、可靠独立真值、充分性、祖先隔离与冻结 split 门不放宽。媒体、私有 manifest、标签及其他既有私有数据仍留仓外，仓内只存允许的脱敏审计。
5. 仍有不可推导事实或不可满足覆盖时，逐项提交机器可复核缺口：已搜索会话/路径清单、现有 source 数量及 SHA、已尝试的转换/构造与规则、为何不成立及具体差多少；区分缺事实、缺资产、覆盖不足和审批未完成。不接受笼统“素材不足”，不允许伪造或降低原验收；任一原 required AC 未满足仍保持未完成。

## Execution Evidence — 2026-12-31

Implementation isolated in /data/home/yale/work/wesep-js-worktrees/gap-oracle-overlap-routing-eval, branch task/gap-oracle-overlap-routing-eval. Source commits: a8c664d (dedicated red), 340434e (implementation), b37f03e (independent-audit fixes); evidence commit f4c70fd62dcb8c3ab4061bc3c739e8e8496f412e. No src/npm/production/weights/upstream contract edits. All four declared Touches remain sufficient.

AC1: Before implementation, `node --import tsx --test --test-name-pattern=oracle-routing-red-first test/oracle-routing.test.ts` exited1, 0 pass/1 fail/0 skip, named assertion `three-arm oracle routing mechanism must exist before acceptance` (a8c664d). Final full dedicated file exited0:11 pass/0 fail/1 skip with approved inputs and WESEP_ORACLE_VERIFY_AUDIO_DIR pointing to retained actual outputs. The sole opt-in real-run skip is NOT used as AC5 proof; the exact AC5 command separately executed real inference and passed with zero skips (below). Tests cover all three arms, valid frame counts/absolute timeline, exact solo passthrough, non-target zeroing, and model errors without fallback. Additional executed-block-duty counterexample passes: a 20ms selected mask in a 2s block reports actual model duty1, not .01; routed mask fraction is separately exposed.

AC2: Exact admission-negative-controls pattern exited0:4 pass/0 fail/0 skip, actual approved frozen-pilot/model positive plus authority, content, identity/split/byte/reference, missing/corrupt model and missing/rehashed fake license refusals. Existing signed legacy positive/negative subcommand executed16/16, zero skip. No caller trust registry or environment bypass. With NODE_OPTIONS=--no-experimental-strip-types the same admission pattern also passed4/4; bare-node CLI registers the existing tsx loader before TS imports. Unknown DSP, truthful 20ms tool-assisted labels, pending legacy production policy and absent natural overlap/environment do not reject the approved pilot.

AC3: The exact declared bare-node CLI, explicit `--profile exploratory-pilot`, actual approved spec/frozen manifest/local model, repository-external private audio directory, and declared public output exited0. Evaluated all16 non-enrollment records (3 calibration,13 fixed-heldout), both prespecified references (primary3; sensitivity4 first10s prespecified model-cap), all3 arms =96 outputs/repetition. Two real repetitions =192 stored .f32 outputs in this invocation; no skipped arms. Public report evidence/continuous/oracle-routing-evaluation.json is449219 bytes, whole-file SHA256 bb9d8e1ee8b013f5a87bc025f0e9e7dd3048cef443255ce336a6e8e255d47ade, stableSha256 b79585a15c5b4a8aff6b8aa3d352e2848e75a5230ebd1a3db56777c4e893d4f9. Both per-repeat digest52c4e210ad1b85f4cd1ad7a2a9aed3aa8311b1bdfe0d53a7d75235c55bc00c7b. Report contains204 aggregate scenario/split/reference/arm groups, worst groups, seven approved budget readings and decisions, and48 severe energy/ownership-proxy cases across both references (not new human intelligibility confirmation).

Primary fixed-heldout: baseline target recall .7278170931, P0 .7538802661, P3 .6652892562, false-keep21.1152416357 s/non-target-active-minute and683.1683168317 events/listening-hour, actual valid-context TSE duty .7442244224, solo distortion NMSE1.3971936678. Oracle target-gate keeps recall .7278170931, false-keeps0, duty .4719471947. Overlap-only arm: recall .9553620033, P0 .9977827051, P3 .8367768595, false-keeps0, solo distortion0, onset/offset p95 .06/.06 seconds, actual duty .1320132013 (routed mask fraction .0323432343). Therefore experimentStatus=complete but pilotDecision=no_go: primary P3 .8367768595 is below approved .85. No threshold/reference/subset tuned to fix this. productionGo=false, inferentialStatus=insufficient_evidence, CI=null with explicit grouping/small-exposed-pilot reason. Heldout measured support121.2 playback seconds,36.74 target-tool-active seconds,16.14 exclusive non-target seconds,1.5 unknown seconds; repetition is not added independent support. Global frozen inventory remains7 selected source regions/6 known grouping components/70.8 source seconds, not certified independent sessions. Natural overlap/environment stay unverified; natural source-dependent metrics and target-absent SI-SDRi are null. Report explicitly distinguishes energy activity proxies, coarse identity/ownership provenance, and oracle upper bound from a deployable detector.

AC4: Exact identity-boundary-source-controls|pilot-p95-and-budget pattern exited0:3 pass/0 fail/0 skip. The actual-output subtest re-read and hashed every192 stored output files, verified frame counts and every third-arm target-solo/non-target sample, actual natural/absent source-metric nulls; p95 and seven-item budget decisions were rederived from private cut samples. Illegal/false-precision boundaries, wrong identity provenance and source6 enrollment are refused. No same-recording oracle reference is used or counted as actual enrollment; the report explicitly marks this.

AC5: Exact `node --import tsx --test --test-name-pattern=real-run-reproducibility test/oracle-routing.test.ts` with actual approved inputs and WESEP_ORACLE_REAL_RUN=1 exited0:1 pass/0 fail/0 skip (897999ms). It drove a separate real-model invocation with another full2 repetitions,192 outputs, and compared all stable report/arm/output hashes with the AC3 report: identical b79585... stable digest and bb9d8... full report SHA. Both runs use identical pre-inference durable lock file SHA256 9a069dbb714d50099a5551d660ea6d05dbdfa53d6a839b9453f2e3409f8d68db; model ONNX257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712, CPU ORT/threads1. Approval/contract/selection/manifest/labels/recipe/source-group/reference/model/license/source implementation/output identities are bound. No fitted/tunable parameter search; calibration processed before fixed heldout, all conventions/reference caps/output activity/event merging/quantile locked before inference. Timing/paths/process fields live only in private receipt, not stable identity.
Retained private receipts: /data/home/yale/.local/share/wesep-continuous-private/oracle-routing-20261231-run2/receipt.json SHA256 f0a73a42c0de58c9cd2023bfa036df11e5b2071746a025d3664cfbe0ec759374 (measured execution878.2119s); /data/home/yale/.local/share/wesep-continuous-private/oracle-routing-20261231-repro2/receipt.json SHA256 b9ccfdbc66974c2b04e753dea1af32686cf39b58da73c8b904db7c6c377c4fcc (897.2575s). Durations are receipts, not speed/production-envelope claims. Repro job was briefly queued behind producer publication; no result selection or parameter change.

AC6: Exact scope-and-privacy pattern exited0:1 pass/0 fail/0 skip on actual changed/committed contents. Public artifact is closed aggregate shape; unknown fields and rehashed nested labels/transcript injection into formerly scalar fields are rejected. Media/raw output/embeddings/private per-frame labels remain outside Git. Private destinations in both primary and any linked checkout are rejected. `npm run typecheck` exited0. No network/download/upload/new capture/production deployment or full suite/fan-in invoked by this worker.

Independent fresh-context audit found five genuine lifecycle/privacy/duty/checkout-boundary/TS-loading issues; pre-fix partial jobs were explicitly stopped (CLI143, test1), retained outside git and NOT accepted as evidence. b37f03e corrected all five before the accepted runs. Bounded independent re-verification passed6 focused tests with0 skips; final report-backed boundary/p95/privacy recheck passed4/4,0 skips, independently re-reading192 outputs and rejecting rehashed scalar injections. All five findings closed within reviewed scope.

Driver verification: required --verify-run exited0 but classification=not-evaluated, reason=no-scoped-command-declared, exitCode=null,mustFix=[]; required --verify-rerun exited0 but state=not-evaluated,reason=verify-state-missing,fellBackToScopedGate=true,exitCode=null. Neither is a scoped pass; no green gate cache written. Required registry --check exited1 with known-sample supervisor-bus-identity.sh missing/carrier plugin/scripts/quay-deliver.ts; pristine develop archive reproduced same exit1. --scan reports0 references in25 carriers,universe0; plugin/scripts carrier is absent in develop. Following verified cross-project lesson registry-bare-filename-scan-check-reds-outside-quay-repo.md (2026-12-18), this is non-Quay-shape baseline not-applicability, not a fixed or passing registry gate, and no fake carrier/waiver/plugin patch was added. Develop was merged; committed anti-drift check passed3 actual implementation/evidence files within4 declared Touches before this ABI write; worker will rerun the exact hard check after importing this task commit. Full suite/fan-in and done adjudication remain the worker-driver's responsibility.

## ADR-007 Axis Record

该轴仍暗,理由:本任务实际测量离线研究路由与样本级不变量，未运行架构暗轴仪器，不声称 L_D/L_G 改善。
