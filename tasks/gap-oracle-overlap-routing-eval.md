---
id: gap-oracle-overlap-routing-eval
title: Oracle活动与重叠标签下的分流可达收益评估
status: todo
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

交付 oracle 活动与重叠真值标签下的离线分流收益上限实验，不实现真实检测器、不部署。相同输入/参考/模型比较三臂：全部 VAD 语音跑 WeSep；oracle target gate+WeSep；oracle 非目标静音、目标单人原音直通、仅目标重叠跑 WeSep。oracle 真值只代表实验上限，不可宣称生产可达或可部署。测目标单人失真、重叠 SI-SDRi/retention/leakage、边界、误收与 TSE 占空比；natural 没有干净独立源不能虚构分离指标，无目标 SI-SDRi=null。

时间轴、有效样本帧和长度不变，禁止变长去静音拼接；目标单人原音直通逐样本不变，非目标静音不删帧。模型错误不能 fallback 原始混合。以同输入 baseline 双跑及可复核 SHA 绑定模型、参考、策略与输出身份；重复运行只复核锁定结果，不调参、不看测试后反推预算。

依赖 gap-continuous-target-frozen-corpus，传递消费协议与充分语料；不依赖活动门校准任务，两项可并行。未批准并锁定 policy 前严禁候选评分及测试集评分，审批/版本/身份检查在评分前 fail-closed。本轮只授权创建任务与范围，不批准任何数值预算，worker 不得把创建请求当审批或自造审批。报告 go/no_go/insufficient_evidence，支持量充分且完整合规的 no_go 可完成；insufficient_evidence/not_evaluable 或缺样本不能完成，必须 park needs-human 列具体缺口。

<!-- dedup-ref --> gap-p0-p3-evidence-runner 与 gap-extract-quality-diagnostics 是已 done 复用基线，不重立、不扩写、不增加额外依赖。Granularity: none found；ABI 机制与路径搜索无重复，主会话反馈粒度仪器 peers=[]、mentions=[]。separate：oracle 上限与真实活动门是不同可独立验收实验，不因并行收益而拆分。

本次仅创建 todo，不执行/晋升。后续代码仅限 tools/experiments/continuous 离线工具及列明测试/脱敏证据；生产应用、src 公共 API/npm 流式承诺不变。只用现有授权本地数据/模型，模型身份/许可须锁定；禁止联网下载、补采扩大语料、上传私人音频或付费托管。所有音频、embedding、逐字转录及逐帧真值留仓外，仓库只含脱敏聚合。不自动创建任务 5–6 或 goal。

## Plan

1. 先写 oracle-routing 专用测试记录实现前命名行为断言失败，再实现时间轴保持、三臂路由和准入校验，不以既有全套绿替代红先行。
2. 核对冻结 manifest、独立可靠活动/重叠标签、注册来源、输入/参考/模型 SHA 与许可；复用 policy 锁检查，无审批、身份不符、缺标签/支持量直接拒绝，不静默跳过。
3. 批准锁后才实际运行同输入三臂，目标单人直通保留原样本，模型臂失败即失败，不回退混合。natural 与独立源 synthetic 分开，指标按协议适用性输出，缺源用 null 和原因。
4. 同一 baseline 双跑并绑定 SHA，另复核三臂稳定产物与关键指标；报告分场景、支持量、CI、最差会话及 go/no_go/insufficient_evidence，禁止用 oracle 上限代替真实检测器表现或产品承诺。

## Acceptance Criteria

- [ ] `node --import tsx --test test/oracle-routing.test.ts` 退出 0；记录同一专用测试实现前具名断言红与实现后绿，覆盖三臂、固定时间轴/有效帧、逐样本单人直通、非目标零值及模型错误不回退原混合。
- [ ] `node --import tsx --test --test-name-pattern='admission-negative-controls' test/oracle-routing.test.ts` 退出 0 且具名子测实际执行；实际 runner 对未批准/漂移 policy、输入/参考/模型身份 SHA 不符、缺可靠标签、无独立 test、支持量不足或缺本地模型/许可均非零返回稳定 CAUSE，评分前拒绝，合法正控通过。
- [ ] `node tools/experiments/continuous/run-oracle-routing.mjs --manifest "$WESEP_CONTINUOUS_MANIFEST" --policy "$WESEP_CONTINUOUS_POLICY" --model "$WESEP_MODEL_DIR" --audio-dir "$WESEP_PRIVATE_AUDIO_DIR" --out evidence/continuous/oracle-routing-evaluation.json` 退出 0；批准锁后在真实本地语料/模型上完整跑三臂，报告单人失真、重叠分离、边界、误收、TSE 占空比、支持量/CI及真实 go/no_go。insufficient_evidence/not_evaluable 或缺失臂不满足此项。
- [ ] `node --import tsx --test --test-name-pattern='identity-boundary-source-controls' test/oracle-routing.test.ts` 退出 0；具名子测断言错误身份和边界标签被拒绝、自然录音缺干净源不得产生虚构 SI-SDRi/retention/leakage、无目标 SI-SDRi=null、oracle 同录音参考独立标记不计实际注册成绩，目标单人输出逐样本等于输入且总帧数不变。
- [ ] `node --import tsx --test --test-name-pattern='real-run-reproducibility' test/oracle-routing.test.ts` 退出 0；子测实际驱动同一冻结输入 baseline 双跑并复核三臂，报告输入/参考/模型/policy/输出 SHA 与稳定指标一致，记录可复跑命令及执行收据；重复只作预注册复核，不调参或改测试集选择。
- [ ] `node --import tsx --test --test-name-pattern='scope-and-privacy' test/oracle-routing.test.ts` 退出 0；检查实际新增/变更内容及泄露注入负控，无音频、embedding、逐字转录或私有逐帧标签入库，无网络/生产 gate/src/npm 接口改动，报告明确 oracle 不是可部署检测器。

