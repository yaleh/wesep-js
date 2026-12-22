---
id: AC-010
title: Web demo 边界：仅 loopback、超限 413 InputTooLong、错误不伪装成功、无 auth/profile
status: achieved
kind: criterion
goal: GOAL-005
criterion: "node -e 'const fs=require(\"node:fs\");const rd=p=>{try{return
  JSON.parse(fs.readFileSync(p,\"utf8\"))}catch(e){throw new
  Error(\"CAUSE=demo-evidence-unreadable — \"+p+\" 不可读或非法 JSON:
  \"+e.message)}};const
  e=rd(\"evidence/demo/web-run.json\");if(e.boundHost!==\"127.0.0.1\")throw new
  Error(\"CAUSE=demo-not-loopback —
  boundHost=\"+e.boundHost);if(e.oversizeStatus!==413)throw new
  Error(\"CAUSE=demo-oversize-status — 超限应 413，实际
  \"+e.oversizeStatus);if(e.oversizeCode!==\"INPUT_TOO_LONG\"&&e.oversizeCode!==\
  \"InputTooLongError\")throw new Error(\"CAUSE=demo-oversize-code —
  code=\"+e.oversizeCode);const
  c=e.errorCase;if(!c||!(c.status>=400)||!c.code)throw new
  Error(\"CAUSE=demo-error-case-missing — 错误案例未记录
  status/code\");if(!Array.isArray(e.tempFilesLeft)||e.tempFilesLeft.length!==0\
  )throw new Error(\"CAUSE=demo-temp-left — 临时文件未清理:
  \"+JSON.stringify(e.tempFilesLeft));if(e.authRequired!==false||e.profileStore\
  d!==false)throw new Error(\"CAUSE=demo-scope-violation — demo 声明了
  auth/profile\");console.log(\"demo boundaries ok: loopback=127.0.0.1
  oversize=\"+e.oversizeStatus+\"/\"+e.oversizeCode)'"
expect: evidence/demo/web-run.json 记录 boundHost=127.0.0.1、oversizeStatus=413 且
  code=INPUT_TOO_LONG、错误分支 status>=400 且 code
  非空、tempFilesLeft=[]、authRequired=false/profileStored=false。
origin: docs/PLAN.md §11 与 §5.1：demo 仅本机单用户，不存用户数据、不提供 auth/profile；上传上限取
  metadata maxInputSeconds。
activatedAt: 2026-12-22T03:36:32.919Z
statusLog:
  - at: 2026-12-22T03:36:32.919Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-22T04:10:14.865Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-22T03:36:32.919Z
---
