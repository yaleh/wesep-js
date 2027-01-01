---
id: gap-cascade-v2-report-only-verification
title: 修复级联 V2 report-only 判据入口并补齐真实产物三类负控
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on: []
goal_ac: AC-021
---
## Proposal

GOAL-008 / AC-021 当前失败的是 goal 实际调用入口而非实验质量：2027-01-01 主会话经 goal_get 读取原判据，并经 goal_gate 现场复跑 `node tools/experiments/cascade/check-cascade-v2.mjs --report evidence/cascade/cascade-v2-evaluation.json` 得到 exit 1、`CAUSE=cascade-v2-arguments`。check-cascade-v2.mjs main() 强制 report 与 private 同时存在，而 goal 只有 --report。绕过 CLI、显式向同一 checkCascadeV2 函数提供既有受控仓外私有根则真实重算通过：ok=true、arms=[B0,B1,B2,V2]、records=13、labelSource=exact-placement-ownership@1、decision=no_go、rederivedOutputReverifications=3、newInferenceCalls=0。因此存在可由仓内 CLI/测试/可复算派生文件闭合的缺口，不需新推理或改宽 goal。

<!-- dedup-ref --> 历史承载 gap-cascade-v2-e2e 已 done，但其 AC2 与验证记录均显式传 --private，未覆盖 AC-021 的 report-only 子进程入口；旧任务通过不保证当前 goal 裸判据可执行。此外其真实缓存负控仅列 VAD 标签与 unknown 回放，未给出本 AC 要求的 eval 调参具名负控。本任务重立案以补齐入口与三类语义负控，不重复四臂推理、不重跑已封存实验，不以旧 done 或 merge 当当前为真。

<!-- dedup-ref --> 合并候选检查决定 separate：instrument evaluated=true，peers=[gap-overlap-routing-decision-uncertainty]，共享 check-cascade-v2.mjs。该 todo 的机制是新的不确定度路由与占空比评估，本任务是独立的 CLI 契约与原 AC 精确复验；不改它的判定策略、报告或验收。gap-decision-checker-report-only-default 已 done，修的是 AC-019 的另一个 checker，不承载本 AC。

为 V2 checker 建立受控默认私有根解析（WESEP_CASCADE_V2_PRIVATE 覆盖与明确默认值），保留 --private 显式兼容、--report 必填及全部权限/来源/代码/输出绑定。未传 private 才走默认，显式空值不得悄悄回退。仍调用同一个真实重算路径，不得只检查公开报告字段、吞错误、用 fixture 替代真实产物或增加模型调用。新增真实运行产物隔离副本上的 eval 调参负控，与标签模型派生、unknown 回放共同验证。

修改 checker 会改变现有 implementation hash：不得删弱 codeBindings、接受任意旧代码 SHA 或只机械改摘要换绿。若需要刷新派生证明，保留原始封存推理产物、策略/配置、模型和输出 PCM 不变，使用明确有来源的只读重算/派生流程，重新独立核验四臂输出及全部语义，另记旧新绑定与合法迁移依据。新派生证明与公开聚合可更新，但旧 canonical real-cascade-evaluation.json 字节不得改写，不能重发推理或在 heldout 上调参。任何必要真实输入缺失则保留未完成并写清缺项，不以 not_evaluable、pass-external 或计划代替通过。

## Acceptance Criteria