## DoD

已在批准锁定 policy 下真实离线运行三臂并复核同输入 baseline 双跑 SHA，时间轴/帧数和单人逐样本直通有实际验证，模型失败没有混合回退；natural 无独立源不伪造分离指标。专用测试红先行、身份/边界/无源负控与真实复现收据齐全，脱敏报告可复核结论与支持量。充分证据的 no_go 可如实完成，不要求收益为正；缺样本、标签、模型或审批及 insufficient_evidence/not_evaluable 都必须保持未完成并 park needs-human 列具体缺口。只交实验上限证据，不部署、不自动创建任务 5–6 或 goal，不改变任何生产承诺。

## Touches

- tools/experiments/continuous/run-oracle-routing.mjs (new)
- test/oracle-routing.test.ts (new)
- evidence/continuous/oracle-routing-evaluation.json (new)
- tasks/gap-oracle-overlap-routing-eval.md

## Execution Boundary

本轮仅立案，AC 全部未勾，不执行实现/评分/晋升。预算审批与后续执行授权均不能由 worker 自造；未锁 policy 必须拒绝候选评分和测试集评分，数据不足不能以缺口报告冒充实验完成。

## Existing Material Reuse — 2026-12-31

本节记录用户本轮的执行约束，仅补充 Plan/Execution Boundary，不新增 AC，不改变既有 AC/DoD、预算、身份、许可或 split 门语义。此次 ABI 更新只改正文，不勾 AC、不 done、不恢复、不晋升、不启动 worker，不创建任务 5–6 或改变 goal。此前立案/范围文字保留为历史；本节要求主动复用与构造，不把旧 schema 不兼容视为素材缺失结论，也不保证数据必然充分。

1. 先检索本项目历史会话中的既有授权/素材记录及相关 manifest/脚本，再定点核对本地字节的整文件 SHA-256、WAV 头、采样区间、raw/derived/processed 角色、祖先录音/原会话，以及 target/enrollment 身份依据。优先复用 voice-tse-round1 冻结数据、wesep-multireference-private 已验证 references、personal-vad-validation 已记录 raw 资产与同人 reference、parity 已有源。历史文字只作素材线索，不作为任务状态或 identity authority；最终用字节、manifest 与既有确认依据复核。严禁未检索便称素材不足，或仅把 legacy manifest 交给新 schema 校验失败就停车；应先做有依据的 legacy→continuous 转换。
2. 对上述已有授权素材，允许确定性裁剪、显式增益/混音、静音插入、顺序重排、长时间拼接及不同重叠比例/SNR 构造；这些是已有素材的合法合成扩展，不是新增采集授权。每个产物保留 parent IDs、采样区间、种子/规则、增益与整文件 SHA-256，并标 synthetic=true；原始自然素材仍按真实角色记录。不得复制 derived 充新独立会话、把 processed 当 raw、虚增目标身份或伪造身份确认。reference/calibration/test 共享祖先必须隔离；无法隔离时显式指出冲突并保持拒绝，不得暗中放行。复杂合成不能冒充自然录音或增加统计独立性。
3. 优先消费冻结 material inventory 及其可复现派生规则，复用已验证来源、分组与身份依据，不重新要求人提供已经存在的已授权数据。补齐元数据或复杂场景构造时保留上游 lineage，不另造无关 inventory。本地模型/权重/版本/许可缺资产与数据、真值标签、身份或覆盖缺口分别描述。synthetic 的独立源可追溯不代表 natural 获得干净源；natural 缺源仍按原契约输出 null 与原因，oracle 仍只是实验上限。
4. 构造权限仅适用于评分前的语料准备，不授权 runner 改变冻结输入时间轴：三臂仍用相同冻结输入/参考/模型，保持有效样本帧和总长度，单人原音逐样本直通、非目标置零不删帧、模型错误不回退混合。默认不新采集、不联网取得更多媒体、不上传、不付费，不自动批准预算，不提前评分；原预算批准锁、身份/许可、可靠独立真值、充分性、祖先隔离与冻结 split 门不放宽。媒体、私有 manifest、标签及其他既有私有数据仍留仓外，仓内只存允许的脱敏审计。
5. 仍有不可推导事实或不可满足覆盖时，逐项提交机器可复核缺口：已搜索会话/路径清单、现有 source 数量及 SHA、已尝试的转换/构造与规则、为何不成立及具体差多少；区分缺事实、缺资产、覆盖不足和审批未完成。不接受笼统“素材不足”，不允许伪造或降低原验收；任一原 required AC 未满足仍保持未完成。
