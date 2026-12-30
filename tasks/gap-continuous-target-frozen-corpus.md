---
id: gap-continuous-target-frozen-corpus
title: 冻结中文持续输入校准集与独立测试集
status: needs-human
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

仅使用现有已授权本地数据，交付按原会话隔离的中文持续输入 calibration/test 冻结语料及审计工具；私有 manifest、标签与冻结 digest 保存在仓库外，仓库只存脱敏聚合审计。覆盖静音环境声、P0 目标单人、P1 非目标单人、P2 轮流与短句、P3 目标重叠、P4 非目标多人、目标长缺席后重返。合成独立源与自然录音分别统计，不把合成窗口当独立会话；参考不得与 test 同会话泄漏，oracle 同录音参考独立标记且不计实际注册成绩，标注不确定区并审计。

依赖 gap-continuous-target-eval-contract。数据覆盖/时长/身份/会话数必须满足其真实审查批准并锁定的数据充分性规范，不自行填写小时数或阈值。预算 pending_review 时允许整理元数据与构建草稿，不允许候选评分或测试集评分，也不能声称充分性已通过。本轮只授权立案和范围，不批准任何数值预算；worker 不得把创建请求当审批或伪造审批。可靠人工标签、身份确认或数据不足时 AC 保持未勾，park needs-human 并列明缺哪个场景、时长、会话或身份确认；缺口清单不等于冻结语料达标。

<!-- dedup-ref --> gap-p0-p3-evidence-runner 与 gap-extract-quality-diagnostics 仅作已 done 复用基线，不重立、不扩写、不添加额外依赖。Granularity: none found；ABI 机制与路径搜索无重复，主会话反馈粒度仪器 peers=[]、mentions=[]。separate：冻结数据身份与充分性是独立交付，不与协议制定或模型评分合并。

本次仅创建 todo，未授权执行/晋升。后续实现限定 tools/experiments/continuous 离线工具及列明测试/脱敏证据；生产应用、src 公共 API/npm 流式承诺不变。只用本地资产，严禁联网、采集/下载扩大语料、上传私人音频或付费托管。音频、embedding、逐字转录及私有标签/manifest 不入仓库。

## Plan

1. 先写 continuous-corpus 专用测试并记录实现前命名断言红，再实现 build-corpus 与 audit-corpus，复用协议版本和校验逻辑而不修改其产物。
2. 盘点授权源及可靠标签，按祖先录音/原会话分 enrollment/calibration/test，保留原 SHA、区间、身份确认、synthetic/natural、oracle 参考及不确定标签的 provenance。
3. build 接收 manifest、policy 与仓外 private-out；未批准可产 draft，不运行评分。audit 检查真实锁定规范、覆盖矩阵、身份/会话支持量和隔离，缺口时非零并报告 insufficient_evidence。
4. 同一输入独立 freeze 两次比较稳定内容 digest，时间戳/运行目录不参与内容身份；真实审计通过才声明冻结充分，缺数据或审批则保留未满足 AC 并 park，不自行补采。

## Acceptance Criteria

- [x] `node --import tsx --test test/continuous-corpus.test.ts` 退出 0；记录同一专用测试实现前的命名断言失败及实现后通过，覆盖原会话划分、场景矩阵、可靠/不确定标签与确定性冻结，而非仅既有套件绿。
- [x] `node --import tsx --test --test-name-pattern='corpus-negative-controls' test/continuous-corpus.test.ts` 退出 0 且命名子测实际执行；错误 SHA、test 同会话参考、跨 split 共享祖先、合成窗口虚增会话、oracle 参考混入实际注册成绩、无身份确认或可靠标签均被实际 CLI 非零拒绝并有稳定 CAUSE，正控通过。
- [ ] `node tools/experiments/continuous/build-corpus.mjs --manifest "$WESEP_CONTINUOUS_MANIFEST" --policy "$WESEP_CONTINUOUS_POLICY" --private-out "$WESEP_PRIVATE_CORPUS" --out evidence/continuous/corpus-audit.json` 在现有授权本地数据上实际调用；完成态退出 0，生成仓外私有冻结 manifest/标签/digest，仓内仅脱敏聚合。draft 或缺口报告不能满足此冻结完成项。
- [ ] `node tools/experiments/continuous/audit-corpus.mjs --manifest "$WESEP_PRIVATE_CORPUS/manifest.json" --policy "$WESEP_CONTINUOUS_POLICY" --out evidence/continuous/corpus-audit.json` 退出 0；复算锁定 policy 与实际数据，静音及 P0–P4、长缺席重返覆盖、时长、身份及原会话数达到已批准充分性规范，natural/synthetic 分开且无 split 泄漏。未批准规范或不足必须非零，留该项未勾并 park，禁止把缺口清单当达标。
- [ ] `node --import tsx --test --test-name-pattern='two-freezes-same-digest' test/continuous-corpus.test.ts` 退出 0；子测对上述真实授权输入调用 build 两次到不同仓外目录并复算相同冻结 digest，不只比较预置 fixture 或时间戳，复跑命令及摘要写入审计。
- [x] `node --import tsx --test --test-name-pattern='policy-and-privacy' test/continuous-corpus.test.ts` 退出 0；未批准 policy 不得放行评分/充分性声明，数据整理可继续；对真实新增/变更内容的泄露检查与注入负控通过，无音频、embedding、逐字转录或私有 manifest/标签入库，生产/src/npm 接口保持不变。

## DoD

