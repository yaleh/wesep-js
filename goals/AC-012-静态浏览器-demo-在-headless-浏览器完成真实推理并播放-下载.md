---
id: AC-012
title: 静态浏览器 demo 在 headless 浏览器完成真实推理并播放/下载
status: achieved
kind: criterion
goal: GOAL-006
criterion: "node -e 'const
  fs=require(\"node:fs\"),path=require(\"node:path\");const rd=p=>{try{return
  JSON.parse(fs.readFileSync(p,\"utf8\"))}catch(e){throw new
  Error(\"CAUSE=browser-demo-unreadable — \"+p+\" 不可读或非法 JSON:
  \"+e.message)}};const
  e=rd(\"evidence/demo/browser-run.json\");if(e.pageLoaded!==true)throw new
  Error(\"CAUSE=browser-demo-not-loaded —
  pageLoaded!=true\");if(e.modelSource!==\"user-file\")throw new
  Error(\"CAUSE=browser-demo-model-source — 必须由用户本地选择模型，实际
  \"+e.modelSource);if(!(Number.isInteger(e.outputFrames)&&e.outputFrames>0))th\
  row new Error(\"CAUSE=browser-demo-output-empty —
  outputFrames=\"+e.outputFrames);if(!Array.isArray(e.requests)||e.requests.len\
  gth===0)throw new Error(\"CAUSE=browser-demo-requests-missing —
  未记录网络请求\");for(const u of
  e.requests){if(/^https?:\\/\\//i.test(String(u)))throw new
  Error(\"CAUSE=browser-demo-network — 出现外部请求:
  \"+u)}if(!e.screenshot||!fs.existsSync(path.resolve(String(e.screenshot)))||f\
  s.statSync(path.resolve(String(e.screenshot))).size===0)throw new
  Error(\"CAUSE=browser-demo-screenshot — screenshot 不存在或为空:
  \"+e.screenshot);if(!e.browserName||!e.playwrightVersion)throw new
  Error(\"CAUSE=browser-demo-browser-meta — 缺
  browserName/playwrightVersion\");console.log(\"browser demo ok:
  frames=\"+e.outputFrames+\" browser=\"+e.browserName)'"
expect: evidence/demo/browser-run.json 记录
  pageLoaded=true、modelSource=user-file、outputFrames>0、无外部网络请求、截图存在非空、browserName/playwrightVersion
  可读。
origin: 2026-12-22 人裁定：浏览器 demo 需真实可运行（本地选模型，不下载），并有可复跑证据；docs/PLAN.md §11。
activatedAt: 2026-12-22T03:36:33.577Z
statusLog:
  - at: 2026-12-22T03:36:33.577Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-22T04:54:32.720Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: not-evaluated
  reason: no judge configured
  at: 2026-12-22T03:36:33.577Z
---
