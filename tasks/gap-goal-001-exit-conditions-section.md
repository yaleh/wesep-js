---
id: gap-goal-001-exit-conditions-section
title: "补齐 GOAL-001 正文的 ## 退出条件 节（充分性 insufficient 的结构性修复提案）"
status: needs-human
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

GOAL-001 充分性 insufficient：正文缺非空 ## 退出条件 节

**未覆盖的退出条件（逐字引用自 `goals/GOAL-001-wesep-js-数值对等-硬门-onnx-与-python-推理在冻结样本上波形级一致.md` 正文）**：

> 退出条件：AC-001 与 AC-002 全部通过——阈值在结果前预注册，分桶覆盖参考 3/5/10 s 与长输入；未通过则保持 active、明确记录差距，且不得替换 Python sidecar。

**为什么现有 AC 集没有覆盖它**：不是语义覆盖不足，而是**结构性读不到**。充分性判官的机械谓词 `hasExitConditions`（`plugin/scripts/goal-body-sections.ts` → `exitConditionsText` → `splitSections`）只把 goal body 按 `## ` 标题切节，再取标题「段」含 `退出条件` 的节体；GOAL-001 的 body 是**一整段纯文本、零个 `## ` 标题**（实测：抽掉 frontmatter 后 `grep '^##'` 无任何输出），那句「退出条件：…」只是段内行内文字。于是 `exitConditionsText()` 返回 `""`、`hasExitConditions()` 为 false，判官在读任何在域 AC **之前**就 hard-return `insufficient`（硬规则镜像形态：把「写下了」读成「没写」，目标静默卡死）。因此该判决与 AC-001/AC-002 的内容无关——即便 AC 完全覆盖，只要缺 `## 退出条件` 节，目标就永远停在 active。

逐条对照退出条件句：pass 的三项（AC-001 与 AC-002 全通过、阈值在结果前预注册、分桶覆盖参考 3/5/10 s 与长输入）**确由现有 AC 承载**——AC-001 的 criterion 内含 `CAUSE=criteria-not-preregistered` 与 `git merge-base --is-ancestor` 先注册证明，且强制 `ref3s/ref5s/ref10s/inputLong` 四桶计分与阈值比较；AC-002 的 criterion 强制 `referenceSamples>=8`、`crossRecording===true`、`orderChanged===false`。唯一**没有 AC 承载**的是失败支路「未通过则保持 active、明确记录差距，且不得替换 Python sidecar」——它是失败态约束/流程规则，不是一条可判 pass 的验收项，硬塞成 AC 只会制造一条永远无法「通过」的判据。

**提案（选项 b：修订退出条件/范围文本，不改语义）**：把 GOAL-001 正文里已有的行内退出条件句**逐字**提升为独立的 `## 退出条件` 节，并把现有背景/范围/非目标整理为 `## 范围` 节，供判官读取。这是**纯结构修订**：不新增要求、不删要求、不改阈值；AC-001/AC-002 保持不变。为什么这样就覆盖了——`hasExitConditions(goalBody)` 将从 false 变为 true，机械层不再在读 AC 前短路；该节逐字携带失败支路约束，人类据 AC-001/AC-002 判 pass 条件即可。**不需要新增 AC**：退出条件句里的 pass 条件已被 AC-001/AC-002 完整编码，失败支路不是可判 pass 的 AC 形态。

**具体编辑（待人类批准后由人/执行者应用，本任务不执行、不写 goal store）**：目标文件 `goals/GOAL-001-wesep-js-数值对等-硬门-onnx-与-python-推理在冻结样本上波形级一致.md`，在 frontmatter 之后、现有行内正文改写为两节：

```markdown
## 范围

背景：现状是 Python/PyTorch sidecar，本库要用 ONNX Runtime 在 Node 中复现同一推理。范围：WeSep 2024 BSRNN + ECAPA（VoxCeleb1 checkpoint），输入为显式 mixture + reference 两段 16 kHz mono 波形。非目标：不训练/不微调/不量化、不做自动 enrollment、不做流式、不做 speaker verification。

## 退出条件

AC-001 与 AC-002 全部通过——阈值在结果前预注册，分桶覆盖参考 3/5/10 s 与长输入；未通过则保持 active、明确记录差距，且不得替换 Python sidecar。
```

