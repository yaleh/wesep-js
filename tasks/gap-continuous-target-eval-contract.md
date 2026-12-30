---
id: gap-continuous-target-eval-contract
title: 持续目标语音过滤的数据协议、指标与锁定质量预算
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on: []
---
## Proposal

交付持续目标语音过滤的独立离线评测协议、指标实现与质量预算准入检查，而非候选效果评估。manifest 定义 raw/derived/processed 角色、整文件 SHA 与采样区间、祖先录音与原会话、目标身份及注册来源，enrollment/calibration/test 按原会话分组，synthetic/natural 明确分开。处理后的 TSE 输出不得冒充 raw 输入。

指标明确定义非目标错放秒/非目标活跃分钟、错放事件/监听小时及事件合并规则、目标召回、开头/结尾切断、延迟、unknown/拒绝率；有独立源才计算 SI-SDRi/retention/leakage，无目标 SI-SDRi=null。noOp 是诊断，不是通用质量拒绝规则。policy 提供待审核质量预算、数据充分性、置信区间与支持量要求、评分准入、仅 calibration 调参与 test 锁后读取规则，不填未经批准的小时数或阈值。

本任务完成定义是可审阅提案及实际运行的校验/拒绝机制；预算未批准时明确 pending_review，不要求人类已经批准，也不因此阻碍协议工具交付。审批证据必须来自真实授权审查，worker 不得自造；未批准或版本漂移必须以稳定 CAUSE 拒绝任何候选评分及测试集评分。

<!-- dedup-ref --> 仅复用已 done 的 gap-p0-p3-evidence-runner 与 gap-extract-quality-diagnostics 为指标/诊断基线，不重立、不扩写，不增加依赖。Granularity: none found；ABI 机制与路径搜索无重复，主会话反馈 0.39.0 粒度仪器 peers=[]、mentions=[]。协议、语料冻结、活动门和 oracle 分流是独立验收交付物，非按代码体量拆分。

本次授权仅创建 todo 任务，未授权执行或晋升；以下为后续另获执行授权后的契约。实现仅限 tools/experiments/continuous 离线工具及列明的测试、文档和脱敏证据；生产应用、src 公共 API 与 npm 流式承诺不变。只用已授权本地数据和本地模型，不联网下载、不上传私人音频、不调用付费托管，不自行采集或扩大语料。原始/派生音频、embedding、逐字转录及私有 manifest 留在仓库外；不足时留未满足 AC 并 park needs-human，列明具体缺口。

## Plan

1. 先写专用测试并记录实现前命名行为断言失败，随后实现 schema、manifest 校验与纯指标，不以既有全套绿替代红先行。
2. 将会话祖先去重、角色与 SHA 校验、指标分母/事件合并/无目标规则写成版本化协议；把预算、充分性和置信区间要求形成可审阅提案。
3. 实现 policy 锁检查，绑定 policy 内容摘要、审查证据及版本；仅 calibration 可调参，锁后改变阈值或读取 test 再反推阈值必须拒绝。fixture 审批只在隔离测试中有效，不得充当实际审批。
4. 对现有已授权本地元数据真实调用 validate-manifest，报告元数据有效性与语料充分性是不同状态。记录缺口不声称语料达标；本任务不运行任何候选评分。

## Acceptance Criteria

- [ ] `node --import tsx --test test/continuous-eval-contract.test.ts` 退出 0；证据记录同一专用测试在实现前的命名断言失败与实现后通过，覆盖 raw/derived/processed、采样区间、祖先录音、身份和注册来源，而不是只记录旧套件绿。
- [ ] `node --import tsx --test --test-name-pattern='manifest-negative-controls' test/continuous-eval-contract.test.ts` 退出 0，且命名子测实际执行；错误 role、错误 SHA、enrollment/calibration/test 共享祖先录音均令被测校验器非零退出并返回稳定 CAUSE，合法 fixture 正控通过。
- [ ] `node --import tsx --test --test-name-pattern='metrics-contract' test/continuous-eval-contract.test.ts` 退出 0；确定性断言覆盖两种错放率的分母、事件合并、召回、开尾切断、延迟、unknown/拒绝率、独立源指标，无目标 SI-SDRi 严格为 null，noOp 不被当通用拒绝。
- [ ] `node --import tsx --test --test-name-pattern='policy-positive-negative' test/continuous-eval-contract.test.ts` 退出 0；隔离 fixture 的合法锁正控通过，未批准锁、伪造审批、阈值漂移、锁版本不符及 test 调参均被实际 CLI 以非零码和稳定 CAUSE 拒绝，未进入评分或读取测试音频。
- [ ] `node tools/experiments/continuous/validate-manifest.mjs --manifest "$WESEP_CONTINUOUS_MANIFEST" --out evidence/continuous/protocol-audit.json` 在现有已授权本地真实元数据上实际调用；结构/身份有效时退出 0，审计明确区分 metadataValid 与 corpusSufficient，记录支持量/场景缺口且不要求本任务语料已经充分。没有可用真实元数据或校验失败时保留该项未勾并 park，不拿 fixture 冒充真实调用。
- [ ] `node tools/experiments/continuous/check-policy-lock.mjs --policy "$WESEP_CONTINUOUS_POLICY"` 对实际 pending_review 提案非零退出并输出 `CAUSE=policy-not-locked`；专用 policy-positive-negative 测试证明只在真实审批绑定完整时才准入。文档与 protocol-audit 明示 pending_review、尚未评分，拒绝不被写成预算已批准。
- [ ] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/continuous-eval-contract.test.ts` 退出 0，检查实际新增/变更内容不触及生产应用/src/npm 接口，不将音频、embedding、逐字转录或私有 manifest 写入仓库，包含泄露注入负控。

## DoD

协议、schema 与可执行校验器实际处理过现有授权本地元数据，并有可复核命令、退出码、身份摘要及 fixture 正负控证据。可审阅预算明确 pending_review；协议工具交付不等于审批完成或语料充分，未锁评分确实被拒绝，未做任何候选/测试集评分。专用测试红先行、类型检查和隐私/范围检查都有真实读数；真实元数据不存在时不能以计划或缺口清单替代调用证据，保持未完成并列明需要的元数据。仓库只提交文档、工具、测试与脱敏审计，不改生产行为。

## Touches

- tools/experiments/continuous/manifest.schema.json (new)
- tools/experiments/continuous/validate-manifest.mjs (new)
- tools/experiments/continuous/metrics.mjs (new)
- tools/experiments/continuous/quality-policy.schema.json (new)
- tools/experiments/continuous/quality-policy.proposal.json (new)
- tools/experiments/continuous/check-policy-lock.mjs (new)
- docs/experiments/continuous-target-filtering.md (new)
- test/continuous-eval-contract.test.ts (new)
- evidence/continuous/protocol-audit.json (new)
- tasks/gap-continuous-target-eval-contract.md

## Execution Boundary

本次仅立案，所有 AC 保持未勾，不运行实现、实验或晋升。未来执行若缺数据、身份确认、审批或本地资产，必须报告具体缺口，不伪造证据、不放宽验收；预算审批前只允许协议工具验证及元数据整理。