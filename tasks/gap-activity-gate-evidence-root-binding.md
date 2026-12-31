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

## Acceptance Criteria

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
- tools/experiments/cascade/run-real-cascade.mjs
- tools/experiments/cascade/read-derivation.mjs (new)
- evidence/cascade/activity-root-reader-derivation.json (new)
- test/real-cascade.test.ts
- docs/experiments/real-cascade-comparison.md

## Notes

本任务只立案，不执行实验或修改已有证据。新 helper 如无必要可不创建；公开报告仅在需要版本化 reader/derivation 绑定时更新，稳定实验读数不变。私有 locator 与验证快照只存安全本地根且不入 Git。若代码绑定或历史证据不支持安全只读迁移，明确记录阻断并保留未完成状态，不通过重跑实验消解本任务要求。

## Verification Record

- AC1: 默认 checker CLI 在 `WESEP_*` 全部清除后 exit 0；显式 T2 root CLI 同样 exit 0。两条均读回 `complete/no_go`、三臂齐全、T2 finalHeldoutEvaluations=1、stable SHA `d6837578cc6668ae0eeb55fba8bb806e9b8fbf7bd0e3d126d111338a6962d532`。默认 locator 绑定 report SHA 和七个 artifact SHA。
- AC2: `--test-name-pattern='evidence-root-binding'` 真实执行 1 个具名测试、pass=1/skip=0；默认与显式 T2 root 均通过新 CLI 子进程检查。locator report SHA 篡改拒绝为 `activity-locator-report-mismatch`。
- AC3: 具名 CLI 负控拒绝 missing-arm/not-evaluable/forged-complete/empty-report/rehashed-public-metric；locator/root 负控拒绝陈旧摘要、弱目录权限、缺缓存、symlink 和 hardlink，分别捕获 `activity-locator-report-mismatch`、`activity-private-permissions`、`activity-cache-permissions`。完整 no_go 正控 exit 0。全量真实缓存测试还运行缺臂、拒绝报告、缺缓存、策略锁、时序、聚类、评分、reference 和公开指标变异。
- AC4: cache rebuild mode=`cache-rebuild`，stable SHA 不变；T2 七个工件、T1 六个原始工件与 T1 报告归档共 14 个文件前后 SHA 全相同；heldout 增量=0，未推理、未评分、未新增 reservation，公开报告 SHA 不变。
- AC5: 完整 `test/target-activity-gates.test.ts` 真实环境运行 50/50 pass、0 fail、0 skip；包含完整 T2 positive、chronology/clustering/reference/score/public-metric 变异、许可/身份/数据局限与 T1 partial 正控。
- AC6: `npm run typecheck` exit 0；文档中的注册、默认 checker 和 cache-rebuild 命令都已实跑。公开结果仍为完整 no_go，T1/T2 两次 heldout 使用事实不变。
该轴仍暗,理由:本次验证针对证据根绑定与原始缓存完整性，未执行独立架构扫描读数。
- Implementation commit: `59af995` (task branch)。任务 store 由 Provider ABI 更新；公开报告及原始 T1/T2 evidence 字节未改变。

## Continuation Verification — 2026-12-31

以下为 parent worker 提供的本轮实际读数；本次仅经任务 ABI 记录，不改变要求、AC/DoD 勾选或生命周期状态。

