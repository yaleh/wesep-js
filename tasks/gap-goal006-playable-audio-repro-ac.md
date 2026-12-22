---
id: gap-goal006-playable-audio-repro-ac
title: GOAL-006 充分性 insufficient：提案新增 AC-013 见证「产出可播放音频，证据可复跑」（不应用）
status: done
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

GOAL-006 充分性 insufficient：提案新增 AC-013 见证浏览器 demo「产出可播放音频，证据可复跑」（不应用）

### 1. 当前未被覆盖的退出条件（逐字引用）

`goals/GOAL-006-wesep-js-浏览器-demo-phase-c-f-onnxruntime-web-独立绑定与独立-parity.md` 的 `## 退出条件` 逐字为：

> AC-011 与 AC-012 通过——web 绑定在冻结样本上与 Node 输出在预注册容差内且不改变排序；静态 demo 在 headless 浏览器中完成一次真实推理并产出可播放音频，证据可复跑。

未被任何在域 AC 承载的部件逐字为：

> 静态 demo 在 headless 浏览器中完成一次真实推理并产出可播放音频，证据可复跑。

### 2. 为什么现有 AC 集覆盖不了它

不是语义理解分歧，而是判据本身没有读它（已直接读 `goals/AC-011-*.md` 与 `goals/AC-012-*.md` 的 `criterion` 原文核对）：

- **AC-012** 的 criterion 只读 `evidence/demo/browser-run.json`，断言 `pageLoaded===true`、`modelSource==="user-file"`、`outputFrames>0`、无外部请求、截图存在非空、`browserName/playwrightVersion` 可读。它**未读取任何音频文件**：不打开 WAV、不检查 RIFF/WAVE、采样率、声道、帧数、时长或哈希；`outputFrames>0` 只是一个自报整数。它也不记录或断言产出命令、退出码、第二次运行，因此对「产出可播放音频」与「证据可复跑」都判不到。
- **AC-011** 的 criterion 只读 `evidence/demo/browser-parity.json` 与 `evidence/parity/parity-criteria.json` 的阈值/身份字段；它同样不读音频产物，也没有可复跑断言。数值 parity 与「可播放产物 + 可复跑证据」是两个独立验收面。
- 现状读数：`evidence/demo/` 在 2026-12-22 实测不存在（`ls evidence/demo` → No such file），两份 AC 现在都为 false。但即使给 AC-012 一个合法 `browser-run.json`，只要 `outputFrames` 是任意正整数且截图存在，它仍会判过——这正是「可播放音频」未被承载的机械证明：判据里没有任何一步把 JSON 与磁盘上的音频产物绑定。
- AC-012 的标题写「headless 浏览器」，但 criterion 只要求 `browserName/playwrightVersion` 为真值，不记录也不断言 headless 标志；「完成一次真实推理」也只由 `outputFrames` 体现。故退出条件第二句的 headless / 真实推理 / 可播放音频 / 证据可复跑四个成分，没有一个由现有 criterion 直接读取。

### 3. 为什么本提案覆盖得住

新增 **AC-013**（拟编，不写 store）把「可播放产物 + 可复跑证据」变成可跑判据（criterion 见 §4）：

1. **可播放音频**：`evidence/demo/browser-output.wav` 必须存在、非空、是合法 RIFF/WAVE、16 kHz mono、可解码、帧数 > 0；criterion 从磁盘读字节并自行解码 PCM16 / float32，不信任 JSON 自报值。
2. **真实推理的身份**：`browser-run.json` 的 `modelSha256` 必须等于 `evidence/model/metadata.json.onnxSha256`，`runtime` 含 `onnxruntime-web`，`headless===true`，`exitCode===0`；这把产物绑定到真实模型包与浏览器 WASM 运行时，而不是任意脚本伪造的 JSON。
3. **证据可复跑**：`browser-run.json` 记录产生证据的 `command`（非空）与 `runs`（≥2，`runAt` 各不相同、各自 `exitCode===0`、`outputWavSha256` 与磁盘 WAV 一致）；第二次运行的 `evidence/demo/browser-output-rerun.wav` 与第一次逐样本 `maxAbsDiff <= evidence/parity/parity-criteria.json.thresholds.maxAbsDiff`，且帧数一致。criterion 自己解码两份 WAV 并比较，不读取自报的差值。

覆盖后，在域 AC 集 = {AC-011, AC-012, AC-013}：AC-011 判数值 parity，AC-012 判页面/网络/截图/浏览器身份，AC-013 判「可播放产物 + 可复跑证据」。退出条件第二句的每个成分都有在域 AC 的 criterion 直接读取，而不是靠执行任务的 DoD 承诺。

### 4. 拟新增 AC-013（提案，不写 store）

