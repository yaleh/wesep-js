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

- [x] `node --import tsx --test test/continuous-eval-contract.test.ts` 退出 0；证据记录同一专用测试在实现前的命名断言失败与实现后通过，覆盖 raw/derived/processed、采样区间、祖先录音、身份和注册来源，而不是只记录旧套件绿。
- [x] `node --import tsx --test --test-name-pattern='manifest-negative-controls' test/continuous-eval-contract.test.ts` 退出 0，且命名子测实际执行；错误 role、错误 SHA、enrollment/calibration/test 共享祖先录音均令被测校验器非零退出并返回稳定 CAUSE，合法 fixture 正控通过。
- [x] `node --import tsx --test --test-name-pattern='metrics-contract' test/continuous-eval-contract.test.ts` 退出 0；确定性断言覆盖两种错放率的分母、事件合并、召回、开尾切断、延迟、unknown/拒绝率、独立源指标，无目标 SI-SDRi 严格为 null，noOp 不被当通用拒绝。
- [x] `node --import tsx --test --test-name-pattern='policy-positive-negative' test/continuous-eval-contract.test.ts` 退出 0；隔离 fixture 的合法锁正控通过，未批准锁、伪造审批、阈值漂移、锁版本不符及 test 调参均被实际 CLI 以非零码和稳定 CAUSE 拒绝，未进入评分或读取测试音频。
- [x] `node tools/experiments/continuous/validate-manifest.mjs --manifest "$WESEP_CONTINUOUS_MANIFEST" --out evidence/continuous/protocol-audit.json` 在现有已授权本地真实元数据上实际调用；结构/身份有效时退出 0，审计明确区分 metadataValid 与 corpusSufficient，记录支持量/场景缺口且不要求本任务语料已经充分。没有可用真实元数据或校验失败时保留该项未勾并 park，不拿 fixture 冒充真实调用。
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

## Existing-material verification evidence — 2026-12-31

以下是主会话报告的本轮实际执行结果，本 ABI 记录者未独立重跑命令或重算文件 SHA。本节只追加证据，不改变原 AC/DoD、checkbox、状态或依赖，不代表恢复授权、预算批准或任务完成；此前失败审计、Needs-Human 与 Blocker 原文保留为历史。

历史素材定位及身份依据：主会话已在 claudecodeui session79b771fd 定位直接用户确认，2026-12-21T16:45:13.252Z 明确两个中文目标/参考是用户声音；同 session 的 2026-12-23T07:48:37.105Z 说明前 10 秒非目标，09:36:50.721Z 提供原音，12:21:30.973Z 说明参考更像最后 3s 说话人。wesep session381cc1ee 的 2026-12-24T04:55:21.462Z 用户提供当前 voice input 作 reference。主会话已将历史线索与本地字节核对，不使用单独模型相似度充当 identity 依据；这些历史记录不作为当前任务状态或新增授权依据。

实际私有根为 /home/yale/.local/share/wesep-continuous-private/ac5-reuse-20261231-s8n_k77e，构造脚本为该根下 scripts/build_inventory.py。material-inventory.json 的 560 个索引项已重新哈希并核对 WAV 头：corpus 416/416、5174.830375s、416 distinct hashes；voice-data 144/144、1743.24s、141 distinct hashes。这些数量和时长只是索引量，不是独立会话数或唯一监听支持量。inventory SHA-256 为 a42cac7091878b044ed9b8399f189e6ba85b6a76ab5d0743c828f4f2af0a04d7。

原 AC5 真实输入仅使用原始用户附件的 [192000,240000) 目标标注区间，依据既有 B/C region mapping；这是 3s 粗说话人区间，不是 sample-accurate VAD。整文件已重新 SHA 校验，single real enrollment，1 个已知 source-event group，0 calibration/0 test。私有 continuous-ac5-manifest.json SHA-256 为 a0a3fbbe98fc94c310804dc159731978d04b8c8a16cd1c9d7676b4affa54ba9a，未用 fixture 替代。