⛔ 本任务只提案：不写 goal store、不改 `goals/*.md`、不翻转任何 GOAL/AC 状态；由人类裁定后另行执行。

<!-- dedup-ref --> 关联（非重复）：`wesep-a2-parity-thresholds`(AC-001)、`wesep-a4-consumer-dryrun`(AC-002)、`wesep-a3-export-fallback`（失败时保留 sidecar）是执行载体，不是本提案的重复；现有 store 中无任何在飞任务承载本目标的 AC/退出条件修订提案。

## AC

- [x] 任务体逐字引用退出条件句：`grep -qF '退出条件：AC-001 与 AC-002 全部通过——阈值在结果前预注册，分桶覆盖参考 3/5/10 s 与长输入；未通过则保持 active、明确记录差距，且不得替换 Python sidecar。' tasks/gap-goal-001-exit-conditions-section.md` 退出 0。
- [x] `## Proposal` 后首个非空行逐字等于 `GOAL-001 充分性 insufficient：正文缺非空 ## 退出条件 节`：`node -e 'const fs=require("fs");const l=fs.readFileSync("tasks/gap-goal-001-exit-conditions-section.md","utf8").split(/\r?\n/);const i=l.findIndex(x=>/^## Proposal$/.test(x.trim()));const next=l.slice(i+1).find(x=>x.trim().length>0);if(!next||next.trim()!=="GOAL-001 充分性 insufficient：正文缺非空 ## 退出条件 节"){console.error("first-line mismatch:["+(next||"")+"]");process.exit(1)}'` 退出 0。
- [x] body 指出未覆盖部件是「缺 `## 退出条件` 节」的结构性原因并点名谓词：`grep -qF 'hasExitConditions' tasks/gap-goal-001-exit-conditions-section.md && grep -qF 'goal-body-sections.ts' tasks/gap-goal-001-exit-conditions-section.md` 退出 0。
- [x] body 逐条说明 AC-001（预注册 + 四桶）与 AC-002（≥8 跨录音 dry run）已承载 pass 条件、且明确不新增 AC：`grep -qF '不需要新增 AC' tasks/gap-goal-001-exit-conditions-section.md && grep -qF 'AC-001' tasks/gap-goal-001-exit-conditions-section.md && grep -qF 'AC-002' tasks/gap-goal-001-exit-conditions-section.md` 退出 0。
- [x] body 给出具体目标文件与逐字 `## 退出条件` 节内容：`grep -qF 'goals/GOAL-001-' tasks/gap-goal-001-exit-conditions-section.md && grep -qF '## 退出条件' tasks/gap-goal-001-exit-conditions-section.md` 退出 0。

## DoD

- [ ] 提案可复核：上述 AC 全绿，且人类 reviewer 能从 body 直接读到「哪一句未被覆盖 / 为什么读不到 / 改哪一节 / 改成什么逐字内容」四要素。
- [ ] 真实落地（人类批准后、由另一次执行完成，本提案不自称完成）：`goals/GOAL-001-wesep-js-数值对等-硬门-onnx-与-python-推理在冻结样本上波形级一致.md` 的 body 出现非空 `## 退出条件` 节，`exitConditionsText(goalBody)` 非空且 `hasExitConditions()` 为 true；不是把「提案写完」当成「目标已修好」。
- [ ] 未越权：本任务未写 goal store、未改 `goals/*.md`、未翻转任何 GOAL/AC 状态；终态为 `status: needs-human` 等人类裁定。
- [ ] 人类裁定有记录：reviewer 批准 / 否决 / 改写后，由人写回结论；执行者不自裁、不自行改退出条件。

## Touches

- goals/GOAL-001-wesep-js-数值对等-硬门-onnx-与-python-推理在冻结样本上波形级一致.md
- tasks/gap-goal-001-exit-conditions-section.md

## 裁定记录

2026-12-22，人（本项目用户）在会话中裁定：接受本提案并立即应用。

已应用（commit 318df92）：GOAL-001 正文改为「背景 / 范围 / 非目标 / 退出条件」四节，原文逐字保留；不改 AC 集合。用 0.39.0 的 `splitSections`/`exitConditionsText` 复算：`hasExitConditions` 为 true、`scopeSections` 为 1；GOAL-001 仍为 active，AC-001/AC-002 仍 active。