1. 复用已有 task worktree，保留既有 `59af995` 与 `08d8522` 实现，未重新实现。Re-provision exit 0；develop merge clean，当前任务分支 merge parent 包含 `de432106035adec35fd842400b34377ccf1dd72b`。
2. 续做 Evidence 保留此前 suite 事件：`2026-12-31T10:34:56.072Z` worker exited-not-landed，原记录未落地原因 `step=suite: AssertionError [ERR_ASSERTION]: probe failed:`，run_id=`wk-prod-anchor`，session_id=`2d0eddfa-d164-464d-98c8-e81da08b8206`。实际读取先前日志 `.quay/fan-in-suite-gap-activity-gate-evidence-root-binding~wk-prod-anchor~1798713289833-af0242.log`：219 pass / 1 fail / 12 skipped；失败为 demo-boundary empty-out，`TypeError: fetch failed`。本轮仅重跑 `node --import tsx --test test/demo-web-boundary.test.ts`，3/3 pass、0 fail、0 skip。未建立确定的环境归因，未跑 full suite；完整 suite 由 driver 负责，单文件重跑不作为全量通过证明。
3. AC1：清除全部 `WESEP_*` 后，实际默认 checker CLI exit 0；显式 T2 root exit 0；旧弱权限默认目录作为显式 root 时 exit 1，`CAUSE=activity-private-permissions`。两条绿色 checker 读数均为 `complete/no_go`，executedArms 恰为 vad-all/sv/diarization，finalHeldoutEvaluations=1，stableSha256=`d6837578cc6668ae0eeb55fba8bb806e9b8fbf7bd0e3d126d111338a6962d532`。从另一个预先存在的 runtime checkout cwd，以同一绝对 checker/report 和清洁环境执行亦 exit 0；未新建 worktree，未复制证据。此处仅使用本地名称，不披露实际私有路径。
4. AC2/3：`node --import tsx --test --test-name-pattern='evidence-root-binding' test/target-activity-gates.test.ts`：1 pass、0 skip，实际包含默认与显式根的新 checker CLI 子进程以及既有 locator/report/permission/cache/link mutations。额外审计仍待完成，不声称已经独立审计。
5. AC4/5：实际执行文档中的 `node tools/experiments/continuous/run-activity-gates.mjs --profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --manifest "$WESEP_CONTINUOUS_MANIFEST" --models "$WESEP_CONTINUOUS_MODELS" --private-out "$WESEP_PRIVATE_RESULTS" --rebuild`，使用已记录批准 spec/manifest/models 和已注册 T2，exit 0；重建 JSON 与公开报告 deep-equal，包含 mode=`cache-rebuild`。未重跑 inference/heldout/scoring。使用已记录批准输入、T2、T1 report/roots 并设置 `WESEP_ACTIVITY_COMPLETE=1`，完整 `test/target-activity-gates.test.ts` 为 50/50 pass、0 fail、0 skip；semantic chronology/clustering/reference/score/public-metric mutations 实际执行。前后 SHA 对比：T2 七个工件 + T1 六个工件 + T1 archive 共 14 个文件均不变；公开报告与 locator 也均不变。Heldout reservation 增量=0，inference artifact 增量=0。继续保留 lifetime 两次访问与 T2 count=1 的区别、完整 `complete/no_go` 结论和许可局限，不声称未使用过的盲测。
6. AC6：`npm run typecheck` exit 0。既有生产代码与 producer bindings 未触碰。
7. 必需的 `worker-driver --verify-run` exit 0，但 classification=`not-evaluated`、reason=`no-scoped-command-declared`、mustFix=[]；这不是通过的 scoped gate。没有 mustFix，不据此要求重跑，也不把 exit 0 写成已评估通过。
8. 必需的 `registry-bare-filename-scan --check` 在任务 worktree 与 main baseline 上同样 exit 1：`RED: known-sample supervisor-bus-identity.sh not found`，carrier `plugin/scripts/quay-deliver.ts` 不存在。依据 shared lesson `registry-bare-filename-scan-red-in-non-quay-workspaces.md`，这是非 Quay-shaped workspace 的 baseline not-evaluated，不是绿色检查。`--scan` 虽报告无引用，但 universe=0 且有相同 known-sample predicate warning，不作为已评估成功；不添加 stub 或 waiver。
9. 本次 task_write 前的 anti-drift Touches 检查 exit 0：实际 4 个文件全部位于声明的 7 个条目内。Parent 将仅同步本任务 ABI 提交到既有 worktree，然后重新执行最终 dark-axis 与 Touches 检查；此处不预先声称同步后检查已通过。

## Final continuation verification — 2026-12-31