- id: `AC-013`
- kind: `criterion`
- goal: `GOAL-006`
- title: `静态浏览器 demo 产出可播放 WAV 且两次运行可复跑`
- expect: `evidence/demo/browser-run.json 记录 outputWav/rerunWav、runtime 含 onnxruntime-web、headless=true、modelSha256 与 evidence/model/metadata.json.onnxSha256 一致、command 非空、exitCode=0、runs>=2 且 runAt 不同；两份输出都是非空 16 kHz mono 可解码 WAV，帧数与 outputFrames 一致，磁盘 SHA-256 与 runs[].outputWavSha256 一致，两次运行逐样本 maxAbsDiff 不超过 evidence/parity/parity-criteria.json 的 thresholds.maxAbsDiff。`
- criterion（目标 store 里将成为 `node -e '<下块全文>'`；本提案不写 store，只给逐字可跑内容）：

```js ac-013-criterion
const fs=require("node:fs"),crypto=require("node:crypto"),path=require("node:path");
const rd=p=>{try{return JSON.parse(fs.readFileSync(p,"utf8"))}catch(e){throw new Error("CAUSE=browser-audio-evidence-unreadable — "+p+" 不可读或非法 JSON: "+e.message)}};
const run=rd("evidence/demo/browser-run.json");
const meta=rd("evidence/model/metadata.json");
const crit=rd("evidence/parity/parity-criteria.json");
const decode=p=>{
  if(!p||!fs.existsSync(p)||!fs.statSync(p).size)throw new Error("CAUSE=browser-output-artifact-missing — 输出音频不存在或为空: "+String(p));
  const b=fs.readFileSync(p);
  if(b.length<44||b.toString("ascii",0,4)!=="RIFF"||b.toString("ascii",8,12)!=="WAVE")throw new Error("CAUSE=browser-output-not-wav — 不是 RIFF/WAVE: "+p);
  let fmt=null,data=null,off=12;
  while(off+8<=b.length){
    const id=b.toString("ascii",off,off+4),sz=b.readUInt32LE(off+4),body=off+8;
    if(id==="fmt "&&body+16<=b.length){fmt={audioFormat:b.readUInt16LE(body),channels:b.readUInt16LE(body+2),sampleRate:b.readUInt32LE(body+4),bitsPerSample:b.readUInt16LE(body+14)}}
    else if(id==="data"){data=b.subarray(body,Math.min(body+sz,b.length))}
    off=body+sz+(sz&1);
  }
  if(!fmt)throw new Error("CAUSE=browser-output-no-fmt — 缺 fmt chunk: "+p);
  if(!data||data.length===0)throw new Error("CAUSE=browser-output-empty — 缺 data chunk 或为空: "+p);
  if(fmt.sampleRate!==16000)throw new Error("CAUSE=browser-output-sample-rate — sampleRate="+fmt.sampleRate+" ("+p+")");
  if(fmt.channels!==1)throw new Error("CAUSE=browser-output-channels — channels="+fmt.channels+" ("+p+")");
  const bpf=fmt.channels*(fmt.bitsPerSample/8);
  if(!(bpf>0))throw new Error("CAUSE=browser-output-bits — bitsPerSample="+fmt.bitsPerSample);
  const frames=Math.floor(data.length/bpf);
  if(!(frames>0))throw new Error("CAUSE=browser-output-empty — 0 frames: "+p);
  let s;
  if(fmt.audioFormat===1&&fmt.bitsPerSample===16){s=new Float32Array(frames);for(let i=0;i<frames;i++)s[i]=data.readInt16LE(i*2)/32768}
  else if(fmt.audioFormat===3&&fmt.bitsPerSample===32){s=new Float32Array(frames);for(let i=0;i<frames;i++)s[i]=data.readFloatLE(i*4)}
  else throw new Error("CAUSE=browser-output-encoding — audioFormat="+fmt.audioFormat+" bits="+fmt.bitsPerSample+" ("+p+")");
  return {path:path.resolve(p),frames,samples:s,sha256:crypto.createHash("sha256").update(b).digest("hex")};
};
const primary=decode(run.outputWav),rerun=decode(run.rerunWav);
if(primary.frames!==rerun.frames)throw new Error("CAUSE=browser-output-rerun-frames — 两次运行帧数不同: "+primary.frames+" vs "+rerun.frames);
if(!(Number.isInteger(run.outputFrames)&&run.outputFrames===primary.frames))throw new Error("CAUSE=browser-output-frames-mismatch — run.outputFrames="+run.outputFrames+" wav frames="+primary.frames);
let maxAbsDiff=0;for(let i=0;i<primary.frames;i++){const d=Math.abs(primary.samples[i]-rerun.samples[i]);if(d>maxAbsDiff)maxAbsDiff=d}
if(!(maxAbsDiff<=crit.thresholds.maxAbsDiff))throw new Error("CAUSE=browser-output-not-reproducible — 两次运行 maxAbsDiff="+maxAbsDiff+" > "+crit.thresholds.maxAbsDiff);
if(run.modelSha256!==meta.onnxSha256)throw new Error("CAUSE=browser-output-model-mismatch — modelSha256="+run.modelSha256+" 与 metadata.onnxSha256 不同");
if(!String(run.runtime||"").includes("onnxruntime-web"))throw new Error("CAUSE=browser-output-runtime — runtime="+run.runtime);
if(run.headless!==true)throw new Error("CAUSE=browser-not-headless — headless="+run.headless);
if(run.exitCode!==0)throw new Error("CAUSE=browser-output-run-failed — exitCode="+run.exitCode);
if(typeof run.command!=="string"||!run.command.trim())throw new Error("CAUSE=browser-output-command-missing — 未记录可复跑命令");
if(!Array.isArray(run.runs)||run.runs.length<2)throw new Error("CAUSE=browser-output-not-reproduced — runs 需 >=2，实际 "+(Array.isArray(run.runs)?run.runs.length:run.runs));
const seen=new Set();
for(let i=0;i<run.runs.length;i++){
  const r=run.runs[i];
  if(!r||typeof r.runAt!=="string"||!r.runAt.trim())throw new Error("CAUSE=browser-output-run-meta — runs["+i+"].runAt 缺失");
  if(seen.has(r.runAt))throw new Error("CAUSE=browser-output-not-reproduced — runs 的 runAt 重复: "+r.runAt);
  seen.add(r.runAt);
  if(r.exitCode!==0)throw new Error("CAUSE=browser-output-rerun-failed — runs["+i+"].exitCode="+r.exitCode);
  const d=decode(r.outputWav);
  if(!(Number.isInteger(r.outputFrames)&&r.outputFrames===d.frames))throw new Error("CAUSE=browser-output-rerun-frames — runs["+i+"].outputFrames="+r.outputFrames+" wav frames="+d.frames);
  if(r.outputWavSha256!==d.sha256)throw new Error("CAUSE=browser-output-rerun-sha — runs["+i+"].outputWavSha256 与 WAV 不一致");
}
if(run.runs[0].outputWav!==run.outputWav||run.runs[1].outputWav!==run.rerunWav)throw new Error("CAUSE=browser-output-runs-mismatch — runs 未指向 outputWav/rerunWav");
console.log("browser audio ok: frames="+primary.frames+" dur="+(primary.frames/16000).toFixed(2)+"s maxAbsDiff="+maxAbsDiff+" sha="+primary.sha256.slice(0,12)+" runs="+run.runs.length);
```

