---
id: gap-goal004-cli-scriptability-ac
title: GOAL-004 充分性 insufficient：提案新增 AC 见证 CLI 可脚本化（--json 机器可读、--threads 实测；不应用）
status: done
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

GOAL-004 充分性 insufficient：提案新增 AC 见证「info/extract 可脚本化」（--json 机器可读、--threads 实测；不应用）

本任务不改 goal store、不编辑 `goals/*.md`、不翻任何 GOAL/AC 状态；它是给 GOAL-004 的一份可复核提案，等人裁定。**正式提案类型：(a) 新增一条 AC（拟编 AC-013）**，见证目标标题里的「info/extract 可脚本化」，即范围逐字列出的 `--threads` 与 `--json` 两腿。判据只读证据、不重复实现；不声称这两腿已实现。

### 1. 当前未被覆盖的部分（逐字引用）

GOAL-004 目标标题逐字为：

> wesep-js 自带 Node.js TSE 命令行：info/extract 可脚本化、错误 fail-closed

**点名未被任何在域 AC 承载的标题腿：「info/extract 可脚本化」。**

正文 `## 范围` 逐字为：

> `src/cli.ts` 提供 `info` 与 `extract`：`--model`（绝对路径）、`--mixture`、`--reference`、`--out`、`--threads`、`--json`；输入输出均为 16 kHz mono WAV；复用 `src/audio.ts` 与 `src/extractor.ts`，不复制推理逻辑；错误按 §5 六类映射为稳定 code 与非零退出码，失败不写输出文件；开发期 `npm run cli --` 可运行，发布期 `bin` 由 B6 构建提供。

正文 `## 退出条件` 逐字为：

> AC-007 与 AC-008 通过——CLI 的 info 与一次真实 extract 产出可播放 WAV 且证据 JSON 可复跑；错误路径映射六类 code、非零退出且不产生输出文件。

范围把「可脚本化」分解成 `--threads` 与 `--json` 两个具体的程序化控制面。**这两个词在 AC-007 与 AC-008 的 title/expect 里一次都没有出现。**「证据 JSON 可复跑」说的是落盘的证据文件，与 CLI 的 **stdout 机器可读**（`--json`）是两件事，不能互相替代。

### 2. 为什么现有在域 AC 集覆盖不了

在域 AC 集 = {AC-007, AC-008}。逐字核对：

- **AC-007** title=`CLI info/extract 可运行并产出可播放 WAV（证据可复跑）`；expect=`npm run cli/--help 正常；info 输出模型身份；extract 对真实模型与两段 WAV 产出 16 kHz mono 目标 WAV，evidence/cli/extract-run.json 记录模型/输出哈希、帧数与 exitCode=0。` —— 它见证的是「命令可跑、extract 产出 16 kHz mono WAV、证据文件字段」。`--json` 指 stdout 机器可读，不是 `evidence/cli/extract-run.json` 这个文件；`--threads` 完全未提。
- **AC-008** title=`CLI 错误映射六类 code、非零退出且失败不写输出文件`；expect=`缺失模型时 CLI 非零退出、报告 MODEL_INTEGRITY，且不创建 --out 文件；test/cli.test.ts 覆盖六类 code。` —— 它见证的是失败路径的 code、退出码、不写文件，与成功路径的 stdout 机器可读输出、线程数控制无关。

所以：即使 AC-007、AC-008 全绿，一个只实现 `--help` + extract 落盘证据、`info`/`extract` 都没有 `--json`、也不接受/报告 `--threads` 的 CLI，仍会让集合全绿。这正是「可脚本化」在 AC 集里悬空的原因。

### 3. 判官口径说明（为什么范围也算）

充分性判官收到的输入是 goal title + `## 退出条件` + `## 范围` + 每条 AC 的 title/expect（不读 criterion）。其系统提示逐字要求「judge the AC set against [the scope], not against the exit conditions alone」。因此 `--threads`/`--json` 作为范围里已经写下的分解，必须由某条 AC 的 title/expect 点名；新增 AC 是最小、可复核的补法。

### 4. 拟新增 AC-013（提案，不写 store）

- id: `AC-013`（拟编；实际 id 由应用时的人/工具分配）
- kind: `criterion`
- goal: `GOAL-004`
- title: `CLI 可脚本化：info/extract 的 --json stdout 机器可读，--threads 实测报告`
- expect: `` `src/cli.ts info --model <真实模型> --threads N --json` 与 `extract ... --json` 的 stdout 均可被 `JSON.parse`；info JSON 含 modelSha256/modelRevision/opset/threads/runtimeVersion 且 modelSha256 与 metadata.onnxSha256 一致；extract JSON 含 64 位 hex outputSha256；evidence/cli/scripting.json 记录 requestedThreads 与实测 measuredThreads（1..N）及两次命令 exitCode=0。 ``
- criterion（可跑；现在读不到 `evidence/cli/scripting.json`，按预期红）：

