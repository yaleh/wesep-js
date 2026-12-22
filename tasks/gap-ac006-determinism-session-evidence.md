---
id: gap-ac006-determinism-session-evidence
title: AC-006 载体：真实模型包复跑确定输出 + revision 懒加载并纳入套件守护
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-006
---
## Proposal

GOAL-002 / AC-006（「合法模型包确定输出，且 session 按 revision 懒加载」）当前已由 `evidence/runtime/determinism.json` + `evidence/model/metadata.json` 的判据见证，判据今日实跑 exit 0（`determinism ok: sha=315eb75be404 sessions(cache=1,rebuild=2)`）。但任务库里没有任何任务以顶层 `goal_ac: AC-006` 声明承载它：产出首批证据的 `wesep-b2-extractor` 已 done 且 `goal_ac: AC-004`；`gap-goal002-deterministic-output-ac` 是新增 AC-006 的提案（done，`goal_ac: null`）。即 AC-006 有证据、无执行载体——驱动按 `goal_ac` 归属时看到空位。

本任务补上 AC-006 的载体，并把一次性证据变成可回归的守卫：

1. **真实包复跑**：在 `/tmp/wesep-model-pkg`（`model.onnx` sha256 `257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`，`sourceRevision` `4c899c49c300a83f9cfd0d06a4acde7894abae0c`）上执行 `node tools/evidence/run-determinism.mjs --model /tmp/wesep-model-pkg --runs 2 --out /tmp/ac006-determinism.json`，断言重跑产物的 `outputSha256` 与已入库 `evidence/runtime/determinism.json` 完全一致，且 `maxAbsDiff===0`、`sessionsCreated.sameRevision===1`、`sessionsCreated.distinctRevision>=2`。这证明「同一输入两次输出逐元素相同 + 同一 revision 只建一个 session、不同 revision 各建一个」在当下源码上真的成立，而不是读一份旧 JSON。
2. **套件守护**：新增 `test/determinism-evidence.test.ts`，用 `node:test` + `node:assert/strict` 读入库的 `evidence/runtime/determinism.json` 与 `evidence/model/metadata.json`，断言 AC-006 的全部不变量（`runs>=2`、`outputSha256` 单一值、`maxAbsDiff===0`、`sameRevision===1`、`distinctRevision>=2`、`modelSha256===onnxSha256`、`exitCode===0`）。证据一旦漂移，`npm test` 直接变红。测试名以 `determinism evidence` 开头，便于单独选中。
3. **实跑判据**：执行 AC-006 的 criterion 命令与 `npm test`，把复跑读数写进本任务 `## Verification`。

不做 `wesep-b2-extractor` 已完成的实现工作：不新增/修改 `src/extractor.ts` 的懒加载逻辑（已由该任务的 stub 计数单测覆盖），只做真实模型包复跑、证据回归守护与判据实跑。

<!-- dedup-ref --> 相关但不重复：`wesep-b2-extractor`（done，`goal_ac: AC-004`）是懒加载实现与首批证据的产出者；`gap-goal002-deterministic-output-ac`（done）是新增 AC-006 的提案。两者都不以 `goal_ac: AC-006` 归属本判据。`task-granularity-advice` 对拟议 Touches 返回 `peers: []`，按「独立验收」保留为独立任务。

## AC

- [x] `node tools/evidence/run-determinism.mjs --model /tmp/wesep-model-pkg --runs 2 --out /tmp/ac006-determinism.json` 退出 0，stdout 含 `runs=2`、`uniqueOutputs=1`、`maxAbsDiff=0`、`sessions(sameRevision=1, distinctRevision=2)`。
- [x] 重跑与入库证据哈希一致，且不变量成立：`node -e 'const fs=require("node:fs");const a=JSON.parse(fs.readFileSync("/tmp/ac006-determinism.json","utf8")),b=JSON.parse(fs.readFileSync("evidence/runtime/determinism.json","utf8"));if(JSON.stringify(a.outputSha256)!==JSON.stringify(b.outputSha256))throw new Error("CAUSE=rerun-hash-drift — 重跑 outputSha256 与入库证据不一致");if(a.maxAbsDiff!==0)throw new Error("CAUSE=rerun-maxAbsDiff — "+a.maxAbsDiff);if(a.sessionsCreated.sameRevision!==1)throw new Error("CAUSE=rerun-session-not-cached — "+a.sessionsCreated.sameRevision);if(a.sessionsCreated.distinctRevision<2)throw new Error("CAUSE=rerun-session-revision-not-rebuilt — "+a.sessionsCreated.distinctRevision);console.log("rerun ok: sha="+a.outputSha256[0].slice(0,12))'` 退出 0。
- [x] `node --import tsx --test test/determinism-evidence.test.ts` 退出 0，且 `grep -qF 'evidence/runtime/determinism.json' test/determinism-evidence.test.ts && grep -qF 'determinism evidence' test/determinism-evidence.test.ts` 退出 0。
- [x] AC-006 criterion 原样实跑退出 0（命令逐字取自 `goals/AC-006-合法模型包确定输出-且-session-按-revision-懒加载.md`，cwd 为仓库根）：`node -e 'const fs=require("node:fs");const rd=p=>{try{return JSON.parse(fs.readFileSync(p,"utf8"))}catch(e){throw new Error("CAUSE=determinism-artifact-unreadable — "+p+" 不可读或不是合法 JSON: "+e.message)}};const d=rd("evidence/runtime/determinism.json"),m=rd("evidence/model/metadata.json");if(!(Number.isInteger(d.runs)&&d.runs>=2))throw new Error("CAUSE=determinism-runs-missing — 需 runs>=2，实际 "+d.runs);if(!Array.isArray(d.outputSha256)||d.outputSha256.length!==d.runs)throw new Error("CAUSE=determinism-outputs-missing — outputSha256 必须与 runs 同长");if(new Set(d.outputSha256).size!==1)throw new Error("CAUSE=determinism-violated — 同一输入多次输出哈希不同: "+JSON.stringify(d.outputSha256));if(!(d.maxAbsDiff===0))throw new Error("CAUSE=determinism-diff — 输出未逐元素完全相同，maxAbsDiff="+d.maxAbsDiff);if(!(d.sessionsCreated&&d.sessionsCreated.sameRevision===1))throw new Error("CAUSE=session-not-cached — 同一 revision 连续调用应只建 1 个 session，实际 "+(d.sessionsCreated&&d.sessionsCreated.sameRevision));if(!(d.sessionsCreated&&d.sessionsCreated.distinctRevision>=2))throw new Error("CAUSE=session-revision-not-rebuilt — 不同 revision 应各自新建 session，实际 "+(d.sessionsCreated&&d.sessionsCreated.distinctRevision));if(d.modelSha256!==m.onnxSha256)throw new Error("CAUSE=determinism-model-mismatch — determinism.json 的 modelSha256 与 metadata.onnxSha256 不同");if(d.exitCode!==0)throw new Error("CAUSE=determinism-run-failed — 产出 determinism.json 的运行 exitCode="+d.exitCode);console.log("determinism ok: sha="+d.outputSha256[0].slice(0,12)+" sessions(cache=1,rebuild="+d.sessionsCreated.distinctRevision+")")'` 退出 0。
- [x] `npm test` 退出 0（新增的 `test/determinism-evidence.test.ts` 被 `test/*.test.ts` 收集并通过）。

