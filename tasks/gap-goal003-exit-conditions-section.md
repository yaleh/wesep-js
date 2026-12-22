---
id: gap-goal003-exit-conditions-section
title: "GOAL-003 充分性 insufficient：正文缺非空 ## 退出条件 节 —— 提案修订正文节结构（不改 AC 集合）"
status: needs-human
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

GOAL-003 充分性 insufficient：正文缺非空 ## 退出条件 节

### 1. 当前未被覆盖的部分（逐字引用）

GOAL-003 的正文在 store 里只有一段散文，`goal_get GOAL-003` 与 `goals/GOAL-003-…md` 两份读数一致，逐字如下：

> 背景：claudecodeui 的 Voice Input 是第一个消费方，当前用 Python/PyTorch 过滤。范围：只裁定接入结果，即消费方自己的 task 已完成、源码使用 wesep-js、证据文件存在。非目标：本库不替消费方登记/关闭任务、不写消费方源码、不代替其用户授权。退出条件：AC-005 通过——本库仅按对端 task id 读取其 status=done 并核对证据；未 done 时保持 active，且不作为本库已完成的证据。

本次提案点名两处未覆盖部分：

1. **退出条件只以行内散文存在，没有任何 `## ` 标题节。** 逐字引用：`退出条件：AC-005 通过——本库仅按对端 task id 读取其 status=done 并核对证据；未 done 时保持 active，且不作为本库已完成的证据。` 机械层因此读到的是「NONE」。
2. **范围句里的「源码使用 wesep-js」这条腿没有任何 AC 见证。** 逐字引用：`即消费方自己的 task 已完成、源码使用 wesep-js、证据文件存在。`

标题侧同一件事的表述逐字引用：`wesep-js 消费方落地：claudecodeui Voice Input 用本库替换 Python sidecar（对端裁定）` —— 「（对端裁定）」限定裁定权在对端，本库只读取。

### 2. 为什么现有 AC 集覆盖不了

- **机械层：不是「覆盖得不够」，而是根本读不到。** 0.39.0 的 `goalSufficiencyVerdict(goal, inScopeAcs)` 第一句是 `if (!hasExitConditions(body)) return "insufficient"`；`hasExitConditions` 走 `exitConditionsText → splitSections`，而 `splitSections` 的正则只认 `##[ \t]+…` 行。当前正文一个 `##` 行都没有，所以在域 AC 集（只有 AC-005）根本没被语义判官看过。用 0.39.0 bundle 的同一套函数对当前正文复算：`sections=[]`、`exitSections=0`、`scopeSections=0` ⇒ `insufficient`。`.quay/goal-sufficiency-followup.json` 里 GOAL-003 的 key 每轮不变，也正因为 key 的 `exit` 分量恒为空串。
- **语义层（若节存在，判官会读 `## 范围`）：** 范围句列了三条腿——task 已完成、源码使用 wesep-js、证据文件存在。AC-005 的 title/expect 只命名前两条（`status=done` + `接入证据文件存在`），判据命令也只校验指针 JSON、对端任务 `status: done`、`evidence[]` 每项存在且非空；它不读消费方源码，也没有任何断言涉及 wesep-js 在消费方源码里的出现。按 quay 的充分性语义（范围里写了但 AC 未命名的腿仍判 insufficient），这条腿会把语义判官继续推向 `insufficient`。
- 因此**加一条新 AC 修不好第一处**（缺节是机械层短路，AC 再多也执行不到）；而只补节、不动范围，第二处仍会让语义判官判 insufficient。两处必须在同一次正文修订里一起解决。

### 3. 为什么本提案覆盖得住（(b) 正文修订，不改 AC 集合）

提案把同一段散文拆成 `## 背景` / `## 范围` / `## 非目标` / `## 退出条件` 四节：

- `## 退出条件` 的文本**逐字保留**原行内退出条件，不放松任何判据；
- `## 非目标` 的文本**逐字保留**；
- `## 范围` 只做一处归位：把「源码使用 wesep-js」明确为**消费方接入任务自身裁定的内容**，本库读取其 task id / status / 证据路径，不独立复验消费方源码。依据不是本提案自创，而是 GOAL-003 自己的 origin（`本库只引用其 task id 并读取 status，不代替该裁定`）、`## 非目标`（`不写消费方源码`）与 `docs/PLAN.md` §10 原文：`本库的接入不在本库 goal 内裁定；消费方拟登记独立的接入任务（待其用户确认）`。换言之，现文本要求一条本 goal 结构上不该由本库见证的腿——这正是 (b) 分支的适用条件（exit/scope 文本要求多于本 goal 应承担的范围）。
- 修订后：`hasExitConditions` 为 true、`scopeSections` 为 1，机械层不再短路；语义判官看到的范围里每一条腿都有 AC 见证（前两条 = AC-005 的两条 clause，第三条 = 对端任务自身的裁定内容）。