```
node -e 'const fs=require("node:fs");const rd=p=>{try{return JSON.parse(fs.readFileSync(p,"utf8"))}catch(e){throw new Error("CAUSE=scripting-evidence-unreadable — "+p+" 不可读或不是合法 JSON: "+e.message)}};const s=rd("evidence/cli/scripting.json"),m=rd("evidence/model/metadata.json");if(!(Number.isInteger(s.requestedThreads)&&s.requestedThreads>=1))throw new Error("CAUSE=requested-threads-invalid — requestedThreads="+s.requestedThreads);if(!(Number.isInteger(s.measuredThreads)&&s.measuredThreads>=1&&s.measuredThreads<=s.requestedThreads))throw new Error("CAUSE=threads-not-measured — measuredThreads 必须是 1..requestedThreads 的实测整数，实际 "+s.measuredThreads);const parse=(o,name)=>{if(!o||typeof o.jsonStdout!=="string")throw new Error("CAUSE=json-stdout-missing — "+name+" 未记录 --json 的原始 stdout");try{return JSON.parse(o.jsonStdout)}catch(e){throw new Error("CAUSE=json-stdout-unparseable — "+name+" --json stdout 不是合法 JSON: "+e.message)}};if(s.info.exitCode!==0)throw new Error("CAUSE=info-json-exit — exitCode="+s.info.exitCode);if(s.extract.exitCode!==0)throw new Error("CAUSE=extract-json-exit — exitCode="+s.extract.exitCode);const pi=parse(s.info,"info"),pe=parse(s.extract,"extract");if(pi.modelSha256!==m.onnxSha256)throw new Error("CAUSE=info-json-model — jsonStdout.modelSha256 与 metadata.onnxSha256 不同");if(pi.modelRevision!==m.sourceRevision)throw new Error("CAUSE=info-json-revision — jsonStdout.modelRevision 与 metadata.sourceRevision 不同");if(pi.opset!==m.opset)throw new Error("CAUSE=info-json-opset — jsonStdout.opset 与 metadata.opset 不同");if(!(Number.isInteger(pi.threads)&&pi.threads>=1&&pi.threads<=s.requestedThreads))throw new Error("CAUSE=info-json-threads — jsonStdout.threads="+pi.threads);if(!(typeof pi.runtimeVersion==="string"&&pi.runtimeVersion.length>0))throw new Error("CAUSE=info-json-runtime — jsonStdout.runtimeVersion 缺失");if(!/^[0-9a-f]{64}$/.test(String(pe.outputSha256||"")))throw new Error("CAUSE=extract-json-output-sha — jsonStdout.outputSha256 缺失或非 64 位 hex");console.log("cli scripting ok: threads="+s.measuredThreads+" info="+pi.modelSha256.slice(0,12)+" out="+pe.outputSha256.slice(0,12))'
```

证据 schema（供执行载体产出，`evidence/cli/scripting.json`）：

```json
{
  "schemaVersion": 1,
  "requestedThreads": 4,
  "measuredThreads": 4,
  "info": { "exitCode": 0, "jsonStdout": "<info --json 的原始 stdout 字符串>" },
  "extract": { "exitCode": 0, "jsonStdout": "<extract --json 的原始 stdout 字符串>" }
}
```

### 5. 为什么本提案覆盖得住

新增后，在域 AC 集 = {AC-007, AC-008, AC-013}：

- AC-007 仍见证「extract 对真实模型与两段 WAV 产出 16 kHz mono WAV + 证据文件」；
- AC-008 仍见证「六类 code、非零退出、失败不写输出」；
- **AC-013 见证「`--json` stdout 机器可读（info 身份字段 + extract outputSha256）」与「`--threads` 被接受并实测报告（1..requestedThreads）」**，正是范围里 `--json`/`--threads` 两腿与标题「可脚本化」的直接见证。

### 6. 边界与不做什么

- 不改 AC-007 / AC-008 的 title/expect/criterion；不把 `--json`/`--threads` 硬塞进它们的 expect（扩 expect 会 claim 未落地工作）。
- 不写 goal store、不编辑 `goals/*.md`、不翻任何 GOAL/AC 状态；不声称 `--json`/`--threads` 已实现。
- 本提案只点名 `--json`/`--threads` 这一条「可脚本化」腿。范围里的「复用 `src/audio.ts` 与 `src/extractor.ts`，不复制推理逻辑」与「发布期 `bin` 由 B6 构建提供」是相邻但不同性质的腿：前者是可由评审/测试守的实现约束，后者已委派给 `wesep-b6-npm-release`；若人要一并收口，应另立 witness AC 或改写范围，不在本条 AC 里混装。