build 与 audit 在真实授权本地数据上实际运行，仓外冻结 manifest/可靠标签/digest 可重建，两次 freeze 内容身份一致，仓内审计可复核按原会话隔离、完整场景与锁定充分性规范。完成不是只交脚本、fixture 或缺口报告；没有可靠标签、身份确认、足够时长/会话/场景或批准规范时保持未完成并 park needs-human，列具体缺口与恢复条件。预算未批准不做任何评分，审批不由 worker 自造，不通过看 test 反推阈值；既有生产应用和公共 API 保持不变。

## Touches

- tools/experiments/continuous/build-corpus.mjs (new)
- tools/experiments/continuous/audit-corpus.mjs (new)
- test/continuous-corpus.test.ts (new)
- evidence/continuous/corpus-audit.json (new)
- tasks/gap-continuous-target-frozen-corpus.md

## Execution Boundary

本轮仅立案，不执行、晋升或勾选 AC，不创建额外任务或 goal。后续执行只消费协议工具与真实审批；整理数据不能冒充充分性通过，任何资源缺失不构成 done 理由。

## Existing Material Reuse — 2026-12-31

本节记录用户本轮的执行约束，仅补充 Plan/Execution Boundary，不新增 AC，不改变既有 AC/DoD、预算、身份、许可或 split 门语义。此次 ABI 更新只改正文，不勾 AC、不 done、不恢复、不晋升、不启动 worker，不创建任务 5–6 或改变 goal。此前立案/范围文字保留为历史；本节要求主动复用与构造，不把旧 schema 不兼容视为素材缺失结论，也不保证数据必然充分。

1. 先检索本项目历史会话中的既有授权/素材记录及相关 manifest/脚本，再定点核对本地字节的整文件 SHA-256、WAV 头、采样区间、raw/derived/processed 角色、祖先录音/原会话，以及 target/enrollment 身份依据。优先复用 voice-tse-round1 冻结数据、wesep-multireference-private 已验证 references、personal-vad-validation 已记录 raw 资产与同人 reference、parity 已有源。历史文字只作素材线索，不作为任务状态或 identity authority；最终用字节、manifest 与既有确认依据复核。严禁未检索便称素材不足，或仅把 legacy manifest 交给新 schema 校验失败就停车；应先做有依据的 legacy→continuous 转换。
2. 对上述已有授权素材，允许确定性裁剪、显式增益/混音、静音插入、顺序重排、长时间拼接及不同重叠比例/SNR 构造；这些是已有素材的合法合成扩展，不是新增采集授权。每个产物保留 parent IDs、采样区间、种子/规则、增益与整文件 SHA-256，并标 synthetic=true；原始自然素材仍按真实角色记录。不得复制 derived 充新独立会话、把 processed 当 raw、虚增目标身份或伪造身份确认。reference/calibration/test 共享祖先必须隔离；无法隔离时显式指出冲突并保持拒绝，不得暗中放行。
3. 用现有数据先做真实来源 material inventory、原会话/祖先分组和可复现合成扩展，再判断静音、P0–P4、长缺席重返等复杂场景覆盖。分别报告自然录音、独立源与 synthetic 的来源和支持量；复杂合成不能冒充自然录音，也不能声称增加独立会话、目标身份或统计独立性。冻结 inventory 与派生规则供后续任务复用。覆盖的明确限制可以记录，但不得伪造满足已批准的充分性规范；草稿和缺口报告仍不能替代原冻结完成项。
4. 默认不新采集、不联网取得更多媒体、不上传、不付费，不自动批准预算，不提前评分。预算批准并锁定前只整理/构建允许的草稿，不做候选或测试集评分；原身份、许可、祖先隔离、可靠标签与冻结 split 要求不放宽。媒体、私有 manifest、标签及其他既有私有数据仍留仓外，仓内只存允许的脱敏审计。
5. 仍有不可推导事实或不可满足覆盖时，逐项提交机器可复核缺口：已搜索会话/路径清单、现有 source 数量及 SHA、已尝试的转换/构造与规则、为何不成立及具体差多少；区分缺事实、缺资产、覆盖不足和审批未完成。不接受笼统“素材不足”，不允许伪造或降低原验收；任一原 required AC 未满足仍保持未完成。

## Existing-material verification evidence — 2026-12-31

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

- 阻碍原因：真实审批尚未完成且 policy 未锁定；可靠中文活动/场景标签与 source-event ancestry 未经有权所有者核验，现有 3 秒粗区间不是精确活动标签；enrollment/calibration/test 独立性和 natural/synthetic 场景支持不足。真实 build 与 audit 均 exit 1，仅有 draft；当前 0 calibration / 0 test、全部 32 个 evaluation scene cells 缺可靠证据、可靠 eligible support 为 0。原 required AC3–5 和 DoD 未完成，按原定义停 needs-human，不以元数据有效、相同草稿 digest、缺口清单或测试绿替代完成。
- 恢复条件：有权审查所有者批准并锁定 policy，提供可认证 receipt/trust；所有者提供或核验可靠中文 activity/scene labels 与原 source-event ancestry，使 enrollment/calibration/test 可按祖先隔离；natural 和 synthetic 的静音、P0–P4、长缺席重返场景层均有真实可核支持，并满足届时已批准 floors。未经批准的 null floors 不由 worker 填写；身份、许可、可靠性、split 和充分性要求均不放宽。
- 恢复路径：继续消费已有授权 inventory 与 9 个 retained recipes，复核本轮仓外 receipts 与原始字节，补齐真实事实及审批后重跑原 AC3、AC4、AC5。不得由文件数量推断独立会话，不新增或伪造审批，不提前评分 test；不自动新采集、不联网补媒体、不上传、不付费。不增加 AC，不加外部豁免，不标 done。

## Blocker

**2026-12-30T17:39:01.981Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 3/6，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：f04aca2a-151b-4119-b73e-a570dce61a8a
