---
id: gap-continuous-target-eval-contract
title: 持续目标语音过滤的数据协议、指标与锁定质量预算
status: needs-human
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

- [x] `node --import tsx --test test/continuous-eval-contract.test.ts` 退出 0；证据记录同一专用测试在实现前的命名断言失败与实现后通过，覆盖 raw/derived/processed、采样区间、祖先录音、身份和注册来源，而不是只记录旧套件绿。
- [x] `node --import tsx --test --test-name-pattern='manifest-negative-controls' test/continuous-eval-contract.test.ts` 退出 0，且命名子测实际执行；错误 role、错误 SHA、enrollment/calibration/test 共享祖先录音均令被测校验器非零退出并返回稳定 CAUSE，合法 fixture 正控通过。
- [x] `node --import tsx --test --test-name-pattern='metrics-contract' test/continuous-eval-contract.test.ts` 退出 0；确定性断言覆盖两种错放率的分母、事件合并、召回、开尾切断、延迟、unknown/拒绝率、独立源指标，无目标 SI-SDRi 严格为 null，noOp 不被当通用拒绝。
- [x] `node --import tsx --test --test-name-pattern='policy-positive-negative' test/continuous-eval-contract.test.ts` 退出 0；隔离 fixture 的合法锁正控通过，未批准锁、伪造审批、阈值漂移、锁版本不符及 test 调参均被实际 CLI 以非零码和稳定 CAUSE 拒绝，未进入评分或读取测试音频。
- [ ] `node tools/experiments/continuous/validate-manifest.mjs --manifest "$WESEP_CONTINUOUS_MANIFEST" --out evidence/continuous/protocol-audit.json` 在现有已授权本地真实元数据上实际调用；结构/身份有效时退出 0，审计明确区分 metadataValid 与 corpusSufficient，记录支持量/场景缺口且不要求本任务语料已经充分。没有可用真实元数据或校验失败时保留该项未勾并 park，不拿 fixture 冒充真实调用。
- [x] `node tools/experiments/continuous/check-policy-lock.mjs --policy "$WESEP_CONTINUOUS_POLICY"` 对实际 pending_review 提案非零退出并输出 `CAUSE=policy-not-locked`；专用 policy-positive-negative 测试证明只在真实审批绑定完整时才准入。文档与 protocol-audit 明示 pending_review、尚未评分，拒绝不被写成预算已批准。
- [x] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/continuous-eval-contract.test.ts` 退出 0，检查实际新增/变更内容不触及生产应用/src/npm 接口，不将音频、embedding、逐字转录或私有 manifest 写入仓库，包含泄露注入负控。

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

## Execution Evidence

以下记录来自协调者提供的执行及独立复核结果；本次 ABI 写回未重新运行测试。红先行提交 4ff79f4：专用测试实际退出 1，0 pass / 20 fail，含命名 versioned-schema 断言失败。最终独立复核提交 a2f9cb44f68045d67cf00dfe940324f0a3d697e2：完整专用测试 45/45；manifest-negative-controls 18/18、metrics-contract 5/5、policy-positive-negative 16/16、scope-and-privacy 5/5，各退出 0、无 skip/fail；npm run typecheck 退出 0。owner scope evaluated=true，覆盖 9 paths。独立审计发现的 inherited-property schema hole 与 future-task delta freezing 均已修复并复验；文档提交 e6339a7 记录证据。

真实本地源 /home/yale/.local/share/claudecodeui/voice-tse-round1/manifest.json，legacy schema voice-tse-round1/manifest@1；整文件 SHA-256 为 e89dff7e648908c69140dbea68e3eeebd2955151d717417a2ed0ac2a0b603b54。实际严格校验退出 1，CAUSE=manifest-shape。已提交 evidence/continuous/protocol-audit.json 记录 metadataValid=false、corpusSufficient=false、support=null、assetBytesHashed=false；不声称已验证音频字节或语料充分。AC5 保持原文未勾，DoD 未完成。现有真实元数据缺少兼容的 roles、ranges、original-session 与 recording ancestry、target 与 enrollment 确认及 split mapping；不新增采集、不虚构 provenance，也不用 fixture 替代真实输入。

实际 pending_review 的 tools/experiments/continuous/quality-policy.proposal.json 经 check-policy-lock CLI 调用退出 1，CAUSE=policy-not-locked，满足 AC6 的拒绝要求，但不是预算审批。未进行任何 candidate、test 或 calibration scoring。

driver --verify-run / --verify-rerun 实际进程均退出 0，但分别为 not-evaluated（no-scoped-command-declared / verify-state-missing），不是验证通过；registry --check 在任务分支及 pristine develop 均退出 1，缺少 known-sample carrier，--scan universe=0 也不算通过。写回前 anti-drift 实际退出 0（9 paths / 10 Touches）。未运行 full suite、fan-in 或写绿色缓存；代码与文档提交均在自有任务分支，不声称已合并或 done。

该轴仍暗,理由:本任务只验证离线评测协议和准入拒绝，未测结构或领域暗轴。

## Needs-Human

- 阻碍原因：AC5 需要元数据所有者提供或确认兼容的现有授权真实元数据，补足角色、采样区间、原会话与录音祖先、目标与注册身份确认及 split 映射；当前 legacy 元数据不兼容，不能通过虚构 provenance 满足。预算审批不是本次停车阻碍。
- 恢复条件：所有者提供或确认上述现有真实元数据后，实际重跑原 AC5 的严格校验并取得所需有效性证据，再复核 DoD；不扩大语料或放宽验收。

## Blocker

**2026-12-30T15:00:40.349Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 6/7，剩余未勾 1）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：92274c24-a3bc-42cf-938e-411b7cb0b598

## Existing Material Reuse — 2026-12-31

本节记录用户本轮的执行约束，仅补充 Plan/Execution Boundary，不新增 AC，不改变既有 AC/DoD、预算、身份、许可或 split 门语义。此次 ABI 更新只改正文，不勾 AC、不 done、不恢复、不晋升、不启动 worker，不创建任务 5–6 或改变 goal。此前授权/停车文字保留为历史；本节要求主动复用与构造，不把旧 schema 不兼容视为素材缺失结论，也不保证数据必然充分。

1. 先检索本项目历史会话中的既有授权/素材记录及相关 manifest/脚本，再定点核对本地字节的整文件 SHA-256、WAV 头、采样区间、raw/derived/processed 角色、祖先录音/原会话，以及 target/enrollment 身份依据。优先复用 voice-tse-round1 冻结数据、wesep-multireference-private 已验证 references、personal-vad-validation 已记录 raw 资产与同人 reference、parity 已有源。历史文字只作素材线索，不作为任务状态或 identity authority；最终用字节、manifest 与既有确认依据复核。严禁未检索便称素材不足，或仅把 legacy manifest 交给新 schema 校验失败就停车。
2. 对上述已有授权素材，允许确定性裁剪、显式增益/混音、静音插入、顺序重排、长时间拼接及不同重叠比例/SNR 构造；这些是已有素材的合法合成扩展，不是新增采集授权。每个产物保留 parent IDs、采样区间、种子/规则、增益与整文件 SHA-256，并标 synthetic=true；原始自然素材仍按真实角色记录。不得复制 derived 充新独立会话、把 processed 当 raw、虚增目标身份或伪造身份确认。reference/calibration/test 共享祖先必须隔离；无法隔离时显式指出冲突并保持拒绝，不得暗中放行。
3. 主动完成 legacy→continuous 的可追溯转换，实际整理仓外 compatible real manifest 小子集以满足原 AC5，不要求先完成全量冻结语料。沿用原 AC5 的真实调用和严格校验，不使用 fixture 替代；metadataValid=true 与 corpusSufficient=false 可以并存，二者不得混淆。policy 继续 pending_review，不做候选或测试集评分。旧 Needs-Human/Blocker 与失败读数保留历史，新复核结果另行追加，不删除旧停车原因或将本节当通过证据。
4. 默认不新采集、不联网取得更多媒体、不上传、不付费，不自动批准预算，不提前评分；原身份、许可、祖先隔离与冻结 split 要求不放宽。媒体、私有 manifest、标签及其他既有私有数据仍留仓外，仓内只存允许的脱敏审计。
5. 仍有不可推导事实或不可满足覆盖时，逐项提交机器可复核缺口：已搜索会话/路径清单、现有 source 数量及 SHA、已尝试的转换/构造与规则、为何不成立及具体差多少；区分缺事实、缺资产、覆盖不足和审批未完成。不接受笼统“素材不足”，不允许伪造或降低原验收；任一原 required AC 未满足仍保持未完成。