以下为 parent worker 提供的修复提交与最新 develop clean merge 后的最终读数，本次仅通过 ABI 追加记录，未重新执行测试，也不改变状态、AC/DoD 原文或勾选。上文 1 个 focused test、50/50 full target tests 和当时审计待完成等读数保留为历史快照；本节 21/21 focused 与 70/70 full target tests 是修复后的最终验证，不把早期覆盖当成最终充分性证明，不声称任务 done 或已落地。

1. 独立 fresh-context audit 发现初版的 host-state-dependent test、读取 locator 时缺少 parent permission 检查、可将 locator 写入 checkout、CLI 负控臂不足。已修复这些问题，并补充 component-aware `..` 路径包含判定和空覆盖值处理。最终窄范围 re-review 未发现有事实依据的剩余问题；这是只读代码复核，不是由审计者独立重跑真实数据。
2. 修复提交 `c19da7b`（Harden activity evidence locator validation and regressions）仅修改 helper/checker/test/docs，之后已 clean merge 最新 develop。冻结的 `run-activity-gates.mjs` 和全部 codeBindings producer 文件未触碰；默认公开报告与 raw data 未改变。
3. Red-first synthetic controls 初始确实失败：parent permission 负控实际 CAUSE 为 `activity-report-incomplete` 而非要求的 `activity-locator-permissions`；checkout 内注册初始返回 0。修复后的具名 CLI controls 现均通过，不以只新增绿色测试代替红先行证据。
4. AC2/3 最终 focused 验证：清除 `WESEP_*` 后执行 `node --import tsx --test --test-name-pattern='evidence-root-binding' test/target-activity-gates.test.ts`，21/21 pass、0 fail、0 skip。包含真实默认根与显式 T2 的 checker CLI 正控、独立 copied-reader Git fixture 的 checker/report root；不存在及空字符串的 argument/env overrides；弱 parent/locator/cache-file 权限；locator symlink/hardlink；普通路径、`..` 前缀路径及别名路径所指的 checkout 内 locator，均在 mkdir 前拒绝；空 registration/locator 参数；revoke 与 missing-locator。既有 report/cache/root mutations 保留。
5. AC5 最终完整 target 文件验证：使用已记录真实批准 inputs、T1/T2 并设置 `WESEP_ACTIVITY_COMPLETE=1`，`node --import tsx --test test/target-activity-gates.test.ts` 为 70/70 pass、0 fail、0 skip。未弱化语义；chronology/clustering/references/scores/public-metric mutations 及许可局限仍受检查。此读数与早期 50/50 快照明确区分。
6. AC1 最终配对读数：原始默认 checker CLI 在清洁 `WESEP_*` 环境下 exit 0；显式 T2 CLI exit 0，均为 `complete/no_go`，executedArms 恰为 vad-all/sv/diarization，T2 finalHeldoutEvaluations=1，stableSha256=`d6837578cc6668ae0eeb55fba8bb806e9b8fbf7bd0e3d126d111338a6962d532`。旧弱权限 root 的显式负控 exit 1，`CAUSE=activity-private-permissions`。
7. AC4 最终 cache-only CLI `--rebuild` exit 0，输出 JSON 与公开 `cache-rebuild` 报告 deep-equal。T2 七个工件 + T1 六个工件 + T1 archive 共 14 个文件 SHA 均不变；公开报告与 live locator 均不变；inference artifact 增量=0，heldout reservation 增量=0。保留 lifetime 两次访问与 T2 一次访问的区别及完整 no_go 结论，不重跑推理/heldout/评分，不改原始 producer 绑定或许可局限。
8. 兼容性与 fail-closed 边界：clean empty HOME 且无 `WESEP_*` 时完整 target 文件 exit 0，23 pass、7 个明确可选的 real-cache skips、0 fail；这仅是兼容性证据，不是验收通过证据。强制真实要求 `WESEP_ACTIVITY_COMPLETE=1` 且 locator 缺失时 exit 1、fail=1、skip=0。实际验收宿主已运行全部真实臂且 0 skips，不将可选跳过替代实际验收。
9. AC6 最终 `npm run typecheck` exit 0；`git diff --check` exit 0。
10. 代码提交和 develop merge 后再次执行必需的 `worker-driver --verify-run`：wrapper exit 0，classification=`not-evaluated`，reason=`no-scoped-command-declared`，mustFix=[]。没有 must-fix scoped failures，因此未执行 `--verify-rerun`；这不是 scoped gate pass，不把 wrapper exit 0 解释为已评估通过。
11. 本轮未执行 full suite。先前 demo-boundary 单文件重跑 3/3，以及 registry baseline not-evaluated 的读数和边界保持原记录，不重新解释为 full-suite 或 registry 的绿色验收。Parent 将在同步本次 ABI 更新到既有 task worktree 后执行最终 pre-exit anti-drift 与 dark-axis 检查；这些同步后检查尚未在本节报告通过。