主会话保持原 validator/schema/AC5 不变，在 /data/home/yale/work/wesep-js-worktrees/gap-continuous-target-eval-contract 按原命令，以该私有 manifest 为 --manifest、evidence/continuous/protocol-audit.json 为 --out 连跑两次，均 exit 0，审计字节一致，SHA-256 为 3f030018802d235408f0fae3267b21f559271bad899cbf22c254c5f7c591d768。实际读数为 metadataValid=true、assetBytesHashed=true、corpusSufficient=false、policyStatus=pending_review、scoringStarted=false、testAudioRead=false。私有根下 receipts/ac5-command-runs.json 保存命令/exit/hash，receipts/previous-protocol-audit.json 备份旧失败审计。原 AC5 失败原因现已取得实际元数据有效性证据，不应将旧停车原因继续当作新素材缺口；原 AC5 原文仍保持未勾，留待后续执行核验，状态未恢复，不宣称 task 完成。

另已构造 9 个 synthetic draft 场景、共 820s：目标/非目标带长静音、B→C 切换/返回、SNR -5/0/5/10 overlap、300s 长缺席后目标返回、双 source 非目标 overlap 草稿。parent ranges、gains 与文件 SHA 均在私有 derived-scenes.json，SHA-256 为 a89c8751371ffd0192671c7c49b9ee25493a41d46a257bd99cefce6e4c472ee7；全部 scoringEligible=false，不因重复扩展增加独立会话，不能自动证明自然 overlap 或精确活动标签，也不是冻结达标证据。

主会话报告专项测试 45/45、无 skip，npm run typecheck exit 0；实际 policy-not-locked 仍 exit 1，为正确拒绝。文档 docs/experiments/continuous-target-filtering.md 与 evidence/continuous/protocol-audit.json 已提交本任务分支 faf6a65，仅这两文件发生变更，anti-drift OK；尚未落 develop，不声称已合并。未进行模型推理、候选/测试评分、上传、付费或新采集。

## Worker and independent AC5 verification — 2026-12-31

本节记录协调者提供的主 worker 实际执行读数及新 general-purpose agent 的独立 AC5 复核结果；本 ABI 记录者未重新运行这些命令、重算 SHA 或独立检查 git tree。本次只将原 AC5 的 checkbox 从未勾改为已勾并追加本节，保留全部既有正文、历史 Needs-Human/Blocker、原 AC/DoD 措辞、Touches、依赖及 ready 状态，不执行 done 或任何生命周期转换，不改其他任务。

执行与版本来源：owner worktree 为 /data/home/yale/work/wesep-js-worktrees/gap-continuous-target-eval-contract。主 worker 在 clean code HEAD 57e59a8d1bff4dc926e4c5678e91236ac703f695 实际执行下列七项标准。其后仅为 merge commit 补充 Co-Authored-By attribution 而 amend，当前 HEAD 为 bcb127356978e57f6a15375534abbad2741ece0b；协调者通过 git rev-parse 核对两者 tree 均为 927fe93cc9906836398f83bea9bd3b983fadb8ee，无内容变化、未重做实现。测试归属于前者及相同 tree，不宣称直接在 amended commit 重跑。