## DoD

- [x] 真落地：在真实模型包上连续两次 `extract()` 的输出逐元素完全相同（入库证据与重跑产物 `outputSha256` 同为 `315eb75be40472445652eac4a691249c32a80071f63f3ed3abddc97e1b532b8e`、`maxAbsDiff=0`），同一 revision 只创建 1 个 session、不同 revision 各创建一个，`determinism.json.modelSha256 === metadata.onnxSha256 === 257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`。
- [x] 回归守护真实生效：把 `evidence/runtime/determinism.json` 的 `maxAbsDiff` 临时改成非 0（或同法扰动一个不变量）时 `node --import tsx --test test/determinism-evidence.test.ts` 变红；恢复后 `npm test` 全绿。
- [x] `## Verification` 记录复跑命令、重跑 `outputSha256`、`sessionsCreated` 计数与 AC-006 criterion 的 exit 0 读数。
- [x] 任务自身以顶层 `goal_ac: AC-006` 归属本判据（机械：`grep -q '^goal_ac: AC-006$' tasks/gap-ac006-determinism-session-evidence.md` 退出 0）。

## Touches

- `tools/evidence/run-determinism.mjs`
- `evidence/runtime/determinism.json`
- `evidence/model/metadata.json`
- `test/determinism-evidence.test.ts`
- `tasks/gap-ac006-determinism-session-evidence.md`

## Verification

- 复跑命令（worktree 仓库根）：`node tools/evidence/run-determinism.mjs --model /tmp/wesep-model-pkg --runs 2 --out /tmp/ac006-determinism.json` → exit 0；stdout：`run-determinism: ok runs=2 uniqueOutputs=1 maxAbsDiff=0 sessions(sameRevision=1, distinctRevision=2) modelSha256=257d6c0c990f`。
- 重跑 `outputSha256`：`315eb75be40472445652eac4a691249c32a80071f63f3ed3abddc97e1b532b8e`（两次运行同值，`uniqueOutputs=1`），与入库 `evidence/runtime/determinism.json` 完全一致；`maxAbsDiff=0`。
- `sessionsCreated`：`sameRevision=1`、`distinctRevision=2`；`modelSha256 === metadata.onnxSha256 === 257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`；`exitCode=0`。
- AC-006 criterion（逐字原样，cwd=仓库根）→ exit 0；stdout：`determinism ok: sha=315eb75be404 sessions(cache=1,rebuild=2)`。
- 重跑一致判据（AC-2）→ exit 0；stdout：`rerun ok: sha=315eb75be404`。
- `node --import tsx --test test/determinism-evidence.test.ts` → `tests 4 / pass 4 / fail 0`，exit 0。
- 红线/回归守护：临时把 `evidence/runtime/determinism.json` 的 `maxAbsDiff` 改为 `0.5` → 该测试变红（`fail 1`，`AssertionError: maxAbsDiff must be 0`）；`git checkout` 恢复后重跑 → exit 0（绿）。
- `npm test` → `tests 94 / pass 94 / fail 0`，exit 0（`test/determinism-evidence.test.ts` 被 `test/*.test.ts` 收集）。
- `npm run typecheck` → exit 0。
- 归属：`grep -q '^goal_ac: AC-006$' tasks/gap-ac006-determinism-session-evidence.md` → exit 0（frontmatter 已有 `goal_ac: AC-006`）。

## ADR-007 暗轴

该轴仍暗,理由:本任务只新增 AC-006 确定性与 session 懒加载的证据回归测试，未改动 src/ 分层或依赖方向，未运行 ArchGuard 图轴测量，无可测的 L_D/L_G 数值读数。