红态说明：当前 `evidence/demo/` 不存在，criterion 首读 `evidence/demo/browser-run.json` 会以 `CAUSE=browser-audio-evidence-unreadable — evidence/demo/browser-run.json 不可读或非法 JSON: …` exit 1——这是正确的红，不是本提案失败。由执行载体产出上述证据后转绿；若两次运行差异超阈值，会以 `CAUSE=browser-output-not-reproducible` 红并打印实际差值，不伪装成功。

### 5. 执行载体与边界

- 执行载体：`wesep-demo-web-browser`（todo，`goal_ac: AC-012`）是天然承接方；人裁定 AC-013 后，其 Touches 需增补 `evidence/demo/browser-output.wav` 与 `evidence/demo/browser-output-rerun.wav`，runner `tools/evidence/run-browser-demo.mjs` 需记录 `outputWav/rerunWav/command/exitCode/headless/runs[]` 并跑两次。
- <!-- dedup-ref --> 关联（非重复）：`wesep-web-runtime`（ready，AC-011）与 `wesep-demo-web-browser`（todo，AC-012）是执行载体，不是 AC/退出条件修订提案；store 中无其它在飞任务提案 GOAL-006 的 AC 变化。另注：GOAL-005 的在飞兄弟提案 `gap-goal005-demo-e2e-playable-wav-ac` 也拟编 AC-013（不同 goal）；两提案均未应用，最终编号由人类裁定；若它先取用 AC-013，本提案顺延为 AC-014。
- ⛔ 本任务只提案：不写 goal store、不编辑 `goals/*.md`、不创建 `goals/AC-013-*.md`、不翻转任何 GOAL/AC 状态；由人类裁定后另行执行。

## AC

