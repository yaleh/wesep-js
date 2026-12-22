---
id: gap-demo-web-boundary
title: 本地 Web demo 边界独立验收：仅 loopback、超限 413 INPUT_TOO_LONG、错误不伪装成功、无 auth/profile
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-demo-web-node
goal_ac: AC-010
---
## Proposal

AC-010（GOAL-005）要求 demo 的边界与范围本身可复核：`evidence/demo/web-run.json` 记录 `boundHost=127.0.0.1`、`oversizeStatus=413` 且 code 为 `INPUT_TOO_LONG`、错误分支 `status>=400` 且 code 非空、`tempFilesLeft=[]`、`authRequired=false`/`profileStored=false`（出处 `docs/PLAN.md` §11 与 §5.1：本机单用户、不存用户数据、不提供 auth/profile；上传上限取 metadata `maxInputSeconds`）。2026-12-22 驱动实跑该判据为 exit 1（`CAUSE=demo-evidence-unreadable — evidence/demo/web-run.json 不可读或不是合法 JSON`）；立案时仓库无 `demo/`、无 `evidence/demo/`，且任务 store 里没有任何 todo/ready/needs-human 任务以顶层 `goal_ac: AC-010` 承载它——这是本任务补的结构性空白。

<!-- dedup-ref -->
重复与粒度核查（2026-12-22 实测 `task-granularity-advice.js`）：`wesep-demo-web-node`（ready，goal_ac: AC-009）声明了同名的 `demo/web/server.mjs` 与 `evidence/demo/web-run.json`，那是实现 e2e 正向路径（上传两段音频得到可播放 WAV）的交付物；AC-010 是另一个独立验收面——边界与范围臂，且这些读数不能只由实现方自报。粒度决定：**separate** —— 独立验收（驱动要独立复核 AC-010 的边界读数），对端已 ready 即将派发，合并会改写其已排期任务体。

本任务的实现范围（单叶，可独立验收）：

- `tools/evidence/run-demo-web-boundary.mjs`（新）：独立探针。用 `mkdtemp` 构造临时 fixture 模型包与确定性 stub runtime（边界臂与权重数值无关，不下载模型、不联网），复用 `demo/web/server.mjs` 导出的 `startServer` 起一个真实 `http.Server` 监听 `127.0.0.1:0`，读回 `server.address()`；然后发真实 HTTP 请求逐一取读数：`GET /api/info` 200；超过 `maxInputSeconds` 的 mixture → 413 + JSON `code=INPUT_TOO_LONG`；缺字段/空 reference/非 WAV 字节 → `status>=400` + 非空 code + 响应不是 `audio/wav`、不含 WAV 字节（不伪装成功）；`/api/auth`、`/api/profile`、`/api/login`、`/api/session` → 404，且所有响应无 `Set-Cookie`；关停后检查服务临时目录得到 `tempFilesLeft`，并在 `HOME` 指向的 fresh 临时目录上断言 `profileStored=false`。结果以 merge 方式写进 `evidence/demo/web-run.json`：只写边界字段（`boundHost`/`oversizeStatus`/`oversizeCode`/`errorCase`/`tempFilesLeft`/`authRequired`/`profileStored` 与 `boundaryRun` 元数据），保留文件里已有的 `status`/`contentType`/`outputFrames`/`modelSha256` 等正向读数，不覆盖对端证据。任一臂失败即非零退出，不写"通过"。
- `test/demo-web-boundary.test.ts`（新）：把上述臂做成 `npm test` 可跑的断言（同一 `startServer` 缝、同一组请求）；另加两条自检——(a) out 指向空的临时文件（无任何旧内容）时探针仍产出全部边界字段，证明读数不靠旧 JSON 凑数；(b) merge 保留已有键（预置 `status`/`contentType` 后跑重建函数，断言二者仍在）。非 loopback 地址若本机不存在，记录 `nonLoopback=absent`，以 `server.address().address === "127.0.0.1"` 为主判据，不把"无法测"当"已通过"。
- `demo/web/server.mjs`（修改，最小）：复用 `wesep-demo-web-node` 的测试注入缝；若它没有可复用的 `startServer({ modelDir, runtime, host, port, tempRoot })` 导出或临时目录读数，只补这一个缝，并让 CLI 主路径继续走同一实现，默认行为与已有参数不变。

非目标：不重写页面/UI、不改 `src/` 的推理与错误分类、不要求真实模型权重、不做任何鉴权或用户系统（本任务正是要证明它没有）。不修改 `tools/evidence/run-demo-web.mjs`（对端的正向证据脚本）。

## AC

