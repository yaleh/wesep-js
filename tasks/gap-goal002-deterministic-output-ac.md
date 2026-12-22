---
id: gap-goal002-deterministic-output-ac
title: GOAL-002 充分性 insufficient：提案新增 AC-006 见证「合法模型包确定输出」+ session 按 revision
  懒加载（不应用）
status: needs-human
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

GOAL-002 充分性 insufficient：正文缺非空 ## 退出条件 节

本任务不改 goal store、不编辑 `goals/*.md`、不翻任何 GOAL/AC 状态；它是给 GOAL-002 的一份可复核提案，等人裁定。**正式提案类型：(a) 新增一条 AC（拟编 AC-006）**，见证目标标题第一句里当前没有任何在域 AC 承载的「合法模型包确定输出」，并一并见证范围里的「inference session 按 revision 懒加载」。同一处正文修订还**必须**补 `## 退出条件` 节——那是任何修复都绕不开的机械必要条件（§3），不是第二个语义提案。

### 1. 当前未被覆盖的部分（逐字引用）

GOAL-002 目标标题逐字为：

> wesep-js 运行时可用：合法模型包确定输出，六类错误 fail-closed，info() 返回实测身份

正文的退出条件句（当前是段落内联散文，逐字）为：

> 退出条件：AC-003 与 AC-004 通过——套件全绿且六类错误均有覆盖，info() 字段与模型包 metadata 一致或为实测值。

正文范围句（逐字）为：

> 范围：模型包完整性/哈希校验、六类结构化错误（ModelIntegrity/UnsupportedModel/InvalidAudio/ReferenceLength/InputTooLong/Inference）、info() 实测身份、inference session 按 revision 懒加载。

**点名未被任何在域 AC 承载的两条腿：**

1. **标题第一句「合法模型包确定输出」** —— 没有任何在域 AC 断言「同一合法模型包 + 同一输入，两次输出逐元素相同」。这不是范围外要求：`docs/PLAN.md` §10 逐字写着「本库只保证『给定合法的模型包与两段音频，输出确定的目标音频』」，确定输出就是本库的核心承诺。
2. **范围里的「inference session 按 revision 懒加载」** —— 没有任何在域 AC 断言 session 复用/重建。`docs/PLAN.md` §4.2「关键约束」逐字要求「`InferenceSession` 按 model revision 懒加载并缓存，不得每个音频段创建」。

### 2. 为什么现有 AC 集覆盖不了

不是机械缺失，而是**判据本身没有断言这两条**（已直接读 `goals/AC-003-*.md` 与 `goals/AC-004-*.md` 的 `criterion` 原文核对）：

- **AC-003**（`六类结构化错误 fail-closed 且套件全绿`）的 `criterion` 只做两件事：跑 `npm test` 要求 exit 0；并在 `src/` 与 `test/` 的源码文本里 `includes()` 六个错误类名。它不执行两次推理、不比对输出，因此「确定输出」既不是它的 `expect` 也不是它能判的读数；它判的是「套件绿 + 六个类名出现在代码里」。
- **AC-004**（`info() 返回实测运行时身份`）的 `criterion` 只读 `evidence/runtime/info.json` 与 `evidence/model/metadata.json`，核对 `modelSha256/modelRevision/opset/threads/requestedThreads/runtimeVersion` 与 `exitCode:0`。它不数 session、不比对两次输出，因此懒加载与确定性都不在它的判据里。

所以即便 AC-003、AC-004 全绿，一个合法模型包仍可能每次输出不同、或每个音频段都重建 session，而目标仍被判「通过」。这正是标题第一句在 AC 集里悬空的原因。

### 3. 机械必要条件：必须同时补 `## 退出条件` 节

即使新增 AC-006，只要 GOAL-002 正文仍是一整段无标题散文，机械充分性判定仍会直接短路：0.39.0 的 `goalSufficiencyVerdict(goal, inScopeAcs)` 第一句是 `if (!hasExitConditions(String(goal.body ?? ""))) return "insufficient"`；`hasExitConditions` → `exitConditionsText` → `splitSections`（`scripts/dist/goal-driver.js`；源 `plugin/scripts/goal-body-sections.ts`）只认 `##[ \t]+…` 的 markdown 标题节。当前 `goals/GOAL-002-*.md` 去掉 frontmatter 后 `grep '^##'` 无任何输出，`exitConditionsText()` 返回 `""`。故「把内联退出条件句逐字提升为 `## 退出条件` 节」写成同一处正文修订的机械必要条件——它不是第二条提案，而是让 (a) 生效的前提。

### 4. 为什么本提案覆盖得住

新增 AC-006 后，在域 AC 集 = {AC-003, AC-004, AC-006}：

- AC-003 见证「六类错误 fail-closed + 套件全绿」；
- AC-004 见证「info() 实测身份与 metadata 一致或实测值」；
- **AC-006 见证「合法模型包确定输出」与「session 按 revision 懒加载」**（criterion 见 §5）。

