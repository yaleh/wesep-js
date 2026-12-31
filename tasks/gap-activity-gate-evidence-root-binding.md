---
id: gap-activity-gate-evidence-root-binding
title: 活动门完整三臂证据的私有根持久绑定与默认验收修复
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-007
  acceptance: node tools/experiments/continuous/check-activity-gates.mjs --report
    evidence/continuous/activity-gate-evaluation.json
goal_ac: AC-017
---
## Proposal

承载 GOAL-007 / AC-017 的当前真实缺口：使已经完成的活动门三臂证据在默认 goal-driver 读面上可持续、可核验地定位，而不是重新做实验。前次 gap-target-activity-gate-calibration 已 done，但它的成功 checker/rebuild 使用显式 T2 私有根或作者环境；未证明 AC 原命令在无环境覆盖时也能读到同一完整缓存。2026-12-31 现场原命令 exit 1，CAUSE=activity-private-permissions；WESEP_PRIVATE_RESULTS 未设置，默认旧目录为 0775，而完成的 T2 目录为 0700。显式 --private-out 指向 T2 后 checker exit 0，complete/no_go，executedArms=[vad-all,sv,diarization]，T2 finalHeldoutEvaluations=1，stableSha256=d6837578cc6668ae0eeb55fba8bb806e9b8fbf7bd0e3d126d111338a6962d532。旧任务的完成因此没有覆盖默认证据根绑定机制，不是尚需重新推理的证明。

增加可持久的本地私有证据根绑定/解析，绑定公开报告的精确摘要与完整缓存身份，默认读面无需作者 shell export 即可验证既有 T2。私有路径不得写入公开报告或 Git；可采用安全的用户本地 locator，显式 --private-out 和环境覆盖保留且错误覆盖不得悄悄降级。定位缺失/不匹配、弱权限、链接或不完整缓存继续 fail closed；不扫描任意目录碰运气、不把旧目录 chmod 为安全就冒充它是 T2、不全局放宽权限，不修外部模型或媒体。代码及文档应写清注册、定位、搬迁/别名和撤销的实际合同。

保持所有实质验收：同一批准冻结 pilot 的真实 vad-all、短窗 sv、真实 diarization 聚类和目标身份匹配三臂；精确模型字节、官方来源及适用于权重的许可可追溯，正确 CAM++ aa3cfc16963a10586a9393f5035d6d6b57e98d358b347f80c2a30bf4f00ceba2 优先复用，保留 no-standalone-license-file 等局限。calibration 选择策略参数并锁定后的一次固定 T2 heldout、分场景/最差组、误收/目标保留/切断 p95、身份/不确定与数据假设都必须仍由原始非空输出和收据实证。完整 no_go 是合格研究结论，不承诺生产或 Oracle 效果，帧相似阈值不冒充真实重叠分离。

保留 T1 历史基线和经单独批准的 T2 三臂访问事实，如实披露 lifetime 两次访问，不声称从未使用的盲测。复用现有 T2 七个原始工件及六个 T1 工件，严禁重跑推理/heldout、重评分调参或改写原始 producer/模型/输入/参数/输出/chrono 收据以适配新代码。若 reader/展示演进触及实现锁，独立版本化只读 derivation 并显式绑定原锁和当前 reader；不得忽略 codeBindings/取消哈希闸或伪造旧生产者身份。无需重新审核已经批准的六样本、身份或数据，也不需要云算力、付费服务、训练或生产改动。

<!-- dedup-ref --> 粒度决策：独立立案。task-granularity-advice 实测 peers=[]；gap-real-diarization-tse-cascade 是 AC-018 下游消费者，仅在正文提到活动报告，不拥有本次私有根绑定写面；本任务不改其范围、不编辑前次 done 任务。

## AC

- [x] 原样执行 `node tools/experiments/continuous/check-activity-gates.mjs --report evidence/continuous/activity-gate-evaluation.json` exit 0，输出 ok=true、experimentStatus=complete、executedArms 恰含 vad-all/sv/diarization、finalHeldoutEvaluations=1、上述 stableSha256；在清除作者的 WESEP_* 覆盖后作为真实 CLI 子进程再次执行同一原命令也 exit 0，不靠 stub、shell export、测试 skip 或修改 goals 判据取得通过。
- [x] 执行 `node --import tsx --test --test-name-pattern='evidence-root-binding' test/target-activity-gates.test.ts` exit 0，至少一个具名真实缓存默认根正控及显式 T2 根正控实际执行且未 skip；覆盖重启式新进程读回/另一 checkout root 只读验证、精确 report/hash 绑定和私有 locator 不进仓库，不以只测 helper 代替实际 checker CLI。
- [x] 同一 evidence-root-binding 测试组以具名 mutation 验证错误/陈旧根、locator 摘要篡改、缺缓存、目录/文件弱权限、symlink/hardlink 均被 CLI 非零拒绝并记录首个 CAUSE；缺臂、not_evaluable、空输出、伪造完成及重哈希篡改仍非零拒绝，合法完整 no_go 正控仍 exit 0，证明不是禁掉所有输入的恒红闸。
- [x] 依文档复用既有批准 spec/manifest/models 和 T2 private-out，执行 `node tools/experiments/continuous/run-activity-gates.mjs --profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --manifest "$WESEP_CONTINUOUS_MANIFEST" --models "$WESEP_CONTINUOUS_MODELS" --private-out "$WESEP_PRIVATE_RESULTS" --rebuild` exit 0，输出与公开结果一致；rebuild 前后比较七个 T2/六个 T1 工件、原推理/评分锁及访问记录摘要逐字节不变，推理调用与 heldout 访问增量为 0，禁止为修绑定新增 heldout reservation。
- [x] 在设置真实缓存所需的已记录环境下执行 `node --import tsx --test test/target-activity-gates.test.ts` exit 0，完整缓存正控、chronology/clustering/references/scores/public-metrics 等既有具名 mutation 实际运行而非 skip；checker 仍核验实质推理收据和精确模型/输入/参数/输出绑定，三臂数值/场景/最差组及许可/身份/数据局限与原始证据一致。
- [x] 执行 `npm run typecheck` exit 0；文档的清洁环境默认验收与显式诊断命令均经实际运行，报告完整 no_go 与 T1/T2 使用事实，不外传私有路径/媒体、不把 only-tests-green 或许可拒绝作为实验完成。

