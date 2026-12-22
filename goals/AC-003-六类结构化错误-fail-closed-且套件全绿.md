---
id: AC-003
title: 六类结构化错误 fail-closed 且套件全绿
status: achieved
kind: criterion
goal: GOAL-002
criterion: "node -e 'const
  cp=require(\"node:child_process\"),fs=require(\"node:fs\"),path=require(\"nod\
  e:path\");const
  r=cp.spawnSync(\"npm\",[\"test\"],{encoding:\"utf8\",timeout:900000});if(r.er\
  ror)throw new Error(\"CAUSE=suite-not-runnable — npm test 无法执行:
  \"+r.error.message);if(r.status!==0)throw new Error(\"CAUSE=suite-red — npm
  test 未通过(status=\"+r.status+\")，运行时可用性不可判定\");const
  codes=[\"ModelIntegrityError\",\"UnsupportedModelError\",\"InvalidAudioError\
  \",\"ReferenceLengthError\",\"InputTooLongError\",\"InferenceError\"];const
  chunks=[];for(const d of [\"src\",\"test\"]){if(!fs.existsSync(d))throw new
  Error(\"CAUSE=source-dir-missing — 找不到 \"+d+\"/\");for(const f of
  fs.readdirSync(d,{recursive:true})){const
  p=path.join(d,String(f));if(/\\.(ts|tsx|mjs|cjs|js)$/.test(p))chunks.push(fs.\
  readFileSync(p,\"utf8\"))}}const all=chunks.join(\"\\n\");for(const c of
  codes){if(!all.includes(c))throw new Error(\"CAUSE=error-class-uncovered —
  代码/测试里找不到 \"+c)}console.log(\"runtime suite green; 6 error classes
  present\")'"
expect: npm test 全绿且六类错误均有覆盖：任何非法输入/模型/推理失败都结构化抛出，不静默截断、不回退原音频。
origin: docs/PLAN.md §5 错误分类（ea5e477 扩充为
  ModelIntegrity/UnsupportedModel/InvalidAudio/ReferenceLength/InputTooLong/Inference）与
  §5.1.6 消费方 fail-closed。
activatedAt: 2026-12-22T02:02:45.749Z
statusLog:
  - at: 2026-12-22T02:02:45.749Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-22T03:36:04.019Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-22T02:02:45.749Z
---
