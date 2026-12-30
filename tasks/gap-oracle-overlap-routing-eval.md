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