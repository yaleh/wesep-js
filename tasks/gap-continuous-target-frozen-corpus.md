---
id: gap-continuous-target-frozen-corpus
title: 冻结中文持续输入校准集与独立测试集
status: todo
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

- [ ] `node --import tsx --test test/continuous-corpus.test.ts` 退出 0；记录同一专用测试实现前的命名断言失败及实现后通过，覆盖原会话划分、场景矩阵、可靠/不确定标签与确定性冻结，而非仅既有套件绿。
- [ ] `node --import tsx --test --test-name-pattern='corpus-negative-controls' test/continuous-corpus.test.ts` 退出 0 且命名子测实际执行；错误 SHA、test 同会话参考、跨 split 共享祖先、合成窗口虚增会话、oracle 参考混入实际注册成绩、无身份确认或可靠标签均被实际 CLI 非零拒绝并有稳定 CAUSE，正控通过。
- [ ] `node tools/experiments/continuous/build-corpus.mjs --manifest "$WESEP_CONTINUOUS_MANIFEST" --policy "$WESEP_CONTINUOUS_POLICY" --private-out "$WESEP_PRIVATE_CORPUS" --out evidence/continuous/corpus-audit.json` 在现有授权本地数据上实际调用；完成态退出 0，生成仓外私有冻结 manifest/标签/digest，仓内仅脱敏聚合。draft 或缺口报告不能满足此冻结完成项。
- [ ] `node tools/experiments/continuous/audit-corpus.mjs --manifest "$WESEP_PRIVATE_CORPUS/manifest.json" --policy "$WESEP_CONTINUOUS_POLICY" --out evidence/continuous/corpus-audit.json` 退出 0；复算锁定 policy 与实际数据，静音及 P0–P4、长缺席重返覆盖、时长、身份及原会话数达到已批准充分性规范，natural/synthetic 分开且无 split 泄漏。未批准规范或不足必须非零，留该项未勾并 park，禁止把缺口清单当达标。
- [ ] `node --import tsx --test --test-name-pattern='two-freezes-same-digest' test/continuous-corpus.test.ts` 退出 0；子测对上述真实授权输入调用 build 两次到不同仓外目录并复算相同冻结 digest，不只比较预置 fixture 或时间戳，复跑命令及摘要写入审计。
- [ ] `node --import tsx --test --test-name-pattern='policy-and-privacy' test/continuous-corpus.test.ts` 退出 0；未批准 policy 不得放行评分/充分性声明，数据整理可继续；对真实新增/变更内容的泄露检查与注入负控通过，无音频、embedding、逐字转录或私有 manifest/标签入库，生产/src/npm 接口保持不变。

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