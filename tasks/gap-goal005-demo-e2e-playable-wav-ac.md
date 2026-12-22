---
id: gap-goal005-demo-e2e-playable-wav-ac
title: GOAL-005 充分性 insufficient：提案新增 AC-013 见证 demo 响应 WAV 可解码回放与同一进程身份（不应用）
status: done
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

GOAL-005 充分性 insufficient：退出条件「e2e 证据显示上传两段音频得到可播放 WAV 且模型身份与 metadata 一致」未被 AC-009/AC-010 覆盖

### 1. 当前未被覆盖的部分（逐字引用）

GOAL-005 标题逐字为：

> wesep-js 自带本地 Node Web demo：上传 mixture+reference，浏览器播放目标音频

GOAL-005 退出条件逐字为：

> AC-009 与 AC-010 通过——e2e 证据显示上传两段音频得到可播放 WAV 且模型身份与 metadata 一致；服务默认仅 127.0.0.1，超限返回 InputTooLong，错误不伪装成功。

本提案点名其中未被任何在域 AC 断言的部分，逐字为：

> e2e 证据显示上传两段音频得到可播放 WAV 且模型身份与 metadata 一致

把它拆成三条腿：

1. **「上传两段音频」**：请求确实同时携带 mixture 与 reference，且响应与这两段输入绑定；
2. **「可播放 WAV」**：响应体本身是可被解码回放的 16 kHz mono WAV（非静音），而不只是一个自报的帧数；
3. **「模型身份与 metadata 一致」**：身份来自本次运行的服务进程（范围节写明 `GET /api/info` 返回模型身份），并与 `evidence/model/metadata.json` 一致。

### 2. 为什么现有 AC 集覆盖不了

AC-009 的 expect 逐字为：

> demo-web 测试通过；evidence/demo/web-run.json 记录 HTTP 200、audio/wav、outputFrames>0、boundHost=127.0.0.1、modelSha256 与 metadata 一致、exitCode=0。

AC-010 的 expect 逐字为：

> evidence/demo/web-run.json 记录 boundHost=127.0.0.1、oversizeStatus=413 且 code=INPUT_TOO_LONG、错误分支 status>=400 且 code 非空、tempFilesLeft=[]、authRequired=false/profileStored=false。

对照三条腿：

- 对「可播放」：AC-009 只读 JSON 字段 `status`/`contentType`/`outputFrames`，**从不读取 HTTP 响应体**；`outputFrames>0` 是 runner 自报的数，`contentType` 是响应头字符串。一个 header 正确、body 为空/截断/全零的响应仍会通过 AC-009。AC-010 只判边界读数，同样不读响应体。
- 对「两段音频」：AC-009/AC-010 都没断言请求含 mixture 与 reference 两个 part，也没记录两段输入的哈希；一条只上传一路输入（或 reference 缺失）的请求可以产出同样的 JSON 字段。
- 对「模型身份」：AC-009 只比较 `evidence/demo/web-run.json` 里的 `modelSha256` 字段与 metadata；没有任何在域 AC 调用范围节写明的 `GET /api/info`，也没有要求该身份来自产生响应的同一服务进程。写 JSON 的人可以从 metadata 抄哈希而不让被服务进程报告它。

因此即使 AC-009/AC-010 全绿，demo 仍可能返回不可播放的字节、只吃了一路输入、或报告一个从未由运行进程返回的身份，而目标仍被判通过。

### 3. 为什么新增 AC-013 覆盖得住（提案，不应用）

拟新增的 AC-013 把上述三条腿变成一个同次运行的字节级判据：

- **可播放**：要求保存真实 `POST /api/extract` 的响应原始字节（`evidence/demo/web-target.wav`），判据用仓库自己的 `decodeWav` 解码；`decodeWav` 会拒绝非 RIFF/WAVE、无 fmt/data、非 16 kHz、非 mono、空 data、非整帧的字节。再断言解码帧数 > 0、样本非全零（非静音），并按 metadata 的 `outputLengthRule=target length equals mixture length` 断言 target 帧数等于上传 mixture 的帧数。
- **两段音频**：`evidence/demo/web-run.json` 记录 `requestParts` 含 `mixture` 与 `reference`，且 `inputSha256.mixture`/`inputSha256.reference` 分别等于两段 fixture 文件的 SHA-256；响应体另有 `responseSha256` 与保存的字节一致。
- **同一进程身份**：`evidence/demo/web-info.json` 记录同一 `serverPid` 的 `GET /api/info` 响应；判据要求它 HTTP 200，且 `modelSha256`/`sourceRevision`/`opset` 与 `evidence/model/metadata.json` 一致，`web-run.json` 与 `web-info.json` 的 `serverPid` 相同。