## DoD

- [x] 真实默认验收路径已经读取并核验原有完整三臂 T2 缓存，原 AC 命令在无作者环境下通过；源码、回归测试、必要的非私有报告/文档和任务记录均已落到可重建的仓库产品中。证据应记录新旧默认/显式根配对读数、子进程实际执行数和具名 mutation 拒绝原因，不以计划、会话说明、合入或测试存在代替实际结果。
- [x] 前后完整性核验记录证明不重新推理、不重复 heldout、不更改原始 producer 身份/锁/访问账本；保留稳定结果摘要和完整 no_go 结论。任何必需臂、收据、许可适用性或原始缓存缺失都保持对应 AC 未勾且任务未完成，必要时 needs-human；不得放宽 AC-017 定义、擦除历史或把 not_evaluable/pass-external 当 done。

## Touches

- tools/experiments/continuous/check-activity-gates.mjs
- tools/experiments/continuous/run-activity-gates.mjs
- tools/experiments/continuous/activity-evidence-root.mjs (new)
- test/target-activity-gates.test.ts
- evidence/continuous/activity-gate-evaluation.json
- docs/experiments/target-activity-gate-calibration.md
- tasks/gap-activity-gate-evidence-root-binding.md

## Notes

本任务只立案，不执行实验或修改已有证据。新 helper 如无必要可不创建；公开报告仅在需要版本化 reader/derivation 绑定时更新，稳定实验读数不变。私有 locator 与验证快照只存安全本地根且不入 Git。若代码绑定或历史证据不支持安全只读迁移，明确记录阻断并保留未完成状态，不通过重跑实验消解本任务要求。

## Verification Record

- AC1: 默认 checker CLI 在 `WESEP_*` 全部清除后 exit 0；显式 T2 root CLI 同样 exit 0。两条均读回 `complete/no_go`、三臂齐全、T2 finalHeldoutEvaluations=1、stable SHA `d6837578cc6668ae0eeb55fba8bb806e9b8fbf7bd0e3d126d111338a6962d532`。默认 locator 绑定 report SHA 和七个 artifact SHA。
- AC2: `--test-name-pattern='evidence-root-binding'` 真实执行 1 个具名测试、pass=1/skip=0；默认与显式 T2 root 均通过新 CLI 子进程检查。locator report SHA 篡改拒绝为 `activity-locator-report-mismatch`。
- AC3: 具名 CLI 负控拒绝 missing-arm/not-evaluable/forged-complete/empty-report/rehashed-public-metric；locator/root 负控拒绝陈旧摘要、弱目录权限、缺缓存、symlink 和 hardlink，分别捕获 `activity-locator-report-mismatch`、`activity-private-permissions`、`activity-cache-permissions`。完整 no_go 正控 exit 0。全量真实缓存测试还运行缺臂、拒绝报告、缺缓存、策略锁、时序、聚类、评分、reference 和公开指标变异。
- AC4: cache rebuild mode=`cache-rebuild`，stable SHA 不变；T2 七个工件、T1 六个原始工件与 T1 报告归档共 14 个文件前后 SHA 全相同；heldout 增量=0，未推理、未评分、未新增 reservation，公开报告 SHA 不变。
- AC5: 完整 `test/target-activity-gates.test.ts` 真实环境运行 50/50 pass、0 fail、0 skip；包含完整 T2 positive、chronology/clustering/reference/score/public-metric 变异、许可/身份/数据局限与 T1 partial 正控。
- AC6: `npm run typecheck` exit 0；文档中的注册、默认 checker 和 cache-rebuild 命令都已实跑。公开结果仍为完整 no_go，T1/T2 两次 heldout 使用事实不变。
- L_G 状态：`该轴仍暗,理由:本次验证针对证据根绑定与原始缓存完整性，未执行独立架构扫描读数。`
- Implementation commit: `59af995` (task branch)。任务 store 由 Provider ABI 更新；公开报告及原始 T1/T2 evidence 字节未改变。