本提案**不改 AC 集合**（仍只有 AC-005）、不改 AC-005 的 title/expect/criterion、不写 goal store、不翻任何 GOAL/AC 状态。

### 4. 若人不接受范围归位

那唯一的替代是另立一条独立见证「消费方源码使用 wesep-js」的新 AC（(a) 分支）——但那仍必须先补 `## 退出条件` 节，否则机械层继续短路。本任务只提出 (b)，替代路径不在本提案内。

<!-- dedup-ref -->
相关但不重复：`gap-consumer-adjudication-pointer`（status=ready）是 AC-005 的执行任务，交付 `evidence/consumer/consumer-integration.json`；本任务是 GOAL-003 正文修订提案，不改 AC 集合、不写指针，二者无依赖关系。

## AC

- [x] GOAL-003 正文含 `## 退出条件` 节且节文本非空，并与「拟用正文」中该节逐字相同（机械：用 0.39.0 `goal-body-sections` 的切分规则取节文本，`hasExitConditions` 等价判据打印 `true`，且该节与提案块逐字节 diff 为空）。
- [x] GOAL-003 正文含 `## 范围` 节且 `scopeSections()` 计数为 1、节文本非空（机械：同一脚本，`heading.startsWith("范围") && text.length > 0`）。
- [x] 用 0.39.0 的 `goalSufficiencyVerdict(goal, inScopeAcs)` 复算，GOAL-003 的机械 verdict 由 `insufficient` 变为 `not-evaluated`（机械：复刻 `splitSections`+`hasExitConditions` 的脚本对修订后正文打印 `hasExitConditions=true`；判据只在「缺节」这一点上从红转非红，语义判官此时才会被调用）。
- [x] 修订后 GOAL-003 仍为 `status: active`、AC-005 仍为 `status: active`，在域 AC 集仍只有 AC-005 一条（机械：`goal_get GOAL-003` 读 status；读 `goals/AC-005-*.md` 的 `^status:` 行）。
- [x] 正文修订由人裁定后经 `goal_write` 执行，执行者不得自行改写 goal 正文或翻任何 GOAL/AC 状态（待外部）

## DoD

- [ ] 人审阅本提案并给出裁定：接受（可带文字修订）或拒绝，裁定理由写入本任务正文（待外部）
- [ ] 接受时：GOAL-003 正文按裁定后的提案落地，`hasExitConditions` 为 `true`、`scopeSections` 非空，机械层不再直接判 `insufficient`；GOAL-003 仍 active、AC 集合未变，AC-005 判据行为不受影响（它仍只读 `evidence/consumer/consumer-integration.json` 与对端任务 status）。
- [ ] 拒绝时：任务以 `needs-human` 收尾，正文写明拒绝理由与替代路径（例如另立见证「源码使用 wesep-js」的新 AC），不改 goal 正文。
- [ ] 全程不写 goal store、不翻任何 AC/GOAL 状态；本任务只新增/提交自己的任务文件。

## Needs-Human

待裁定：是否接受上面的 GOAL-003 正文修订提案。接受 ⇒ 由人经 `goal_write` 改正文（或授权执行者改）；拒绝 ⇒ 请给出替代路径。本 agent 未写 goal store、未翻任何 GOAL/AC 状态。

## Touches

- `goals/GOAL-003-wesep-js-消费方落地-claudecodeui-voice-input-用本库替换-python-sidecar.md`
- `tasks/gap-goal003-exit-conditions-section.md`

## 拟用正文（提案，不应用）

修订后的 GOAL-003 body 全文（逐字节；`## 退出条件` 与 `## 非目标` 为原文逐字，`## 范围` 含上述归位）：

```markdown
## 背景

claudecodeui 的 Voice Input 是第一个消费方，当前用 Python/PyTorch 过滤。

## 范围

只裁定接入结果：消费方自己登记的接入任务已完成，且其裁定所引用的接入证据文件存在。
消费方的接入任务是否声明「源码已用 wesep-js 替换 Python sidecar」属于该任务自身裁定的内容
（docs/PLAN.md §10：本库的接入不在本库 goal 内裁定）；本库只读取该任务的 task id、status 与
证据路径，不独立复验消费方源码。

## 非目标

本库不替消费方登记/关闭任务、不写消费方源码、不代替其用户授权。

## 退出条件

AC-005 通过——本库仅按对端 task id 读取其 status=done 并核对证据；未 done 时保持 active，
且不作为本库已完成的证据。
```

## 裁定记录

2026-12-22，人（本项目用户）在会话中裁定：接受 (b) 范围归位，不改 AC 集合。

已应用（commit 83ef1c6）：GOAL-003 正文改为「背景 / 范围 / 非目标 / 退出条件」四节。「源码是否已用 wesep-js 替换」明确为消费方接入任务自身裁定的内容，本库只读 task id / status / 证据路径。`hasExitConditions` 复算 true、`scopeSections`=1；GOAL-003 仍 active，AC 集合仍为 {AC-005}，AC-005 判据行为未变。