这不是把「实现已存在」当证据：AC-013 现在会因证据缺失而红（见 §4 红态说明），由执行载体产出证据后才转绿。

### 4. 拟新增 AC-013（提案，不写）

- id: `AC-013`
- kind: `criterion`
- goal: `GOAL-005`
- status: `active`（接受后由人建立；本任务不写）
- title: `demo e2e：两段上传的响应体可解码回放，且同一进程 /api/info 身份与 metadata 一致`
- expect: `同一次真实服务运行（记录 serverPid）：multipart 上传 test/fixtures/audio/mixture-1s.wav 与 test/fixtures/audio/reference-3s.wav 得到 HTTP 200、content-type audio/wav；evidence/demo/web-target.wav 为该次响应原始字节，用仓库 decodeWav 解码成功（16 kHz mono、非空、非静音），且按 metadata.outputLengthRule=target length equals mixture length 解码帧数等于上传 mixture 的帧数；evidence/demo/web-run.json 记录 requestParts 含 mixture+reference、两段输入 sha256 与 fixture 文件一致、responseSha256 与响应体一致、exitCode=0；同一 serverPid 的 GET /api/info 返回 200，其 modelSha256/sourceRevision/opset 与 evidence/model/metadata.json 一致。`
- criterion（可跑；证据由执行载体产出后转绿）:

```bash
node --import tsx -e 'const fs=require("node:fs"),crypto=require("node:crypto");const {decodeWav}=require("./src/audio.ts");const rd=(p)=>{try{return JSON.parse(fs.readFileSync(p,"utf8"))}catch(e){throw new Error("CAUSE=demo-playback-evidence-unreadable — "+p+" 不可读或非法 JSON: "+e.message)}};const sha=(p)=>crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");const dec=(p,l)=>{try{return decodeWav(fs.readFileSync(p),{label:l})}catch(e){throw new Error("CAUSE=demo-playback-decode — "+p+" 不是可解码的 16 kHz mono WAV: "+e.message)}};const e=rd("evidence/demo/web-run.json"),m=rd("evidence/model/metadata.json"),info=rd("evidence/demo/web-info.json");if(e.exitCode!==0)throw new Error("CAUSE=demo-playback-run-failed — exitCode="+e.exitCode);if(e.status!==200)throw new Error("CAUSE=demo-playback-status — HTTP status="+e.status);if(!String(e.contentType||"").includes("audio/wav"))throw new Error("CAUSE=demo-playback-content-type — contentType="+e.contentType);const parts=Array.isArray(e.requestParts)?e.requestParts:[];if(!parts.includes("mixture")||!parts.includes("reference"))throw new Error("CAUSE=demo-playback-parts — 请求未同时上传 mixture+reference: "+JSON.stringify(parts));if(!e.inputSha256||e.inputSha256.mixture!==sha("test/fixtures/audio/mixture-1s.wav")||e.inputSha256.reference!==sha("test/fixtures/audio/reference-3s.wav"))throw new Error("CAUSE=demo-playback-input-mismatch — 证据未绑定本次上传的两段 fixture");const responsePath=e.responsePath||"evidence/demo/web-target.wav";if(!fs.existsSync(responsePath))throw new Error("CAUSE=demo-playback-body-missing — 未保存响应体: "+responsePath);if(sha(responsePath)!==e.responseSha256)throw new Error("CAUSE=demo-playback-body-mismatch — responseSha256 与响应体不同");const wav=dec(responsePath,"demo-target"),mix=dec("test/fixtures/audio/mixture-1s.wav","mixture");if(wav.sampleRate!==16000||wav.channels!==1)throw new Error("CAUSE=demo-playback-format — sampleRate="+wav.sampleRate+" channels="+wav.channels);if(!(wav.samples.length>0))throw new Error("CAUSE=demo-playback-empty — 解码样本为空");if(m.outputLengthRule==="target length equals mixture length"&&wav.samples.length!==mix.samples.length)throw new Error("CAUSE=demo-playback-length — target 帧="+wav.samples.length+" 与 mixture 帧="+mix.samples.length+" 不同");let sum=0;for(let i=0;i<wav.samples.length;i+=1){const v=wav.samples[i];if(!Number.isFinite(v))throw new Error("CAUSE=demo-playback-nonfinite — 样本 "+i+" 非有限");sum+=v*v}if(!(sum>0))throw new Error("CAUSE=demo-playback-silent — 解码后样本全零，无法作为目标音频回放");if(info.status!==200)throw new Error("CAUSE=demo-info-status — GET /api/info status="+info.status);if(info.modelSha256!==m.onnxSha256)throw new Error("CAUSE=demo-info-model-mismatch — info.modelSha256="+info.modelSha256+" metadata.onnxSha256="+m.onnxSha256);if(info.sourceRevision!==m.sourceRevision||info.opset!==m.opset)throw new Error("CAUSE=demo-info-identity-mismatch — revision/opset 与 metadata 不同");if(e.serverPid!==info.serverPid)throw new Error("CAUSE=demo-info-different-process — info 与 extract 不是同一服务进程");console.log("demo playback ok: frames="+wav.samples.length+" bytes="+fs.statSync(responsePath).size+" model="+info.modelSha256.slice(0,12))'
```

