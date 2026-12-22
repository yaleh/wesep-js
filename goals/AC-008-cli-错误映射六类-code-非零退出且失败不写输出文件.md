---
id: AC-008
title: CLI 错误映射六类 code、非零退出且失败不写输出文件
status: achieved
kind: criterion
goal: GOAL-004
criterion: "node -e 'const
  fs=require(\"node:fs\"),cp=require(\"node:child_process\");const
  out=\"/tmp/wesep-cli-fail-check.wav\";try{fs.unlinkSync(out)}catch(e){}const
  r=cp.spawnSync(\"node\",[\"--import\",\"tsx\",\"src/cli.ts\",\"extract\",\"--\
  model\",\"/nonexistent-wesep-model\",\"--mixture\",\"test/fixtures/audio/mixt\
  ure-1s.wav\",\"--reference\",\"test/fixtures/audio/reference-3s.wav\",\"--out\
  \",out],{encoding:\"utf8\",timeout:120000});if(r.status===0)throw new
  Error(\"CAUSE=cli-failure-exit-zero — 缺失模型时 CLI 仍 exit 0\");const
  text=String(r.stdout||\"\")+String(r.stderr||\"\");if(!text.includes(\"MODEL_\
  INTEGRITY\"))throw new Error(\"CAUSE=cli-error-code-missing — stderr/JSON 未见
  MODEL_INTEGRITY\");if(fs.existsSync(out))throw new
  Error(\"CAUSE=cli-wrote-output-on-failure — 失败路径写了输出文件\");const
  t=fs.readFileSync(\"test/cli.test.ts\",\"utf8\");for(const c of
  [\"MODEL_INTEGRITY\",\"UNSUPPORTED_MODEL\",\"INVALID_AUDIO\",\"REFERENCE_LENG\
  TH\",\"INPUT_TOO_LONG\",\"INFERENCE\"]){if(!t.includes(c))throw new
  Error(\"CAUSE=cli-error-class-uncovered — test/cli.test.ts 缺
  \"+c)}console.log(\"cli fail-closed ok: exit=\"+r.status+\"
  code=MODEL_INTEGRITY\")'"
expect: 缺失模型时 CLI 非零退出、报告 MODEL_INTEGRITY，且不创建 --out 文件；test/cli.test.ts 覆盖六类 code。
origin: docs/PLAN.md §5 错误分类与 §11 自带接口约定；2026-12-22 人裁定 CLI 需可脚本化且 fail-closed。
activatedAt: 2026-12-22T03:36:31.960Z
statusLog:
  - at: 2026-12-22T03:36:31.960Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-22T04:06:12.671Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-22T03:36:31.959Z
---
