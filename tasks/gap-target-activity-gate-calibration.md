---
id: gap-target-activity-gate-calibration
title: 中文目标活动门的离线校准与误收召回验证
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

在冻结中文持续输入语料上比较 VAD 全保留基线、中文适用声纹短窗 SV、离线 diarization+注册身份匹配，交付离线目标活动门校准及误收/召回证据，不写生产 gate。中文适用 target-VAD 仅可选；没有适用权重时不下载、不冒充已有能力。个人 VAD v1 中文不适配，不能只调阈值宣称可用。必需模型须已在本地，身份 SHA、版本与许可锁定，缺资产 park needs-human，严禁联网。

依赖 gap-continuous-target-frozen-corpus，传递消费协议与已批准 policy。未批准锁定质量预算、错 SHA、无独立 test 或样本不足均禁止任何候选评分和测试集评分，稳定 CAUSE 非零拒绝。本轮仅授权立案与范围，并未批准任何数值预算，worker 不得将创建请求当审批。只用 calibration 选择窗口、迟滞、hangover、多参考及有限缓存策略，记录全部参数后冻结；test 仅按锁版本做一次最终评估，不看 test 再反推阈值。训练、校准、测试严格区分。

unknown 是合法结果，重叠活动分数不代表 clean 保证；独立说话人标签不能以同一个 SV 输出作为唯一真值。逐帧分数、音频、embedding、逐字转录留仓外，仓库只存脱敏聚合；支持 --rebuild 从私有已记录分数重建派生报告，不重新推理、不重新读取 test 评分。完整合规且支持量充分的 go/no_go 均可完成实验；insufficient_evidence 或 not_evaluable 不能完成，必须保留未满足 AC 并 park。

<!-- dedup-ref --> gap-p0-p3-evidence-runner 与 gap-extract-quality-diagnostics 是已 done 复用基线，不重立、不扩写、不添加额外依赖。Granularity: none found；ABI 机制与路径搜索无重复，主会话反馈粒度仪器 peers=[]、mentions=[]。separate：活动门校准有独立策略冻结与评估验收，与 oracle 上限实验是不同交付物。

本次仅创建 todo，不执行/晋升。后续实现限定 tools/experiments/continuous 离线工具及列明测试/脱敏证据；生产应用、src 公共 API、npm 流式承诺不变，不上传私人音频、不调用付费托管、不采集/下载扩大语料。

## Plan

1. 先编写 target-activity-gates 专用测试，记录实现前具名行为断言失败，再实现 policy 校验与 runner，不用既有套件绿代替红先行。
2. 校验已冻结语料、可靠独立标签、模型身份/许可及批准锁，拒绝缺失而非静默跳过必需 baseline/SV/diarization；可选 target-VAD 的不可用单独说明。
3. 仅在 calibration 比较参数，冻结候选配置及 SHA；test 访问前重新核准评分锁，记录一次最终评估收据。按场景给误收率、事件、召回、边界、延迟、unknown/拒绝率、最差会话及 CI/支持量。
4. 将逐帧分数和推理收据写仓外 private-out，报告绑定 manifest/policy/model/策略 SHA；--rebuild 仅重建聚合与结论。资源或证据不足列具体缺口并 park，不放宽规范、不写生产配置。

## Acceptance Criteria

- [ ] `node --import tsx --test test/target-activity-gates.test.ts` 退出 0；记录专用测试实现前具名断言红和实现后绿，覆盖窗口/迟滞/hangover/多参考/有限缓存、unknown、中文适配以及独立标签，不只复用既有全套。
- [ ] `node --import tsx --test --test-name-pattern='admission-negative-controls' test/target-activity-gates.test.ts` 退出 0 且具名子测实际执行；实际 runner 对未批准 policy、阈值或模型 SHA 漂移、无独立 test、样本不足、缺必需模型/许可均非零且输出稳定 CAUSE，拒绝发生在评分前，正控通过。
- [ ] `node tools/experiments/continuous/run-activity-gates.mjs --manifest "$WESEP_CONTINUOUS_MANIFEST" --policy "$WESEP_CONTINUOUS_POLICY" --models "$WESEP_CONTINUOUS_MODELS" --private-out "$WESEP_PRIVATE_RESULTS" --out evidence/continuous/activity-gate-evaluation.json` 退出 0；在实际本地模型与充分冻结语料上完整运行 VAD 全保留/SV/diarization 三类必需臂，不能静默跳过，报告各场景、最差会话、CI、支持量和锁定身份，结论为充分证据的 go/no_go；缺失或 insufficient_evidence/not_evaluable 不满足此项。
- [ ] `node --import tsx --test --test-name-pattern='calibration-test-isolation' test/target-activity-gates.test.ts` 退出 0；具名测试核对实际运行收据：只在 calibration 调参，策略冻结早于 test，一次最终 test 评估绑定同一锁版本；重用 test 调参、同一 SV 冒充唯一真值及未锁访问均被非零拒绝。
- [ ] `node tools/experiments/continuous/run-activity-gates.mjs --manifest "$WESEP_CONTINUOUS_MANIFEST" --policy "$WESEP_CONTINUOUS_POLICY" --models "$WESEP_CONTINUOUS_MODELS" --private-out "$WESEP_PRIVATE_RESULTS" --out evidence/continuous/activity-gate-evaluation.json --rebuild` 退出 0；从已记录私有分数重建得到相同稳定指标/结论摘要，无新推理、无第二次 test 评分，缺失或篡改分数时非零拒绝。
- [ ] `node --import tsx --test --test-name-pattern='scope-and-privacy' test/target-activity-gates.test.ts` 退出 0；对实际新增/变更内容审计及泄露注入负控均通过，仓内仅脱敏聚合，无逐帧分数/音频/embedding/逐字转录，无网络调用或生产 gate/src/npm 接口变更。

## DoD

真实本地 baseline/SV/diarization 在批准锁定 policy 与充分独立语料上完成实际调用，校准与一次最终 test 的顺序、身份、参数和收据可复核；专用测试红先行和负控实际通过，--rebuild 不触发新评分即可重建稳定读数。结论允许充分证据的 no_go，不强求实验胜出；insufficient_evidence/not_evaluable、缺模型/许可/可靠标签或支持量不足一律不能 done，park needs-human 并具体列缺口。原始与逐帧数据全在仓外，不把离线策略部署生产，不改变公共 API 或流式承诺。

## Touches

- tools/experiments/continuous/run-activity-gates.mjs (new)
- tools/experiments/continuous/activity-policy.mjs (new)
- test/target-activity-gates.test.ts (new)
- evidence/continuous/activity-gate-evaluation.json (new)
- tasks/gap-target-activity-gate-calibration.md

## Execution Boundary

本轮仅立案，所有 AC 未勾，不执行实现或晋升，不创建额外任务/goal。预算审批是独立真实证据，创建请求不是审批；未锁不得候选评分或测试集评分，缺资产禁止联网补齐。