红态说明：`evidence/demo/web-target.wav` 与 `evidence/demo/web-info.json` 现在都不存在，`evidence/demo/web-run.json` 也不存在，判据会以 `CAUSE=demo-playback-evidence-unreadable` 或 `CAUSE=demo-playback-body-missing` 非零退出——这是正确的红，不是本提案的失败。证据由执行载体产出后转绿。

执行载体（人裁定，二选一）：扩现有 `wesep-demo-web-node`（`goal_ac: AC-009`）的 `tools/evidence/run-demo-web.mjs` 与 `test/demo-web.test.ts`，让它保存响应体、两段输入哈希、`requestParts` 与同一进程 `/api/info`；或另立一条执行任务承载 AC-013。本提案不指定实现细节，也不声称已实现。

`evidence/demo/web-target.wav` 是本次推理生成的目标输出（1 s ≈ 32 KB），不是用户原始音频；判据把它当响应字节证据读取。

### 5. 边界与不做什么

- 不改 AC-009 / AC-010 的 title/expect/criterion；不把新判据塞进它们，也不放松它们的现有读数。
- 不写 goal store、不编辑 `goals/*.md`、不翻任何 GOAL/AC 状态（active/draft/retired/achieved 都不动）。
- 不声称「可播放」「两段上传」「同一进程身份」已实现；本提案只补见证面，实现与证据由被裁定的执行载体完成。
- 若人认为「可播放」不应成为 goal 级退出条件，那是 (b) 分支：收窄退出条件文本；本提案默认 (a) 补 AC，因为标题与 `docs/PLAN.md` §8 Phase E / §11 都明确要求浏览器 UI 播放目标音频。

<!-- dedup-ref -->
相关但不重复：`wesep-demo-web-node`（ready，`goal_ac: AC-009`）与 `gap-demo-web-boundary`（todo，`goal_ac: AC-010`）是现有两个 AC 的执行载体，交付 `demo/web/` 与 `evidence/demo/web-run.json` 的正向/边界读数；本任务不改它们的判据，只提案新增独立验收面 AC-013。`wesep-validate-peer-samples`（todo）用对端样本比对 CLI 与 demo 的输出哈希，不产出本 AC 需要的响应体解码与同一进程身份读数。store 里没有在飞的 GOAL-005 AC/退出条件修订提案（`tasks/*.md` 检索 `充分性`/`退出条件`/`sufficiency` 只命中 GOAL-001/002/003 的兄弟提案）。

## AC