## Cascade reader compatibility finding — 2026-12-31

以下为 coordinator 提供的本轮复现与归因，本次仅经任务 ABI 记录，未独立执行测试，不改变状态、AC/DoD 要求或勾选，也不声称修复已通过。

针对性 cascade 测试已复现 5 pass / 8 fail / 0 skip，首个 CAUSE 为 `cascade-implementation-drift`。当前实现与记录实现之间唯一的不匹配文件是 `tools/experiments/continuous/check-activity-gates.mjs`：recorded SHA-256=`8f041f67e67626888c315bae73577fa063dfb9fad02a97612af0c1610b6d7b99`，current SHA-256=`d35f0da6c90c2f7cd40c7a238537156289b2c06e987bc27d3034d71e523e6883`。一跳 `UNRELATED` 提示已被该复现与实际绑定机制证伪：cascade runner 钉住 checker 整文件，而不只是测试的直接 import，因此这是本次 checker 演进引发的真实 collateral reader 兼容性问题，不能按无关失败忽略。

修复采用 Proposal 已明确允许的独立版本化只读 derivation，显式绑定原始 producer/lock identity 与当前 reader；保留原始生产者身份及锁，不改写 raw evidence，不执行 inference、heldout 或评分，不改写原始 scores 或原始 locks，不通过忽略 codeBindings 或取消哈希闸来迁就新 reader。为承载此 collateral 修复，已在 Touches 增列 cascade runner、新只读 derivation helper、新 derivation JSON、cascade 回归测试及比较文档；不修改已 done 的下游任务，不改变其要求。代码修复与 worktree 同步由 parent 负责，当前没有修复后通过的读数。

历史 driver 快照（仅保留事件，不作为当前 `## Blocker` 状态）：`2026-12-31T10:50:47.674Z — worker 未落地（exited-not-landed）`；未落地原因原文为 `step=suite: AssertionError [ERR_ASSERTION]: The input did not match the regular expression /CAUSE=cascade-real-overlap/. Input:`；run_id=`wk-prod-anchor`，session_id=`2996283c-b8f7-4fe0-a6cb-e5c1e9400b31`。依照 shared lesson `task-write-commits-on-main-checkout-branch.md` 的 2026-12-30 branch-aware 指引，整份 body 替换时移除 driver 独占的陈旧 `## Blocker` 段，将上述内容保留为历史快照；这不表示当前 suite 已通过或任务已落地，新的 driver 状态仍由 driver 自行维护。

## Cascade compatibility final verification — 2026-12-31

以下为 coordinator/parent 提供的修复、审阅及 runtime 验证读数，本次仅通过任务 ABI 追加记录，未由本记录者独立运行测试；保留全部既有正文作为历史记录，不改变要求、AC/DoD 勾选、goal 或生命周期状态，不声称 full suite 通过、任务已落地或 done。既有 dark-axis disclaimer 保持不变。

