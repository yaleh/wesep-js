---
id: AC-007
title: CLI info/extract 可运行并产出可播放 WAV（证据可复跑）
status: achieved
kind: criterion
goal: GOAL-004
criterion: "node -e 'const
  fs=require(\"node:fs\"),cp=require(\"node:child_process\");const
  r=cp.spawnSync(\"npm\",[\"test\",\"--\",\"--test-name-pattern\",\"cli\"],{enc\
  oding:\"utf8\",timeout:600000});if(r.error)throw new
  Error(\"CAUSE=cli-suite-not-runnable —
  \"+r.error.message);if(r.status!==0)throw new Error(\"CAUSE=cli-suite-red —
  npm test --test-name-pattern cli status=\"+r.status);const
  h=cp.spawnSync(\"node\",[\"--import\",\"tsx\",\"src/cli.ts\",\"--help\"],{enc\
  oding:\"utf8\",timeout:120000});if(h.status!==0)throw new
  Error(\"CAUSE=cli-help-failed — src/cli.ts --help status=\"+h.status);const
  out=String(h.stdout||\"\")+String(h.stderr||\"\");if(!out.includes(\"extract\
  \")||!out.includes(\"info\"))throw new Error(\"CAUSE=cli-help-incomplete —
  help 未列出 extract/info\");const rd=p=>{try{return
  JSON.parse(fs.readFileSync(p,\"utf8\"))}catch(e){throw new
  Error(\"CAUSE=cli-evidence-unreadable — \"+p+\" 不可读或非法 JSON:
  \"+e.message)}};const
  e=rd(\"evidence/cli/extract-run.json\"),m=rd(\"evidence/model/metadata.json\"\
  );if(e.exitCode!==0)throw new Error(\"CAUSE=cli-run-failed —
  exitCode=\"+e.exitCode);if(e.modelSha256!==m.onnxSha256)throw new
  Error(\"CAUSE=cli-model-mismatch — 运行模型哈希与 metadata.onnxSha256
  不同\");if(!/^[0-9a-f]{64}$/.test(String(e.outputSha256||\"\")))throw new
  Error(\"CAUSE=cli-output-sha-missing — outputSha256 缺失或非 64 位
  hex\");if(e.sampleRate!==16000)throw new Error(\"CAUSE=cli-sample-rate —
  sampleRate=\"+e.sampleRate);if(e.channels!==1)throw new
  Error(\"CAUSE=cli-channels —
  channels=\"+e.channels);if(!(Number.isInteger(e.outputFrames)&&e.outputFrames\
  >0))throw new Error(\"CAUSE=cli-output-empty —
  outputFrames=\"+e.outputFrames);console.log(\"cli ok:
  frames=\"+e.outputFrames+\" sha=\"+e.modelSha256.slice(0,12))'"
expect: npm run cli/--help 正常；info 输出模型身份；extract 对真实模型与两段 WAV 产出 16 kHz mono 目标
  WAV，evidence/cli/extract-run.json 记录模型/输出哈希、帧数与 exitCode=0。
origin: 2026-12-22 人裁定：项目自带 Node.js TSE CLI；docs/PLAN.md §3 目标 6、§8 Phase D、§11。
activatedAt: 2026-12-22T03:36:31.551Z
statusLog:
  - at: 2026-12-22T03:36:31.551Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-22T03:54:38.426Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-22T03:36:31.551Z
---
