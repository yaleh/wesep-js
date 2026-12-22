---
id: gap-consumer-adjudication-pointer
title: 登记消费方接入裁定：只读对端接入任务 status=done 并写 evidence/consumer/consumer-integration.json
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-005
---
## Proposal

AC-005（GOAL-003）要求本库只读取消费方自己的裁定，不代替它：`evidence/consumer/consumer-integration.json` 记录对端真实接入任务的 `taskId`、`consumerRoot`（可选 `tasksDir`，默认 `tasks`）与接入证据文件列表，且对端该任务文件现读 `status: done`；本库不创建、不修改、不翻转对端任务，也不代替对端用户确认。

立案时现状（2026-12-22 实测，只读）：

- `evidence/consumer/` 不存在；AC-005 判据实跑 exit 1，报 `CAUSE=consumer-pointer-unreadable — evidence/consumer/consumer-integration.json 不可读或不是合法 JSON`（goal 证据记录于 2026-12-22T02:03:51Z）。
- 消费方仓库为 `/data/home/yale/work/claudecodeui`，其 task store 是 `/data/home/yale/work/claudecodeui/tasks`（2052 个任务文件）。按 `wesep` 全文搜索只命中 4 个研究/评估类 gap 任务：`gap-target-speaker-tse-model-comparison`、`gap-target-speaker-realtse-tfmap-offline-quality`、`gap-target-speaker-realtse-tfmap-causal-cpu` 均 done，`gap-target-speaker-solospeech-same-corpus` 为 needs-human；它们都不是「Voice Input 用 wesep-js 替换 Python sidecar」的接入任务。
- GOAL-003 origin 与 `docs/PLAN.md` §10 记录：消费方称接入任务由其自行登记，待其用户确认。本库的职责边界（§5.1、§10）也明确不替消费方登记/关闭任务。

执行路径（顺序不可颠倒）：

1. 只读定位：在消费方 store 里找它自己登记并裁定的接入任务，读出真实 task id、其文件现读 `status`、以及该任务在自己 body/证据里引用的运行证据文件（parity 报告、dry run 结果、sidecar 替换后的实测日志等）。不允许把研究/评估类 gap 任务冒名为接入任务，也不允许本库代写对端任务或改其 status。
2. 仅当该任务现读 `status: done` 且所引证据文件真实存在且非空时，写本库的 `evidence/consumer/consumer-integration.json`：`{"taskId": "<对端 task id>", "consumerRoot": "/data/home/yale/work/claudecodeui", "tasksDir": "tasks", "evidence": ["<对端证据绝对路径>", …]}`，然后在本库根目录实跑 AC-005 判据，确认 exit 0 且 stdout 为 `consumer ok: task=<id> status=done evidence=<n>`。

若第 1 步找不到接入任务、或它现读不是 done：本库不写指针、不代裁，任务转 `needs-human` 并在 body 逐项写明缺失项（「消费方接入任务仍未登记」或 `<taskId> 当前 status=<x>`，附对端原文引用）与待确认事项（消费方用户确认）。此时 AC-005 仍为 false，这是正确读数而非本任务失败。

Touches 范围只有本库的指针文件与本任务自身文件；不需要另写测试文件——覆盖检查就是 AC-005 的 `criterion` 命令（直接读该指针并与对端任务 status 交叉核对），另起 test 文件会与 GOAL-002 的套件脚手架任务（`npm test`）重复并抢占同一文件面。

## AC

- [ ] `evidence/consumer/consumer-integration.json` 已写入本库并被 git 跟踪，可被 `JSON.parse` 读取，且 `taskId` 匹配 `/^[A-Za-z0-9][A-Za-z0-9._-]*$/`、`consumerRoot` 是非空字符串、`evidence` 是非空数组（机械：`node -e 'const fs=require("node:fs");const p=JSON.parse(fs.readFileSync("evidence/consumer/consumer-integration.json","utf8"));const ok=/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(String(p.taskId||""))&&typeof p.consumerRoot==="string"&&p.consumerRoot.length>0&&Array.isArray(p.evidence)&&p.evidence.length>0;if(!ok)process.exit(1);console.log("pointer ok: "+p.taskId)'` 取 exit code）。
- [ ] 指针的 `taskId` 是消费方自己登记并裁定的接入任务（非研究/评估类 gap 任务），其文件 `<consumerRoot>/<tasksDir>/<taskId>.md` 现读 `status: done`；本库从未创建或编辑该文件（机械：对端文件 `grep -m1 '^status:'` 得 done，且 `git -C /data/home/yale/work/claudecodeui status --porcelain` 不含该路径）。该对端裁定只能由消费方写入（待外部）
- [ ] `evidence` 中每项在磁盘上存在、`test -s` 为真，且 body 记录了每项的来源（消费方哪个接入任务的哪次运行），不是本库自己写的计划或转述（机械：循环 `test -s` 全通过并逐项比对 body 记录）。该运行证据只能由消费方产生（待外部）
- [ ] AC-005 判据在本库根目录实跑 exit 0，stdout 为 `consumer ok: task=<taskId> status=done evidence=<n>`，且 `<taskId>` 与指针文件一致（机械：执行 `goals/AC-005-*.md` 的 `criterion` 命令并捕获退出码与 stdout）。
- [ ] 若执行时消费方接入任务不存在或 status≠done：任务以 `needs-human` 收尾，body 逐项写出缺失项与对端原文引用，且未勾选上面三条落地项、未写入指向未 done/不相关任务的指针（机械：`grep -m1 '^status:' tasks/gap-consumer-adjudication-pointer.md` 得 needs-human，且缺失项文字出现在 body）。

## DoD

- [ ] 真实落地：`evidence/consumer/consumer-integration.json` 随本任务提交进主检出，AC-005 判据实跑 exit 0 并打印 `consumer ok: task=<对端 task id> status=done evidence=<n>`；不是「文件写了就算」——判据必须真的读到对端 store 里那份 done 的接入任务。
- [ ] 对端隔离：`git -C /data/home/yale/work/claudecodeui status --porcelain` 中不出现被引用的接入任务文件，证明本库只读取、未代替对端登记或改写裁定。
- [ ] 证据可溯源：body 对每条 `evidence` 写明其生产任务与运行时间来源，读的人能据此回到消费方记录复核，而不是只看到本库的断言。
- [ ] 外部未就绪分支同样落地：任务终态为 `status: needs-human`，body 列明缺失的对外事项与原文依据，且未勾选任何落地项、未宣称 GOAL-003 或 AC-005 已达成。

## Touches

- evidence/consumer/consumer-integration.json
- tasks/gap-consumer-adjudication-pointer.md