同时补上 `## 退出条件` 节后，`hasExitConditions` 为 true，机械层不再短路，语义判官才有可能看到这个完备的集合。

### 5. 拟新增 AC-006（提案，不写）

- id: `AC-006`
- kind: `criterion`
- goal: `GOAL-002`
- title: `合法模型包确定输出且 session 按 revision 懒加载`
- expect: `给定同一合法模型包与同一输入，连续两次 extract() 输出逐元素完全相同（确定性）；同一 model revision 的连续调用只创建 1 个 InferenceSession、不同 revision 创建新 session（懒加载并缓存）；evidence 与 metadata.onnxSha256 绑定，证明被测模型身份。`
- criterion（可跑，读 `evidence/runtime/determinism.json` 与 `evidence/model/metadata.json`）：

```bash
node -e 'const fs=require("node:fs");const rd=p=>{try{return JSON.parse(fs.readFileSync(p,"utf8"))}catch(e){throw new Error("CAUSE=determinism-artifact-unreadable — "+p+" 不可读或不是合法 JSON: "+e.message)}};const d=rd("evidence/runtime/determinism.json"),m=rd("evidence/model/metadata.json");if(!(Number.isInteger(d.runs)&&d.runs>=2))throw new Error("CAUSE=determinism-runs-missing — 需 runs>=2，实际 "+d.runs);if(!Array.isArray(d.outputSha256)||d.outputSha256.length!==d.runs)throw new Error("CAUSE=determinism-outputs-missing — outputSha256 必须与 runs 同长");if(new Set(d.outputSha256).size!==1)throw new Error("CAUSE=determinism-violated — 同一输入多次输出哈希不同: "+JSON.stringify(d.outputSha256));if(!(d.maxAbsDiff===0))throw new Error("CAUSE=determinism-diff — 输出未逐元素完全相同，maxAbsDiff="+d.maxAbsDiff);if(!(d.sessionsCreated&&d.sessionsCreated.sameRevision===1))throw new Error("CAUSE=session-not-cached — 同一 revision 连续调用应只建 1 个 session，实际 "+(d.sessionsCreated&&d.sessionsCreated.sameRevision));if(!(d.sessionsCreated&&d.sessionsCreated.distinctRevision===2))throw new Error("CAUSE=session-revision-not-rebuilt — 不同 revision 应建 2 个 session，实际 "+(d.sessionsCreated&&d.sessionsCreated.distinctRevision));if(d.modelSha256!==m.onnxSha256)throw new Error("CAUSE=determinism-model-mismatch — determinism.json 的 modelSha256 与 metadata.onnxSha256 不同");if(d.exitCode!==0)throw new Error("CAUSE=determinism-run-failed — 产出 determinism.json 的运行 exitCode="+d.exitCode);console.log("determinism ok: sha="+d.outputSha256[0].slice(0,12)+" sessions(cache=1,rebuild=2)")'
```

红态说明：`evidence/runtime/determinism.json` 现在不存在，判据现读会以 `CAUSE=determinism-artifact-unreadable` exit 非 0——这是正确的红，不是本提案的失败。由执行载体产出该 JSON 后转绿。执行载体二选一（人裁定）：扩 `wesep-b2-extractor`（其任务 AC 已含「同一 revision 连续两次 extract 只建 1 个 session」的 stub 计数），或另立一条专用执行任务。

同一处正文修订拟补的 `## 退出条件` 节（逐字保留原内联句）：

```markdown
## 退出条件

AC-003 与 AC-004 通过——套件全绿且六类错误均有覆盖，info() 字段与模型包 metadata 一致或为实测值。
```

改完后 `hasExitConditions` 为 true；语义判官看到的集合 = {AC-003, AC-004, AC-006}。

### 6. 边界与不做什么

- 不改 AC-003 / AC-004 的 title/expect/criterion；不把两条未断言的腿硬塞进它们的 expect（扩 expect 可能 claim 未落地工作）。
- 不写 goal store、不写 `goals/*.md`、不翻任何 GOAL/AC 状态。
- 不声称「合法模型包确定输出」已实现；本提案只补**见证**，实现仍靠执行载体。
- 若人认为「确定输出 / 懒加载」不应成为目标级退出条件，那是 (b) 分支（改范围/退出条件文本，收窄范围）；但 PLAN §10 与 §4.2 的原文支持它们属于本库承诺，故本提案默认 (a)。

<!-- dedup-ref -->
相关但不重复：`gap-six-fail-closed-error-classes`(AC-003 执行)、`wesep-b2-extractor`(AC-004 执行，含 session 计数)是执行载体，不是本提案；store 里没有承载 GOAL-002 的 AC/退出条件修订的在飞任务。GOAL-001 / GOAL-003 的 `gap-goal-001-exit-conditions-section` / `gap-goal003-exit-conditions-section` 是兄弟目标的同类充分性提案，机制可参照、目标不同，不构成本任务的重复。

## AC