1. AC1 原专用命令 `node --import tsx --test test/continuous-eval-contract.test.ts`：exit 0，45/45，无 skip；红先行沿用上文 4ff79f4 的真实命名断言失败证据，不以本轮全绿替代。
2. AC2 原 manifest-negative-controls 命令：exit 0，18/18，命名子测实际执行，无 skip，含合法 fixture 正控与 role/SHA/祖先隔离拒绝负控。
3. AC3 原 metrics-contract 命令：exit 0，5/5，无 skip，原指标及无目标/noOp 契约不变。
4. AC4 原 policy-positive-negative 命令：exit 0，16/16，无 skip，隔离 fixture 正控和原 policy/approval/drift/test 调参拒绝负控通过，不据 fixture 声称实际审批。
5. AC5 原验收命令原文不变：`node tools/experiments/continuous/validate-manifest.mjs --manifest "$WESEP_CONTINUOUS_MANIFEST" --out evidence/continuous/protocol-audit.json`。主 worker 实际以现有私有 recovery manifest 为输入执行，--out 使用同一 owner worktree 下 evidence/continuous/protocol-audit.json 的绝对路径 /data/home/yale/work/wesep-js-worktrees/gap-continuous-target-eval-contract/evidence/continuous/protocol-audit.json，exit 0。输入为 /home/yale/.local/share/wesep-continuous-private/ac5-reuse-20261231-s8n_k77e/continuous-ac5-manifest.json，整文件 SHA-256 a0a3fbbe98fc94c310804dc159731978d04b8c8a16cd1c9d7676b4affa54ba9a；审计 SHA-256 3f030018802d235408f0fae3267b21f559271bad899cbf22c254c5f7c591d768，与此前两次成功调用一致。实际 metadataValid=true、assetBytesHashed=true、corpusSufficient=false、policyStatus=pending_review、scoringStarted=false、testAudioRead=false；支持量为 1 enrollment / 3s / 1 source-event group，0 calibration / 0 test，明确保留语料及场景支持缺口，不把元数据有效性写成语料充分。
6. AC6 原实际 pending_review proposal 的 check-policy-lock CLI：exit 1，`CAUSE=policy-not-locked`，为原 AC 要求的真实拒绝；AC4 专用测试读数见上，不是预算批准。文档及审计继续明示未评分。
7. AC7 `npm run typecheck`：exit 0；原 scope-and-privacy 命令 exit 0，5/5，无 skip，owner scope paths=9，原范围/隐私及泄露注入负控不变。

独立 AC5 复核：协调者报告新 general-purpose agent 在同一 owner worktree 独立运行 validator，以同一私有 manifest 为输入且不传 --out，exit 0、stderr 为空；stdout 为 844 bytes，与工作树及已提交公开审计逐字节相同，SHA-256 同为 3f030018802d235408f0fae3267b21f559271bad899cbf22c254c5f7c591d768。该独立运行不冒充主 worker 带 --out 的原 AC5 调用；原调用的写出证据由主 worker 单独实际执行并取得相同 SHA 支撑。

独立 agent 重新哈希私有 manifest，得到 a0a3fbbe98fc94c310804dc159731978d04b8c8a16cd1c9d7676b4affa54ba9a；源 WAV 整文件 SHA-256 为 f5deaad910f24be8caefd74578c99fab2f6044a766757b82d90a11cc37e202f5，WAV header 为 16kHz、mono、PCM16、252800 frames，使用范围 [192000,240000) 为 3s。独立 agent 直接核对已 pin 的历史用户附件与说话人澄清，确认是真实源而非 fixture 或 processed 输出；未独立重现较早 alignment mapping，因此沿用历史粗说话人 region 标签的边界，不声称 sample-accurate VAD、精确语音真值或语料充分，也不虚增独立会话。

历史阻碍更新：上述主 worker 的原 AC5 带 --out 实际调用与独立复核已消除此前真实元数据调用失败的 AC5/DoD 阻碍；旧 Execution Evidence、Needs-Human、Blocker 及上一节“AC5 仍未勾”等文字原样保留为历史，不再作为当前缺失真实元数据证据的结论。按未修改的原定义，协议工具的 DoD 现已具备实际运行、身份/字节摘要、fixture 正负控、红先行、类型及隐私/范围证据；这是协议工具交付的 DoD，不是预算批准、冻结语料达标或候选效果结论。本任务仍为 ready，本次不标 done，不声称已合并或完成 fan-in。

辅助检查如实保留：verify-run 为 not-evaluated / no-scoped-command-declared；verify-rerun 为 not-evaluated / verify-state-missing，均不是验证通过。registry --check exit 1，缺少 known-sample carrier；协调者亦在 clean main checkout、HEAD=develop=1e89a9a 上只读复现同一错误，不新增 fake carrier、waiver 或绿色缓存。--scan 为 0 refs / 24 carriers / universe=0，不算通过。anti-drift exit 0，9 paths / 10 Touches。dark-axis checker 在既有声明 line 61 给出 DISCLAIM、exit 0；上文行首“该轴仍暗,理由:本任务只验证离线评测协议和准入拒绝，未测结构或领域暗轴。”保持原样，不据本轮工具验证声称测亮暗轴。未进行模型推理、候选/测试集评分、上传、付费或新采集。