- [x] `node tools/experiments/cascade/check-cascade-v2.mjs --report evidence/cascade/cascade-v2-evaluation.json` 原样退出 0，不额外拼 --private；真实重算输出 ok=true、完整四臂、records>0、labelSource=exact-placement-ownership@1、output reverifications>0、newInferenceCalls=0；四臂同表保留分场景召回、独占非目标误收秒与事件、严重错人例数、分离占空比与耗时，并保留 no_go 及负增量，不以文件存在冒充验收。
- [x] `node --import tsx --test --test-name-pattern='report-only-cli' test/cascade-v2.test.ts` exit 0，所有具名子测实际执行且 0 skip；覆盖默认根、WESEP_CASCADE_V2_PRIVATE 覆盖、显式 --private 兼容、缺 report、显式空 private、缺失/畸形/权限错误私有根。正臂使用真实已授权产物的受控副本；临时 HOME 与环境变量隔离，不能靠宿主默认目录存在掩盖解析错误。撤回入口修复时正臂应重现 arguments 红臂。
- [x] `node --import tsx --test --test-name-pattern='real-private-three-negative-controls' test/cascade-v2.test.ts` exit 0，三个具名变异实际执行且 0 skip：模型/VAD 派生标签、unknown 回放、eval 调参。分别以通过 checker 的真实产物制作隔离副本；在与变异相关的外层 hash/receipt 一致重绑后，真实 checker 子进程仍非零且命中对应标签来源、unknown 路由、calibration-only/selection/order 的语义拒绝，不得因参数、缺文件或一般 hash 不匹配提前失败充当负控通过；每项保留未变异正控。
- [x] `node --import tsx --test test/cascade-v2.test.ts` 与 `npm run typecheck` 均 exit 0；原有 placement 真值、target 不进分离、other 静音、unknown 不回放、有界缓冲、输出回验、来源与隐私断言全部保留。测试前后原始封存私有推理/策略/PCM 与旧 canonical 整文件 SHA 不变，负控副本不回写源。任何代码绑定刷新均从真实输出独立重算且保留旧新证明链，篡改绑定/输出/策略的负控仍拒绝。
- [x] `node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-v2.test.ts` exit 0；`git diff --exit-code -- evidence/cascade/real-cascade-evaluation.json` exit 0，并记录该 canonical 的完整字节 SHA 前后相同。文档写清 report-only/环境覆盖/显式参数及失败边界，公开工件不含私有绝对路径、媒体、embedding 或逐帧分数；私有副本目录/文件保持 0700/0600。

## DoD

交付是可实际运行的修复入口、覆盖 goal 原样命令的回归，以及绑定真实已封存输出的三类负控，不是换 criterion、补 transcript 或把旧 done 重贴。必须记录原样 criterion 的真实 exit 0、非空四臂/回验计数及三项具名语义拒绝；允许且保留 no_go。保留原 AC-021 criterion/expect、旧 canonical 字节、封存推理与 calibration-only 规则；报告中的耗时取自原运行收据，不伪造重跑读数。需要更新 implementation 绑定时给出只读派生的可复核来源链，禁止仅改 SHA 绕过防篡改。任何 required AC 缺证据均保持未完成，临时负控副本有界清理，原始产物不覆盖。

## Touches

- tools/experiments/cascade/check-cascade-v2.mjs
- tools/experiments/cascade/cascade-v2.mjs
- test/cascade-v2.test.ts
- docs/experiments/cascade-v2.md
- evidence/cascade/cascade-v2-evaluation.json
- tasks/gap-cascade-v2-report-only-verification.md

## Verification — report-only reader (2027-01-01)

证据来源：协调器提供的实际执行与独立审计结果；本 ABI 记录者未自行执行测试，不把本次 task_check 当作命令执行证据。以下命令均在 /data/home/yale/work/wesep-js-worktrees/gap-cascade-v2-report-only-verification 执行，交付 commits 为 7a885df、c8ad2e9、9a1613b，develop 已以 b76fb99 合入工作分支。写前 task_get 确认 status=ready、updatedAt=1798808972446.8633，Proposal/AC/DoD/Touches 与初次读取一致；task_check 为 0/5。此次仅勾选五项已有 AC 并追加本验证记录与 ADR 声明，不修改生命周期状态、goal criterion/expect 或原契约文字。

### AC1 — 原样 report-only criterion

`node tools/experiments/cascade/check-cascade-v2.mjs --report evidence/cascade/cascade-v2-evaluation.json` exit 0，无额外 --private：ok=true，arms=[B0,B1,B2,V2]，records=13，labelSource=exact-placement-ownership@1，reverifications=3，newInferenceCalls=0，decision=no_go，groups=28，rawRecallDelta=-0.029980276134122352，falseAcceptSecondsDelta=-0.16000000000000014。保留四臂表与负增量；稳定 SHA 7c4da4d1995a139fd9dae514ea63b6ef8e922d7915ed7bdf161e56b86213bd06 未变。

### AC2 — report-only-cli

`node --import tsx --test --test-name-pattern='report-only-cli' test/cascade-v2.test.ts` exit 0，10/10，0 skip。真实产物副本、隔离 HOME 覆盖默认根、环境覆盖、显式参数优先级、缺 report、显式空根与空环境根、缺失/畸形/权限错误根。red-first：修复前 default 与 env 两个正臂均以 CAUSE=cascade-v2-arguments 失败。