1. 修复提交 `3e7a97f` 增加版本化 `real-cascade-read-derivation@1` 只读 receipt 与 validator。runner delta 仅为 import、source list（derivation 与 locator helper）以及 `validateCache`。原始 producer map、原始 invocation 与 route-lock 的整文件 SHA 均保持不变，并显式绑定到精确 current map，后者包含 helper 与 cascade checker SHA；不丢弃 codeBindings，不伪造原 producer 身份。
2. 精确原始 producer identity 路径在无 receipt 时仍可工作；实现不匹配时必须有 closed schema、purpose=`activity-root-binding-read-only`、`inferenceAllowed=false` 的 receipt，并严格匹配已审阅 changed/add source sets。缺失或不匹配继续 fail closed，不通过改写原始锁、raw evidence、scores、重推理或重访 heldout 解决兼容性。
3. Red-first missing-receipt 运行确实 exit 1，0 pass / 3 fail；修复后完整 `test/real-cascade.test.ts` 为 27/27 pass、0 fail、0 skip。重哈希后仍实际到达原有 oracle/coverage/empty-detector/report-drift/WAV 语义 CAUSE，未让实现身份闸掩盖后续实质拒绝。
4. 独立 fresh-context 最终只读审阅未发现具体 must-fix，并核验 receipt maps 与实际原始 hashes；审阅者未独立运行 runtime tests。上述 27/27 是 parent 的 runtime 读数，不混称独立审阅者实跑。
5. AC1：parent 在清洁 `WESEP_*` 环境下执行原默认 checker 及显式 T2 checker，两者均 exit 0、`complete/no_go`，executedArms 恰为 vad-all/sv/diarization、T2 finalHeldoutEvaluations=1，stableSha256=`d6837578cc6668ae0eeb55fba8bb806e9b8fbf7bd0e3d126d111338a6962d532`。
6. AC2/3：本轮此前 focused evidence-root-binding 测试 21/21 pass、0 skip；真实 default/explicit/copied-reader 正控与 permission/locator/report/cache/link 负控实际执行，不把历史较少覆盖作为最终充分性证明。
7. AC4：parent 执行原样 cache-only CLI `--rebuild` exit 0，JSON 与公开报告 deep-equal。前后 T2 七个工件、T1 六个工件与一个 archive 共 14 个文件全部相同；公开报告、live locator、cascade cache 与 cached-report 以及目录文件集合均不变；inference 与 reservation 新增均为 0。
8. AC5：parent 使用真实批准 inputs、T1/T2，设置 `WESEP_ACTIVITY_COMPLETE=1` 后执行完整 target activity 测试，70/70 pass、0 fail、0 skip。AC6：`npm run typecheck` exit 0，`git diff --check` exit 0。
9. 本地未跟踪诊断日志 `/data/home/yale/work/wesep-js-worktrees/gap-activity-gate-evidence-root-binding/.quay/continuation-verification-results.txt`、`/data/home/yale/work/wesep-js-worktrees/gap-activity-gate-evidence-root-binding/.quay/activity-full-continuation.txt`、`/data/home/yale/work/wesep-js-worktrees/gap-activity-gate-evidence-root-binding/.quay/cascade-final-continuation.txt` 仅用于诊断，不作为耐久证据工件或已提交验收证据的声明。
10. Registry `--check` exit 1，known-sample 缺失；`--scan` universe=0、refs=0 且有 warning；`--check-delta` exit 3，原因是无 `plugin/scripts`。这些均为 not-evaluated，不是 pass；不添加 stub 或 waiver。
11. 迭代 `worker-driver --verify-run` exit 0，reason=`no-scoped-command-declared`、classification=`not-evaluated`、mustFix=[]；没有需修复项，因此无需 rerun，不把 wrapper exit 0 当作 scoped gate 已评估通过。Worker 未运行 full suite，没有 landing/done claim。任务 ABI 的 `task_check` 在本次写入前后用于确认机械状态，不代替 runtime、full suite 或落地证据；parent 将同步本次本任务正文改动至既有 worktree 并运行最终 hard gates，此处不预先报告同步后门已通过。