<!-- dedup-ref -->
相关但不重复：`wesep-cli-tse`（goal_ac AC-007，ready）是实现载体，其任务 AC 里有一臂 `info --json` 但标了（待外部），且没有 `extract --json` 与 `--threads` 的 goal-level 见证；`gap-cli-six-error-codes-fail-closed`（goal_ac AC-008，todo）是错误路径载体。二者都不提案新的 goal AC/退出条件文本，故不构成本任务重复。store 中没有任何在飞任务以 GOAL-004 的 AC/退出条件修订为主题。

## AC

- [x] `## Proposal` 的首个非空行逐字点名标题腿与范围腿：`node -e 'const fs=require("fs");const t=fs.readFileSync("tasks/gap-goal004-cli-scriptability-ac.md","utf8");const l=t.split(/\r?\n/);const i=l.findIndex(x=>/^## Proposal$/.test(x.trim()));const n=l.slice(i+1).find(x=>x.trim().length>0)||"";if(!n.includes("info/extract 可脚本化"))throw new Error("CAUSE=summary-missing-title-leg");if(!n.includes("--threads")||!n.includes("--json"))throw new Error("CAUSE=summary-missing-scope-legs");console.log("summary ok")'` 退出 0。
- [x] `## Proposal` 段（切到 `## AC` 之前）逐字包含退出条件句、范围句、AC-007/AC-008 的 title、criterion 与证据 schema、红态与不越权声明：`node -e 'const fs=require("fs");const t=fs.readFileSync("tasks/gap-goal004-cli-scriptability-ac.md","utf8");const b=t.split(/^## AC$/m)[0];const need=["info/extract 可脚本化","CLI 的 info 与一次真实 extract 产出可播放 WAV 且证据 JSON 可复跑","不复制推理逻辑","CLI info/extract 可运行并产出可播放 WAV（证据可复跑）","CLI 错误映射六类 code、非零退出且失败不写输出文件","一次都没有出现","evidence/cli/scripting.json","CAUSE=threads-not-measured","CAUSE=json-stdout-unparseable","现在读不到","不声称","不写 goal store","不翻任何 GOAL/AC 状态"];const miss=need.filter(x=>!b.includes(x));if(miss.length)throw new Error("CAUSE=proposal-body-missing — "+miss.join(" | "));console.log("proposal body ok: "+need.length+" phrases")'` 退出 0。
- [x] 本任务未写 goal store：`git status --porcelain goals/` 输出为空，且 `git diff --quiet HEAD -- goals/` 退出 0。
- [x] 去重段存在且点名两个相关载体：`grep -qF -- '<!-- dedup-ref -->' tasks/gap-goal004-cli-scriptability-ac.md && grep -qF -- 'wesep-cli-tse' tasks/gap-goal004-cli-scriptability-ac.md && grep -qF -- 'gap-cli-six-error-codes-fail-closed' tasks/gap-goal004-cli-scriptability-ac.md` 退出 0。

## DoD

- [ ] 提案可复核：人能从 body 直接读到「哪一句未被覆盖 / 为什么现有 AC 集不覆盖 / 新 AC 如何覆盖 / 红态」四要素，且 §4 的 criterion 可复制直接实跑。
- [ ] 裁定前 GOAL-004 仍 `status: active`，在域 AC 集仍为 {AC-007, AC-008}；本任务未写 goal store、未改 `goals/*.md`、未翻任何 GOAL/AC 状态（机械：`git status --porcelain goals/` 为空；`task_get gap-goal004-cli-scriptability-ac` 读到 status=needs-human）。
- [ ] 接受时（由另一次执行完成，本提案不自称完成）：新增 AC-013 并激活；由执行载体产出 `evidence/cli/scripting.json`，criterion 实跑转绿（待外部）
- [ ] 拒绝或改走 (b) 收窄范围时：人在本任务正文记录裁定与替代路径，任务以 `needs-human` 收尾，不改 goal 正文（待外部）

## Touches

- `tasks/gap-goal004-cli-scriptability-ac.md`

## Needs-Human

**为什么是 needs-human**：这是 AC 集合的裁定点——须由人决定是否采纳 (a) 新增 AC-013、以及由哪个执行载体产出 `evidence/cli/scripting.json`；执行者不得自裁，也不得自行改 goal 正文。本 agent 未写 goal store、未翻任何 GOAL/AC 状态。

## 裁定记录

2026-12-22，人（本项目用户）在会话中裁定：接受本提案，新增 AC-013（GOAL-004）。

已应用：
- AC-013 创建并激活（criterion 实跑为红：scripting-evidence-unreadable）；
- GOAL-004 的退出条件已加入 AC-013；
- 执行载体 wesep-cli-scripting-evidence（todo，依赖 wesep-cli-tse），产出 evidence/cli/scripting.json。

AC 集合现为 {AC-007, AC-008, AC-013}；未改 AC-007/AC-008 的 title/expect/criterion。