### AC3 — 三类真实产物语义负控

`node --import tsx --test --test-name-pattern='real-private-three-negative-controls' test/cascade-v2.test.ts` exit 0，4/4，0 skip。每项保留未变异 V2 cache 正控 exit 0；相关外层绑定重算后，VAD 派生标签 exit 1、CAUSE=cascade-v2-label-source；unknown 回放 exit 1、CAUSE=cascade-v2-unknown-replay；heldout-tuned/reordered scoring receipt exit 1、CAUSE=scoring-order，不以参数、缺文件或一般 hash 不匹配代替语义拒绝。

最终测试另在评分副本未变异时调用实际 scoring-checker 子进程，正控 exit 0、recomputedPoints=56、selections=13，再执行变异。由于 invocation 字节封存，完整 V2 正控在 locator relocation 之前执行；该覆盖为 stage-matched semantic coverage，不声称是 identical relocated end-to-end counterfactual。此限定已显式记录于交付文档，原 AC 文字未改。

### AC4 — 全文件回归、类型检查、封存与迁移链

`node --import tsx --test test/cascade-v2.test.ts` exit 0，27/27，0 skip；`npm run typecheck` exit 0。另四项 tamper 负控分别拒绝 reader hash、producer code binding、重绑输出 PCM、policy，对应 reader-binding / implementation-drift / output-route-reverify / policy。原有 placement 真值、target/other/unknown 路由、有界缓冲、输出回验、来源与隐私断言保留。

原始 19 个封存文件在测试前后完整 SHA/mode 不变；独立审计者围绕自己执行的原样 criterion 检查 hash/mode/size/mtime。按 [basename,fullSHA] 排序的私有 manifest digest 为 f37fae8bd718cac033bd62a9d674996da76a3bc5fb88ae0d89962299dbb58004。无新推理，无策略或 PCM 改写，负控副本不回写源。

迁移中 18 个 pinned files 仅 checker 不同：producer checker f10f75caa6fa4117e68d1c2fc1158465f4ea6b3b89596309658ffb56ea36166b → reader 8410b5af14efc13a604f728a77bf9b877a0ba2f95d1700581011ad2a979b4ecc。保留精确不可变 producer cached/invocation/output anchors，producer body 不变，仅增加 current-reader envelope。显式 --derive-reader 先重放 52 rows 与 3 SV decisions，再检查 sealed anchors，仅写公开 V2。重复派生字节相同，公开 SHA 为 b52f6f930a692668e394818b6f790f522ee905b01612f48e1f0124ab3cce947f，不是机械替换旧代码摘要。独立 fresh-context 有界审计在 c8ad2e9 复现 criterion，未发现生产正确性缺陷；其后将 stage-positive 编入测试，生产代码未变。

### AC5 — scope、隐私与旧 canonical

`node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-v2.test.ts` exit 0，1/1，0 skip。`git diff --exit-code -- evidence/cascade/real-cascade-evaluation.json` exit 0；旧 canonical 完整字节 SHA 前后同为 964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d。公开 schema 无私有绝对路径、媒体、embedding 或逐帧分数；临时副本目录/文件保持 0700/0600，并在 finally 清理，源缓存未改。文档覆盖默认根、失败边界、来源链与控制限定。

### Handoff — 未求值项与未执行范围

driver --verify-run 进程 exit 0，但分类为 NOT-EVALUATED、no-scoped-command-declared；--verify-rerun exit 0，state=not-evaluated、reason=verify-state-missing、fellBackToScopedGate=true。两者均不是绿色 scoped pass，未伪造缓存。

registry --check exit 1，known-sample carrier 在任务树与 pristine develop archive 均不存在；实际 --scan exit 0，refs=37、carriers universe=0；--check-delta exit 3、not-evaluated。未增加 dummy carrier 或 waiver。初步 anti-drift exit 0，4 files 均已声明；ABI 同步后的最终 anti-drift 复跑仍待协调器执行。本 worker 未执行 full suite 或 fan-in，本次不翻 done。

该轴仍暗,理由:本任务只修复并复验封存V2报告的CLI与只读派生链，未运行可代表架构健康的L_D或L_G测量；不把测试通过或哈希绑定冒充架构读数。