- [x] body 逐字引用未覆盖的退出条件部件：`grep -qF '静态 demo 在 headless 浏览器中完成一次真实推理并产出可播放音频，证据可复跑。' tasks/gap-goal006-playable-audio-repro-ac.md` 退出 0。
- [x] body 点名 AC-012 只读 `outputFrames>0` 等自报字段、**未读取任何音频文件**，并说明 AC-011 同样不读音频、没有可复跑断言：`grep -qF 'outputFrames>0' tasks/gap-goal006-playable-audio-repro-ac.md && grep -qF '未读取任何音频文件' tasks/gap-goal006-playable-audio-repro-ac.md && grep -qF '没有可复跑断言' tasks/gap-goal006-playable-audio-repro-ac.md` 退出 0。
- [x] body 给出拟新增 AC-013 的 id / title / expect，且 expect 覆盖可播放 WAV 与两次运行可复跑：`grep -qF 'id: `AC-013`' tasks/gap-goal006-playable-audio-repro-ac.md && grep -qF '静态浏览器 demo 产出可播放 WAV 且两次运行可复跑' tasks/gap-goal006-playable-audio-repro-ac.md && grep -qF 'browser-output-rerun.wav' tasks/gap-goal006-playable-audio-repro-ac.md` 退出 0。
- [x] body 逐字给出 criterion 代码块，且提取后可执行、在空目录上以命名 CAUSE fail-closed：`node -e 'const fs=require("node:fs"),cp=require("node:child_process"),os=require("node:os"),path=require("node:path");const t=fs.readFileSync("tasks/gap-goal006-playable-audio-repro-ac.md","utf8");const m=t.match(/```js ac-013-criterion\n([\s\S]*?)\n```/);if(!m)throw new Error("CAUSE=proposed-criterion-missing");const f=path.join(os.tmpdir(),"ac013-criterion-"+process.pid+".js");fs.writeFileSync(f,m[1]);const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ac013-empty-"));const r=cp.spawnSync(process.execPath,[f],{cwd:dir,encoding:"utf8"});fs.rmSync(dir,{recursive:true,force:true});if(r.status!==1)throw new Error("CAUSE=proposed-criterion-not-red — status="+r.status);if(!/CAUSE=browser-audio-evidence-unreadable/.test(String(r.stderr)))throw new Error("CAUSE=proposed-criterion-wrong-red — "+(String(r.stderr).split("\n").find(l=>l.includes("CAUSE="))||""));console.log("proposed criterion executable + named red ok")'` 退出 0。
- [x] 边界声明在 body 中逐字存在且未越权：`grep -qF '本任务只提案：不写 goal store、不编辑 `goals/*.md`' tasks/gap-goal006-playable-audio-repro-ac.md` 退出 0。

## DoD

- [ ] 提案可复核：body 四要素齐——逐字未覆盖句、现有 AC 为什么不判它、新 AC 为什么判得到、criterion 逐字可跑；且 AC-013 的红/绿两态都给出命名 CAUSE，人类 reviewer 不需要重新推导。
- [ ] 真实落地（人类批准后由另一次执行完成，本提案不自称完成）：`goals/AC-013-*.md` 由 `goal_write` 写入并挂到 GOAL-006；执行载体产出两份 WAV 与含 `runs` 的证据后，criterion 实跑 exit 0 并打印 `browser audio ok: …`。仅「提案写完」不算。
- [ ] 未越权：本任务未写 goal store、未改 `goals/*.md`、未创建 `goals/AC-013-*.md`、未翻转任何 GOAL/AC 状态；终态为 `status: needs-human` 等人类裁定。
- [ ] 人类裁定有记录：reviewer 批准 / 否决 / 改写后写回结论；执行者不自裁、不自行新增 AC 或放宽退出条件。

## Touches

- goals/GOAL-006-wesep-js-浏览器-demo-phase-c-f-onnxruntime-web-独立绑定与独立-parity.md
- goals/AC-013-静态浏览器-demo-产出可播放-wav-且两次运行可复跑.md
- tasks/gap-goal006-playable-audio-repro-ac.md

## Blocker

**2026-12-22 — 待人类裁定（提案，不申请执行）**

- 决定事项：是否把拟议的 AC-013 写入 GOAL-006，并授权执行载体 `wesep-demo-web-browser` 扩展 Touches 与证据字段、跑两次浏览器推理。
- 编号：GOAL-005 的在飞兄弟提案也拟编 AC-013；由人类裁定谁取 AC-013，另一条顺延（本提案顺延为 AC-014）。
- 未决定前不派发 worker；本任务不改 goal store、不翻转任何 GOAL/AC 状态。

## 裁定记录

2026-12-22，人（本项目用户）在会话中裁定：接受本提案，新增 AC-015（GOAL-006）。

已应用：
- AC-015 创建并激活（criterion 实跑为红：browser-output-artifact-missing）；
- GOAL-006 的退出条件已加入 AC-015；
- 执行载体 wesep-browser-playback-evidence（todo，依赖 wesep-demo-web-browser），产出 evidence/demo/browser-output.wav、browser-output-rerun.wav 与更新后的 browser-run.json。

AC 集合现为 {AC-011, AC-012, AC-015}；未改 AC-011/AC-012 的判据。
