import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile,writeFile,mkdtemp,rm,mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
// @ts-ignore offline experiment module
import { constructOverlay, placementTruth, overlayMetrics, assertReport, targetSupport, primeRoutes, groupsFor } from '../tools/experiments/cascade/long-target-overlay.mjs';
// @ts-ignore offline runner under test; importing does not invoke inference
import { inventory,pcm16 } from '../tools/experiments/cascade/run-long-target-overlay.mjs';
const wave = (n: number, frequency = 197) => Float32Array.from({ length: n }, (_, i) => .08 * Math.sin(i * 2 * Math.PI * frequency / 16000));
const fixture = () => ({ target: wave(160000), interferer: wave(48000, 311), start: 48000, snrDb: -5 });
test('placement-overlap equals target intersect nonTarget sample by sample', () => {
  const x = constructOverlay(fixture());
  for (let i = 0; i < x.mixture.length; i++) assert.equal(x.truth.overlap.some(([a,b]: number[]) => i >= a! && i < b!), i >= 48000 && i < 96000);
});
test('outside-overlay target samples remain exactly unchanged', () => {
  const f = fixture(), x = constructOverlay(f);
  for (let i = 0; i < f.target.length; i++) if (i < 48000 || i >= 96000) assert.equal(x.mixture[i], f.target[i]);
});
test('declared SNR equals target/interferer RMS ratio within 0.1 dB', () => {
  for (const snrDb of [-5, 0, 5, 10]) { const x = constructOverlay({ ...fixture(), snrDb }); assert.ok(Math.abs(x.actualSnrDb - snrDb) < .1); }
});
test('0.5 second gap join matches inherited long-target segmentation', () => {
  const a = wave(160000); a.fill(0, 32000, 40000); assert.equal(targetSupport(a).runs.length, 1);
  a.fill(0, 32000, 40320); assert.equal(targetSupport(a).runs.length, 2);
});
test('Chinese source shorter than three seconds fails without truncation', () => {
  assert.throws(() => constructOverlay({ ...fixture(), interferer: wave(47999) }), /short-interferer/);
});
test('labels reject injected SV VAD or detector output', () => {
  assert.throws(() => placementTruth(160000, 48000, { vad: [[0, 160000]] }), /label-source/);
  assert.throws(() => placementTruth(160000, 48000, { sv: true }), /label-source/);
});
test('metric controls: mute, mixture bypass, correct and wrong speaker', () => {
  const f = fixture(), c = constructOverlay(f), zero = new Float32Array(f.target.length);
  const score = (out: Float32Array) => overlayMetrics(f.target, c.interfererStem, c.mixture, out, c.truth, 0, 0);
  assert.equal(score(zero).physicalDroppedSeconds, 3);
  assert.equal(score(zero).siSdriDb, null);
  assert.equal(score(c.mixture).siSdriDb, 0);
  assert.equal(score(f.target).siSdriDb, null, 'perfect projection is unbounded, not an invented finite dB');
  const almost = Float32Array.from(f.target, (v,i) => v + c.interfererStem[i]! * .00001);
  assert.ok(score(almost).siSdriDb > 50);
  assert.equal(score(c.interfererStem).wrongPerson, true);
  assert.equal(score(c.interfererStem).severeWrongPerson, true);
});
test('physical delivery preserves inherited mixture-input exact-zero exclusion under cancellation', () => {
  const f=fixture(),truth=placementTruth(f.target.length,48000),mixture=f.target.slice();
  mixture.fill(0,48001,96000);
  const noise=new Float32Array(f.target.length);
  for(let i=48000;i<96000;i++)noise[i]=mixture[i]!-f.target[i]!;
  const metrics=overlayMetrics(f.target,noise,mixture,mixture,truth,0,0);
  assert.equal(metrics.physicalDeliveryRate,1);
  assert.equal(metrics.physicalDroppedSeconds,0);
  assert.ok(metrics.cleanTargetPhysicalDeliveryRate<.001);
});
test('B2 prime tau=2 routes low-margin to separation, never GT', () => {
  const row = { windows: [{ start: 0, end: 1.5, vad: true, windowSeconds: 1.5, embedding: [1,0] }] };
  const value = primeRoutes(row, [[1,0]], [[0,1], [.1,.9], [-.1,.9], [.2,.8]], { topK: 3, marginFloor: 0, absoluteFloor: -1, rawFloor: .15, minClusterSeconds: .5, windowSeconds: 1.5 }, new Uint8Array(24000).fill(1), new Uint8Array(24000).fill(1));
  assert.equal(value.codes.length, 24000);
  assert.ok(value.codes.every((v: number) => v === 1), 'confident target retains base passthrough');
  for(const state of [2,3]) {
    const forced=primeRoutes(row,[[1,0]],[[0,1],[.1,.9],[-.1,.9],[.2,.8]],{topK:3,marginFloor:0,absoluteFloor:-1,rawFloor:.15,minClusterSeconds:.5,windowSeconds:1.5},new Uint8Array(24000).fill(state),new Uint8Array(24000));
    assert.ok(forced.codes.every((v:number)=>v===2), 'overlap/unknown routes despite base other');
  }
  let lowMarginFound=false;
  for(let k=1;k<100;k++) {
    const angle=k*Math.PI/200,window={...row.windows[0],embedding:[Math.cos(angle),Math.sin(angle)]};
    const candidate=primeRoutes({windows:[window]},[[1,0]],[[0,1],[.1,.9],[-.1,.9],[.2,.8]],{topK:3,marginFloor:0,absoluteFloor:-1,rawFloor:.15,minClusterSeconds:.5,windowSeconds:1.5},new Uint8Array(24000).fill(1),new Uint8Array(24000));
    if(candidate.codes[0]===2){lowMarginFound=true;break;}
  }
  assert.ok(lowMarginFound,'a low-margin predicted solo routes rather than base mute');
});
test('interferer inventory includes nested English sentence clips and ignores duplicate renders', async () => {
  const dir=await mkdtemp(fileURLToPath(new URL('../.quay/overlay-inventory-',import.meta.url)));
  try {
    const zh=`${dir}/zh`,en=`${dir}/en`;await mkdir(zh);await mkdir(`${en}/speaker/session`,{recursive:true});
    for(let k=0;k<4;k++) {
      const raw=pcm16(wave(49000,197+k*31));
      await writeFile(`${zh}/00${k}_clip.original.wav`,raw);
      await writeFile(`${zh}/00${k}_clip.av_true.wav`,raw);
      await writeFile(`${en}/speaker/session/clip_sent00${k}.wav`,raw);
    }
    const value=await inventory(zh,en);
    assert.equal(value.public.zh.uniqueClips,4);assert.equal(value.public.zh.renderFiles,8);
    assert.equal(value.public.en.sentenceClips,4);assert.equal(value.private.enSelected.length,4);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('actual CLI rejects rehashed SI-SDRi, wrong-person zeroing and zh/en merge mutations', async () => {
  const root = new URL('../', import.meta.url);
  let r;
  try { r=JSON.parse(await readFile(new URL('../evidence/cascade/long-target-overlay-probe.json',import.meta.url),'utf8')); }
  catch(e) { if((e as NodeJS.ErrnoException).code==='ENOENT') return; throw e; }
  const dir=await mkdtemp(fileURLToPath(new URL('../.quay/overlay-tamper-',import.meta.url)));
  try {
    for(const mutation of ['score','wrong','merged']) {
      const v=structuredClone(r);
      if(mutation==='score')v.records[0].metrics.siSdriDb=(v.records[0].metrics.siSdriDb??0)+100;
      if(mutation==='wrong') {
        const row=v.records.find((x: {metrics:{wrongPerson:boolean}})=>x.metrics.wrongPerson) ?? v.records[0];
        row.metrics.wrongPerson=!row.metrics.wrongPerson;
        row.metrics.severeWrongPerson=false;
      }
      if(mutation==='merged')v.groups=[{language:'all',n:72}];
      else v.groups=groupsFor(v.records);
      // Rebind the self-hash: only the raw rederivation / independent published seal can reject this coherent forgery.
      const {contentSha256: _old,...body}=v;
      v.contentSha256=createHash('sha256').update(JSON.stringify(body)).digest('hex');
      const file=`${dir}/${mutation}.json`;await writeFile(file,JSON.stringify(v));
      const child=spawnSync(process.execPath,['tools/experiments/cascade/check-long-target-overlay-probe.mjs','--report',file],{cwd:root,encoding:'utf8',timeout:120000});
      assert.ifError(child.error);assert.equal(child.status,1,`${mutation}: ${child.stdout} ${child.stderr}`);assert.match(child.stderr,/CAUSE=overlay-(groups|raw-rederivation|published-seal)/);
    }
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('published result refuses accidental new inference before model admission', async () => {
  try { await readFile(new URL('../evidence/cascade/long-target-overlay-probe.json',import.meta.url)); }
  catch(e) { if((e as NodeJS.ErrnoException).code==='ENOENT') return; throw e; }
  const child=spawnSync(process.execPath,['tools/experiments/cascade/run-long-target-overlay.mjs','--run'],{cwd:new URL('../',import.meta.url),encoding:'utf8',timeout:10000});
  assert.ifError(child.error);assert.equal(child.status,1);assert.match(child.stderr,/CAUSE=overlay-published-output-exists-use-rebuild/);
});
test('completed real-run checkpoint resumes without repeating model calls', async () => {
  const checkpoint=new URL('../.quay/long-target-overlay-run-v1/execution.json',import.meta.url);
  let before: Buffer;
  try{before=await readFile(checkpoint);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return;throw e;}
  const child=spawnSync(process.execPath,['tools/experiments/cascade/run-long-target-overlay.mjs','--run','--resume'],{cwd:new URL('../',import.meta.url),encoding:'utf8',timeout:300000});
  assert.ifError(child.error);assert.equal(child.status,0,child.stderr);
  const result=JSON.parse(child.stdout);assert.equal(result.mode,'resumed-completed-real-run');assert.equal(result.newInferenceCalls,0);assert.equal(result.records,72);
  assert.deepEqual(await readFile(checkpoint),before,'completion checkpoint and actual call counters remain unchanged');
});
test('resume flag cannot authorize a different mode', () => {
  for(const args of [['--resume'],['--run','--resume','--construct']]) {
    const child=spawnSync(process.execPath,['tools/experiments/cascade/run-long-target-overlay.mjs',...args],{cwd:new URL('../',import.meta.url),encoding:'utf8',timeout:10000});
    assert.ifError(child.error);assert.equal(child.status,1);assert.match(child.stderr,/CAUSE=overlay-resume-(requires-run|mode-conflict)/);
  }
});
test('scope-and-privacy: committed artifacts contain no private media or locators', async () => {
  const root = new URL('../', import.meta.url);
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0');
  assert.equal(tracked.filter(p => /long-target-overlay/.test(p) && /\.(wav|f32|npz|npy|onnx)$/.test(p)).length, 0);
  const report = new URL('../evidence/cascade/long-target-overlay-probe.json', import.meta.url);
  let raw: string;
  try { raw = await readFile(report, 'utf8'); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return; throw e; }
  assert.doesNotMatch(raw, /\/home\/|\/data\/|"embedding"|"logits"|"samples"\s*:/);
  const r = JSON.parse(raw); assertReport(r);
  for (const mutation of ['score', 'wrong', 'merged']) {
    const v = structuredClone(r);
    if (mutation === 'score') v.records[0].metrics.siSdriDb = (v.records[0].metrics.siSdriDb ?? 0) + 100;
    if (mutation === 'wrong') { const row = v.records.find((x: { metrics: { wrongPerson: boolean } }) => x.metrics.wrongPerson) ?? v.records[0]; row.metrics.wrongPerson = !row.metrics.wrongPerson; }
    if (mutation === 'merged') v.groups = [{ language: 'all', deliveryRate: 1 }];
    assert.throws(() => assertReport(v));
  }
});