- [x] body 逐字引用 GOAL-005 标题、退出条件与被点名的退出条件片段：`grep -qF 'wesep-js 自带本地 Node Web demo：上传 mixture+reference，浏览器播放目标音频' tasks/gap-goal005-demo-e2e-playable-wav-ac.md && grep -qF 'e2e 证据显示上传两段音频得到可播放 WAV 且模型身份与 metadata 一致' tasks/gap-goal005-demo-e2e-playable-wav-ac.md` 退出 0。
- [x] body 逐字引用 AC-009 与 AC-010 的 expect，并说明两者只读 JSON 字段、不读响应体：`grep -qF 'outputFrames>0' tasks/gap-goal005-demo-e2e-playable-wav-ac.md && grep -qF 'oversizeStatus=413' tasks/gap-goal005-demo-e2e-playable-wav-ac.md && grep -qF '从不读取 HTTP 响应体' tasks/gap-goal005-demo-e2e-playable-wav-ac.md` 退出 0。
- [x] body 给出 AC-013 的完整 id/title/expect/criterion 与三条腿的独立读数：`grep -qF 'AC-013' tasks/gap-goal005-demo-e2e-playable-wav-ac.md && grep -qF 'CAUSE=demo-playback-body-mismatch' tasks/gap-goal005-demo-e2e-playable-wav-ac.md && grep -qF 'CAUSE=demo-info-different-process' tasks/gap-goal005-demo-e2e-playable-wav-ac.md` 退出 0。
- [x] body 说明当前红态与「正确的红」：`grep -qF 'CAUSE=demo-playback-body-missing' tasks/gap-goal005-demo-e2e-playable-wav-ac.md && grep -qF '正确的红' tasks/gap-goal005-demo-e2e-playable-wav-ac.md` 退出 0。
- [x] body 明示不越权：`grep -qF '不写 goal store' tasks/gap-goal005-demo-e2e-playable-wav-ac.md && grep -qF '不翻任何 GOAL/AC 状态' tasks/gap-goal005-demo-e2e-playable-wav-ac.md` 退出 0。
- [x] 任务文件通过 shipped schema 检查：`node /home/yale/.claude/plugins/cache/quay/quay/0.39.0/scripts/dist/task-schema-check.js tasks/gap-goal005-demo-e2e-playable-wav-ac.md` 退出 0。

## DoD

- [ ] 提案可复核：人能从 body 直接读到「哪一句未被覆盖 / 为什么现有 AC 不覆盖 / 新 AC 如何覆盖 / 红态与执行载体」四要素。
- [ ] 裁定前 GOAL-005 仍 `status: active`、在域 AC 集仍为 {AC-009, AC-010}；本任务未写 goal store、未改 `goals/*.md`、未翻任何 GOAL/AC 状态（机械：`git status --porcelain goals/` 为空；`task_get` 读 status=needs-human）。
- [ ] 接受时（由另一次执行完成）：新增 AC-013 记录，执行载体产出 `evidence/demo/web-target.wav`、`evidence/demo/web-info.json` 并扩展 `evidence/demo/web-run.json` 后，AC-013 判据转绿（待外部）。
- [ ] 拒绝或改走 (b) 收窄退出条件时：人在本任务正文记录裁定与替代路径，任务以 `needs-human` 收尾，不改 goal 正文（待外部）。

## Touches

- `goals/GOAL-005-wesep-js-自带本地-node-web-demo-上传-mixture-reference-浏览器播放目标音频.md`
- `tasks/gap-goal005-demo-e2e-playable-wav-ac.md`

## Needs-Human

**为什么是 needs-human**：这是 GOAL-005 在域 AC 集合的裁定点——须由人决定是否新增 AC-013（或改走 (b) 收窄退出条件），并指定执行载体；执行者不得自裁，也不得自行改 goal 正文或翻任何 GOAL/AC 状态。本 agent 未写 goal store、未改 `goals/*.md`、未翻任何 GOAL/AC 状态。

## 裁定记录

2026-12-22，人（本项目用户）在会话中裁定：接受本提案，新增 AC-014（GOAL-005）。

已应用：
- AC-014 创建并激活（criterion 实跑为红：web-info.json / 响应体不可读）；
- GOAL-005 的退出条件已加入 AC-014；
- 执行载体 wesep-demo-web-playback-evidence（todo，依赖 wesep-demo-web-node），产出 evidence/demo/web-target.wav、web-info.json 与更新后的 web-run.json。

AC 集合现为 {AC-009, AC-010, AC-014}；未改 AC-009/AC-010 的判据。