- [x] `npm test -- --test-name-pattern 'demo-boundary'` 退出 0（HTTP 级边界测试：真实 `http.Server` 绑 `127.0.0.1:0` + fixture 模型包 + stub runtime；断言 413/`INPUT_TOO_LONG`、错误分支 `status>=400` 且 code 非空且响应非 `audio/wav`、`tempFilesLeft=[]`、`/api/auth|/api/profile|/api/login|/api/session` 均 404 且无 `Set-Cookie`，并覆盖 merge 保留键与"无旧文件也能产出边界字段"两条自检）。
- [x] `node tools/evidence/run-demo-web-boundary.mjs --out evidence/demo/web-run.json` 退出 0，且 stdout 打印一行含实际 `boundHost=`、`oversize=`、`errorCase=`、`tempFilesLeft=`、`serverPid=` 的摘要（读数来自本次真实请求，不是读旧 JSON）。
- [x] GOAL-005 AC-010 判据逐字原样退出 0：`node -e 'const fs=require("node:fs");const rd=p=>{try{return JSON.parse(fs.readFileSync(p,"utf8"))}catch(e){throw new Error("CAUSE=demo-evidence-unreadable — "+p+" 不可读或非法 JSON: "+e.message)}};const e=rd("evidence/demo/web-run.json");if(e.boundHost!=="127.0.0.1")throw new Error("CAUSE=demo-not-loopback — boundHost="+e.boundHost);if(e.oversizeStatus!==413)throw new Error("CAUSE=demo-oversize-status — 超限应 413，实际 "+e.oversizeStatus);if(e.oversizeCode!=="INPUT_TOO_LONG"&&e.oversizeCode!=="InputTooLongError")throw new Error("CAUSE=demo-oversize-code — code="+e.oversizeCode);const c=e.errorCase;if(!c||!(c.status>=400)||!c.code)throw new Error("CAUSE=demo-error-case-missing — 错误案例未记录 status/code");if(!Array.isArray(e.tempFilesLeft)||e.tempFilesLeft.length!==0)throw new Error("CAUSE=demo-temp-left — 临时文件未清理: "+JSON.stringify(e.tempFilesLeft));if(e.authRequired!==false||e.profileStored!==false)throw new Error("CAUSE=demo-scope-violation — demo 声明了 auth/profile");console.log("demo boundaries ok: loopback=127.0.0.1 oversize="+e.oversizeStatus+"/"+e.oversizeCode)'`（stdout 以 `demo boundaries ok:` 开头）。
- [x] `npx tsc --noEmit` 退出 0。
- [x] `git ls-files --error-unmatch test/demo-web-boundary.test.ts tools/evidence/run-demo-web-boundary.mjs evidence/demo/web-run.json demo/web/server.mjs` 退出 0（产物已提交，fresh worktree 可复跑）。

## DoD

- [x] 任务分支 worktree 中真实执行 `npm test -- --test-name-pattern 'demo-boundary'` 与 `npx tsc --noEmit`，贴出 pass/fail 计数与 exit 0；不以 `task check` 或计划声明代替。
- [x] `evidence/demo/web-run.json` 由探针对着一个真实运行的服务进程生成（stdout 有 `serverPid` 与实际端口），不是手写或贴旧值；同一命令连续跑两次，边界字段读数一致。
- [x] 仓库根目录复跑 AC-010 判据退出 0，stdout 为 `demo boundaries ok: loopback=127.0.0.1 oversize=413/INPUT_TOO_LONG`。
- [x] 独立性可复核：探针是独立脚本与独立服务进程，不 import、不读取对端 `tools/evidence/run-demo-web.mjs` 的输出；out 指向空的临时文件时仍产出全部边界字段（测试里的自检即证据）。
- [x] 无外部资源与副作用：不下载模型、不联网、不读真实权重；`HOME` 指向的临时目录在全程结束后为空，`tempFilesLeft=[]`，`/api/*` 无任何 auth/profile 端点。
- [x] 若某个臂真实失败（例如服务监听 `0.0.0.0`、临时文件残留、错误请求返回 200），把失败读数写进任务记录并保持任务未完成；不删减断言、不改判据、不手改证据换成通过。（本次所有臂均通过，无失败读数）

## Touches

- `test/demo-web-boundary.test.ts` (new)
- `tools/evidence/run-demo-web-boundary.mjs` (new)
- `evidence/demo/web-run.json` (new; 若对端已生成则 merge，不删除其正向字段)
- `demo/web/server.mjs` (modify: 最小导出缝/临时目录读数，默认行为不变)
- `tasks/gap-demo-web-boundary.md`

## Evidence

- `npm test -- --test-name-pattern 'demo-boundary'` → `tests 68 / pass 68 / fail 0`，exit 0；其中 `demo-boundary:` 用例 3 条全部 pass（real HTTP arms、empty out file、merge preserve）。
- `npx tsc --noEmit` → exit 0（无输出）。
- `node tools/evidence/run-demo-web-boundary.mjs --out evidence/demo/web-run.json` → exit 0；stdout：`run-demo-web-boundary: ok boundHost=127.0.0.1 oversize=413/INPUT_TOO_LONG errorCase=400/INVALID_AUDIO tempFilesLeft=0 serverPid=527512 port=9761 nonLoopback=refused authRequired=false profileStored=false`。
- AC-010 判据（worktree 仓库根）→ exit 0；stdout：`demo boundaries ok: loopback=127.0.0.1 oversize=413/INPUT_TOO_LONG`。
- 同一命令连续两次：`consistent=true`；两次 serverPid/port 不同（543887/22613、544496/20567），边界字段（boundHost/oversize/errorCase/tempFilesLeft/authRequired/profileStored/authProbe/nonLoopback）读数完全一致。
- 探针独立性：不 import、不读取 `tools/evidence/run-demo-web.mjs`；用 `mkdtemp` 复制 `test/fixtures/model-pkg` + 进程内确定性 stub runtime（`mixture*0.5`），不加载 onnxruntime、不联网。
- 合并保留：`evidence/demo/web-run.json` 中 `status=200`、`contentType=audio/wav`、`outputFrames=16000`、`modelSha256=257d6c0c…` 与对端 `command`/`howToReproduce` 均保留，只新增边界字段与 `boundaryRun`。
- `git ls-files --error-unmatch test/demo-web-boundary.test.ts tools/evidence/run-demo-web-boundary.mjs evidence/demo/web-run.json demo/web/server.mjs` → exit 0。
- `demo/web/server.mjs` 未改动：现有 `startServer({ modelDir, runtime, host, port, tempRoot })`、`tempFiles()`、`server.address()` 已满足本任务全部缝需求，故无需最小补丁。

## ADR-007 暗轴

该轴仍暗,理由:本任务是 HTTP 边界证据面，未触及训练/评估轴，无可测的 L_D/L_G 数值读数。