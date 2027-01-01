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

- [ ] `node tools/experiments/cascade/check-cascade-v2.mjs --report evidence/cascade/cascade-v2-evaluation.json` 原样退出 0，不额外拼 --private；真实重算输出 ok=true、完整四臂、records>0、labelSource=exact-placement-ownership@1、output reverifications>0、newInferenceCalls=0；四臂同表保留分场景召回、独占非目标误收秒与事件、严重错人例数、分离占空比与耗时，并保留 no_go 及负增量，不以文件存在冒充验收。
- [ ] `node --import tsx --test --test-name-pattern='report-only-cli' test/cascade-v2.test.ts` exit 0，所有具名子测实际执行且 0 skip；覆盖默认根、WESEP_CASCADE_V2_PRIVATE 覆盖、显式 --private 兼容、缺 report、显式空 private、缺失/畸形/权限错误私有根。正臂使用真实已授权产物的受控副本；临时 HOME 与环境变量隔离，不能靠宿主默认目录存在掩盖解析错误。撤回入口修复时正臂应重现 arguments 红臂。
- [ ] `node --import tsx --test --test-name-pattern='real-private-three-negative-controls' test/cascade-v2.test.ts` exit 0，三个具名变异实际执行且 0 skip：模型/VAD 派生标签、unknown 回放、eval 调参。分别以通过 checker 的真实产物制作隔离副本；在与变异相关的外层 hash/receipt 一致重绑后，真实 checker 子进程仍非零且命中对应标签来源、unknown 路由、calibration-only/selection/order 的语义拒绝，不得因参数、缺文件或一般 hash 不匹配提前失败充当负控通过；每项保留未变异正控。
- [ ] `node --import tsx --test test/cascade-v2.test.ts` 与 `npm run typecheck` 均 exit 0；原有 placement 真值、target 不进分离、other 静音、unknown 不回放、有界缓冲、输出回验、来源与隐私断言全部保留。测试前后原始封存私有推理/策略/PCM 与旧 canonical 整文件 SHA 不变，负控副本不回写源。任何代码绑定刷新均从真实输出独立重算且保留旧新证明链，篡改绑定/输出/策略的负控仍拒绝。
- [ ] `node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-v2.test.ts` exit 0；`git diff --exit-code -- evidence/cascade/real-cascade-evaluation.json` exit 0，并记录该 canonical 的完整字节 SHA 前后相同。文档写清 report-only/环境覆盖/显式参数及失败边界，公开工件不含私有绝对路径、媒体、embedding 或逐帧分数；私有副本目录/文件保持 0700/0600。

## DoD

交付是可实际运行的修复入口、覆盖 goal 原样命令的回归，以及绑定真实已封存输出的三类负控，不是换 criterion、补 transcript 或把旧 done 重贴。必须记录原样 criterion 的真实 exit 0、非空四臂/回验计数及三项具名语义拒绝；允许且保留 no_go。保留原 AC-021 criterion/expect、旧 canonical 字节、封存推理与 calibration-only 规则；报告中的耗时取自原运行收据，不伪造重跑读数。需要更新 implementation 绑定时给出只读派生的可复核来源链，禁止仅改 SHA 绕过防篡改。任何 required AC 缺证据均保持未完成，临时负控副本有界清理，原始产物不覆盖。

## Touches

- tools/experiments/cascade/check-cascade-v2.mjs
- tools/experiments/cascade/cascade-v2.mjs
- test/cascade-v2.test.ts
- docs/experiments/cascade-v2.md
- evidence/cascade/cascade-v2-evaluation.json
- tasks/gap-cascade-v2-report-only-verification.md