- [x] 任务体逐字引用目标标题第一句与内联退出条件句：`grep -qF '合法模型包确定输出' tasks/gap-goal002-deterministic-output-ac.md && grep -qF '退出条件：AC-003 与 AC-004 通过——套件全绿且六类错误均有覆盖，info() 字段与模型包 metadata 一致或为实测值。' tasks/gap-goal002-deterministic-output-ac.md` 退出 0。
- [x] `## Proposal` 后首个非空行逐字等于 `GOAL-002 充分性 insufficient：正文缺非空 ## 退出条件 节`：`node -e 'const fs=require("fs");const l=fs.readFileSync("tasks/gap-goal002-deterministic-output-ac.md","utf8").split(/\r?\n/);const i=l.findIndex(x=>/^## Proposal$/.test(x.trim()));const next=l.slice(i+1).find(x=>x.trim().length>0);if(!next||next.trim()!=="GOAL-002 充分性 insufficient：正文缺非空 ## 退出条件 节"){console.error("first-line mismatch:["+(next||"")+"]");process.exit(1)}'` 退出 0。
- [x] body 点名两条未被现有 AC 断言的腿，并引用被核对过的 AC 判据事实：`grep -qF '合法模型包确定输出' tasks/gap-goal002-deterministic-output-ac.md && grep -qF 'inference session 按 revision 懒加载' tasks/gap-goal002-deterministic-output-ac.md && grep -qF 'includes()' tasks/gap-goal002-deterministic-output-ac.md && grep -qF 'evidence/runtime/info.json' tasks/gap-goal002-deterministic-output-ac.md` 退出 0。
- [x] body 给出 AC-006 的完整可跑 criterion 与确定性/懒加载两个读数：`grep -qF 'evidence/runtime/determinism.json' tasks/gap-goal002-deterministic-output-ac.md && grep -qF 'CAUSE=determinism-violated' tasks/gap-goal002-deterministic-output-ac.md && grep -qF 'CAUSE=session-not-cached' tasks/gap-goal002-deterministic-output-ac.md` 退出 0。
- [x] body 说明机械必要条件（补 `## 退出条件` 节）并引用短路谓词：`grep -qF 'hasExitConditions' tasks/gap-goal002-deterministic-output-ac.md && grep -qF '## 退出条件' tasks/gap-goal002-deterministic-output-ac.md` 退出 0。
- [x] body 明示不越权：`grep -qF '不写 goal store' tasks/gap-goal002-deterministic-output-ac.md && grep -qF '不翻任何 GOAL/AC 状态' tasks/gap-goal002-deterministic-output-ac.md` 退出 0。

## DoD

- [ ] 提案可复核：上述 AC 全绿，且人能从 body 直接读到「哪一句未被覆盖 / 为什么现有 AC 不覆盖 / 新 AC 如何覆盖 / 机械必要条件」四要素。
- [ ] 裁定前 GOAL-002 仍 `status: active`、在域 AC 集仍为 {AC-003, AC-004}；本任务未写 goal store、未改 `goals/*.md`、未翻任何 GOAL/AC 状态（机械：`git status --porcelain goals/` 为空；`task_get gap-goal002-deterministic-output-ac` 读 status=needs-human）。
- [ ] 接受时（由另一次执行完成，本提案不自称完成）：新增 AC-006 记录、GOAL-002 正文补非空 `## 退出条件` 节，`hasExitConditions` 为 true，语义判官获得 {AC-003, AC-004, AC-006}（待外部）。
- [ ] 拒绝或改走 (b) 收窄范围时：人在本任务正文记录裁定与替代路径，任务以 `needs-human` 收尾，不改 goal 正文（待外部）。

## Touches

- goals/GOAL-002-wesep-js-运行时可用-合法模型包确定输出-六类错误-fail-closed-info-返回实测身份.md
- tasks/gap-goal002-deterministic-output-ac.md

## Needs-Human

**为什么是 needs-human**：这是 AC 集合与 GOAL-002 正文修订的裁定点——须由人决定是否新增 AC-006、补 `## 退出条件` 节，并指定执行载体；执行者不得自裁，也不得自行改 goal 正文。本 agent 未写 goal store、未翻任何 GOAL/AC 状态。

## 裁定记录

2026-12-22，人（本项目用户）在会话中裁定：接受提案 (a) 新增 AC-006，并同时补 `## 退出条件` 节。

已应用：
- 新建并激活 AC-006（commit d578b14 / 64643c4）：判据实跑为红并带 `CAUSE=determinism-artifact-unreadable`，status=active；
- GOAL-002 正文改为「背景 / 范围 / 非目标 / 退出条件」四节，范围加入「同一合法模型包与同一输入两次输出确定一致」，退出条件点名 AC-003 / AC-004 / AC-006（commit 768cd57）；
- 执行载体 `wesep-b2-extractor` 增加 determinism 证据 AC 与 Touches（`tools/evidence/run-determinism.mjs`、`evidence/runtime/determinism.json`，commit 358f56c）。

AC 集合现为 {AC-003, AC-004, AC-006}；未改 AC-003/AC-004 的 title/expect/criterion。
