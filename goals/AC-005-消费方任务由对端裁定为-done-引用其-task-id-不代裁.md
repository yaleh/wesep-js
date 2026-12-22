---
id: AC-005
title: 消费方任务由对端裁定为 done（引用其 task id，不代裁）
status: active
kind: criterion
goal: GOAL-003
criterion: "node -e 'const
  fs=require(\"node:fs\"),path=require(\"node:path\");const rd=p=>{try{return
  JSON.parse(fs.readFileSync(p,\"utf8\"))}catch(e){throw new
  Error(\"CAUSE=consumer-pointer-unreadable — \"+p+\" 不可读或不是合法 JSON:
  \"+e.message)}};const
  ptr=rd(\"evidence/consumer/consumer-integration.json\");if(!/^[A-Za-z0-9][A-Z\
  a-z0-9._-]*$/.test(String(ptr.taskId||\"\")))throw new
  Error(\"CAUSE=consumer-task-id-missing —
  evidence/consumer/consumer-integration.json 必须引用对端真实 task id\");if(typeof
  ptr.consumerRoot!==\"string\"||!ptr.consumerRoot)throw new
  Error(\"CAUSE=consumer-root-missing — 未记录消费方仓库路径\");const tasksDir=typeof
  ptr.tasksDir===\"string\"&&ptr.tasksDir?ptr.tasksDir:\"tasks\";const
  f=path.join(ptr.consumerRoot,tasksDir,String(ptr.taskId)+\".md\");let
  raw;try{raw=fs.readFileSync(f,\"utf8\")}catch(e){throw new
  Error(\"CAUSE=consumer-task-unreadable — 对端任务文件 \"+f+\" 读不到:
  \"+e.message)}const m=/^status:[ \\t]*([^\\s]+)[
  \\t]*$/m.exec(raw);if(!m)throw new
  Error(\"CAUSE=consumer-task-status-unreadable — 对端任务缺 status
  前字段\");if(m[1]!==\"done\")throw new Error(\"CAUSE=consumer-task-not-done —
  对端任务 \"+ptr.taskId+\" 当前
  status=\"+m[1]+\"，落地未完成\");if(!Array.isArray(ptr.evidence)||ptr.evidence.leng\
  th===0)throw new Error(\"CAUSE=consumer-evidence-missing —
  未记录消费方接入证据文件\");for(const e of ptr.evidence){const p=path.resolve(e);let
  st;try{st=fs.statSync(p)}catch(err){throw new
  Error(\"CAUSE=consumer-evidence-unreadable — 证据文件 \"+e+\"
  不存在\")}if(st.size===0)throw new Error(\"CAUSE=consumer-evidence-empty — 证据文件
  \"+e+\" 是空文件\")}console.log(\"consumer ok: task=\"+ptr.taskId+\" status=done
  evidence=\"+ptr.evidence.length)'"
expect: 对端登记并裁定的接入任务 status=done，且接入证据文件存在 ⇒ 消费方落地完成；本库只读取该裁定，不代替它。
origin: CLAUDE.md：goal achieved 独立裁定；消费方 2026-12-22
  说明接入任务由其登记（待其用户确认）。docs/PLAN.md §10 声明 claudecodeui 是第一个消费方。
activatedAt: 2026-12-22T02:02:46.378Z
statusLog:
  - at: 2026-12-22T02:02:46.378Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-22T02:02:46.378Z
---
