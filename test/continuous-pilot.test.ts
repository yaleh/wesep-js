import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, mkdtemp, rm, writeFile, mkdir, cp, symlink, link } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const root = fileURLToPath(new URL('../', import.meta.url));
const tool = (name: string) => join(root, 'tools/experiments/continuous', name + '.mjs');
const cli = (name: string, args: string[]) => spawnSync(process.execPath, [tool(name), ...args], {cwd: root, encoding: 'utf8'});
const load = (name: string): Promise<any> => import(tool(name));

test('pilot-approval-and-scope: explicit separate versioned pilot contract exists', async () => {
  const text = await readFile(tool('pilot-contract'), 'utf8').catch(() => '');
  assert.match(text, /export async function checkPilotApproval/, 'fixed exact approved pilot authority must exist');
  assert.equal(typeof (await load('pilot-contract')).auditPilot, 'function');
});

test('pilot-metric-controls: nearest-rank p95 is not a legacy total or mean', async () => {
  const {quantileNearestRank, evaluatePilotMetrics} = await load('pilot-metrics');
  assert.equal(quantileNearestRank([0, 0, 0, 1], .95), 1);
  const v = evaluatePilotMetrics({targetIntervals:[[1,3]],nonTargetIntervals:[[0,2],[4,5]],keptIntervals:[[0,5]],listeningSeconds:6,
    onsetCutsSeconds:[0,0,0,1],offsetCutsSeconds:[0,.3],p0TargetIntervals:[[1,3]],p3TargetIntervals:[],wrongPersonEvents:[{id:'severe'}]});
  assert.equal(v.targetDurationRecall, 1);
  assert.equal(v.falseKeepSecondsPerNonTargetActiveMinute, 60);
  assert.equal(v.p95OnsetCutSeconds, 1);
  assert.equal(v.targetDurationRecallP3, null);
  assert.equal(v.wrongPersonEvents.length, 1);
  const empty={targetIntervals:[],nonTargetIntervals:[],keptIntervals:[],listeningSeconds:0};
  assert.equal(evaluatePilotMetrics(empty).targetDurationRecall,null);
  assert.equal(evaluatePilotMetrics(empty).falseKeepEventsPerListeningHour,null);
  assert.equal(quantileNearestRank([]),null);
  assert.throws(()=>evaluatePilotMetrics({...empty,listeningSeconds:NaN}));
  assert.throws(()=>evaluatePilotMetrics({...empty,onsetCutsSeconds:[-1]}));
  assert.throws(()=>evaluatePilotMetrics({...empty,listeningSeconds:1,p0TargetIntervals:[[0,1]]}));
  const merged=evaluatePilotMetrics({...empty,listeningSeconds:2,nonTargetIntervals:[[0,2]],keptIntervals:[[0,.6],[.8,1]],sourceIndependentListeningSeconds:1});
  assert.equal(merged.counts.falseKeepEvents,1);
  assert.equal(merged.support.sourceIndependentListeningSeconds,1);
  assert.equal(merged.support.listeningSeconds,2);
});

test('pilot-approval-and-scope: real fixed approval and actual CLI refusal controls', {skip:!process.env.WESEP_APPROVED_PILOT_SPEC}, async (t) => {
  const dir = await mkdtemp(join(tmpdir(),'pilot-approval-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const specPath = process.env.WESEP_APPROVED_PILOT_SPEC!;
  const options = ['--profile','exploratory-pilot','--pilot-contract',specPath];
  const preparation = cli('prepare-pilot',['--pilot-contract',specPath,'--private-out',join(dir,'prepared')]);
  assert.equal(preparation.status,0,preparation.stderr);
  const path=join(dir,'prepared/input.json'), input=JSON.parse(await readFile(path,'utf8'));
  const build=(manifest:string, extra:string[]=[])=>cli('build-corpus',[...options,'--manifest',manifest,'--private-out',join(dir,'frozen'),...extra]);
  const positive=build(path); assert.equal(positive.status,0,positive.stderr);
  assert.equal(JSON.parse(positive.stdout).pilotReady,true);
  assert.equal(cli('audit-corpus',[...options,'--manifest',join(dir,'frozen/manifest.json')]).status,0);
  const refuse=(r:ReturnType<typeof cli>,cause:string)=>{
    assert.equal(r.status,1,r.stdout+r.stderr);assert.match(r.stderr,new RegExp('CAUSE='+cause+'\\b'));
    assert.equal(JSON.parse(r.stdout).scoringStarted,false);assert.equal(JSON.parse(r.stdout).pilotReady,false);
  };
  for(const [name,mutate] of [
    ['wrong-digest',(v:any)=>{v.contract.budgets.minTargetDurationRecallOverall=.1;}],
    ['caller-self-signed-registry',(v:any)=>{v.registry={reviewers:[{publicKey:'caller-key',signature:'caller-signature'}]};}],
    ['forged-human-signature',(v:any)=>{v.approval.humanSignature='fabricated';}],
  ] as [string,(v:any)=>void][]) await t.test(name,async()=>{
    const spec=JSON.parse(await readFile(specPath,'utf8'));mutate(spec);
    const p=join(dir,name+'.json');await writeFile(p,JSON.stringify(spec));
    refuse(cli('prepare-pilot',['--pilot-contract',p,'--private-out',join(dir,name)]),'pilot-approval-digest');
  });
  const mutations:[string,string,(v:any)=>void][]=[
    ['production-claim','pilot-production-claim',v=>{v.content.productionLabelsReliable=true;}],
    ['missing-identity','pilot-identity',v=>{v.content.selection[0].identityConfirmed=false;}],
    ['wrong-source','pilot-selection-drift',v=>{v.content.selection[0].sha256='0'.repeat(64);}],
    ['false-label-scope','pilot-label-scope',v=>{v.content.labels[0].reliableFrameTruth=true;}],
    ['same-hash-split-leak','pilot-split-leakage',v=>{v.content.selection[0].sha256=v.content.selection[2].sha256;}],
    ['same-ancestor-split-leak','pilot-split-leakage',v=>{v.content.selection[0].ancestor=v.content.selection[2].ancestor;}],
    ['wrong-recipe-source','pilot-content-drift',v=>{v.content.recipes[0].parts[0].sourceId='source-6';}],
    ['asset-location-drift','pilot-asset-unreadable',v=>{v.locations.assetRoot=join(dir,'absent-assets');}],
  ];
  for(const [name,cause,mutate] of mutations) await t.test(name,async()=>{
    const v=structuredClone(input);mutate(v);const p=join(dir,name+'.json');await writeFile(p,JSON.stringify(v));refuse(build(p),cause);
  });
  await t.test('frozen detached labels are rechecked',async()=>{
    const p=join(dir,'frozen/labels.json'),original=await readFile(p);await writeFile(p,'[]');
    refuse(cli('audit-corpus',[...options,'--manifest',join(dir,'frozen/manifest.json')]),'pilot-private-files');
    await writeFile(p,original);
  });
  await t.test('rendered WAV byte tamper is rejected before scoring',async()=>{
    const p=join(input.locations.assetRoot,input.content.manifest[0].asset),original=await readFile(p),changed=Buffer.from(original);
    changed[changed.length-1]=changed[changed.length-1]!^1;await writeFile(p,changed);
    try {refuse(cli('audit-corpus',[...options,'--manifest',join(dir,'frozen/manifest.json')]),'pilot-asset-drift');}
    finally {await writeFile(p,original);}
  });
  await t.test('public output rejects file symlink parent symlink and hardlink without damaging input',async()=>{
    // Exercise the real CLI in a copy of our own modules, never mutate live public/private inputs.
    const shadow=join(dir,'shadow'),publicDir=join(shadow,'evidence/continuous');
    await mkdir(join(shadow,'tools/experiments'),{recursive:true});
    await cp(join(root,'tools/experiments/continuous'),join(shadow,'tools/experiments/continuous'),{recursive:true});
    await mkdir(join(shadow,'tools/evidence'),{recursive:true});
    await cp(join(root,'tools/evidence/target_absent.mjs'),join(shadow,'tools/evidence/target_absent.mjs'));
    await mkdir(publicDir,{recursive:true});
    const out=join(publicDir,'corpus-audit.json'),victim=join(dir,'victim.json');
    const original=Buffer.from('{"private":"untouched"}');await writeFile(victim,original);
    const run=()=>spawnSync(process.execPath,[join(shadow,'tools/experiments/continuous/audit-corpus.mjs'),...options,'--manifest',join(dir,'frozen/manifest.json'),'--out',out],{cwd:shadow,encoding:'utf8'});
    await symlink(victim,out);refuse(run(),'pilot-output-alias');assert.deepEqual(await readFile(victim),original);await rm(out);
    await link(victim,out);refuse(run(),'pilot-output-alias');assert.deepEqual(await readFile(victim),original);await rm(out);
    await rm(publicDir,{recursive:true});await symlink(dir,publicDir);refuse(run(),'pilot-public-output-location');assert.deepEqual(await readFile(victim),original);
    await rm(publicDir);await mkdir(publicDir);await writeFile(out,positive.stdout);
    const success=run();assert.equal(success.status,0,success.stderr);assert.equal(JSON.parse(await readFile(out,'utf8')).pilotReady,true);
  });
  await t.test('preparation cannot replace the public audit schema',async()=>{
    const p=join(root,'evidence/continuous/corpus-audit.json'),before=await readFile(p);
    refuse(cli('prepare-pilot',['--pilot-contract',specPath,'--private-out',join(dir,'must-not-create'),'--out',p]),'pilot-arguments');
    assert.deepEqual(await readFile(p),before);
  });
  const {assertPublicPilotReport}=await load('pilot-contract');
  for(const patch of [{privatePath:'/private/secret'},{support:{...JSON.parse(positive.stdout).support,path:'private'}},{limitations:['private-path']}]){
    assert.throws(()=>assertPublicPilotReport({...JSON.parse(positive.stdout),...patch}));
  }
});

test('two-freezes-same-digest: actual approved sources independently prepared built and audited twice', {skip:!process.env.WESEP_APPROVED_PILOT_SPEC}, async(t)=>{
  const dir=await mkdtemp(join(process.env.WESEP_PILOT_RECEIPT_ROOT??tmpdir(),'pilot-two-freezes-'));
  if(!process.env.WESEP_PILOT_RECEIPT_ROOT)t.after(()=>rm(dir,{recursive:true,force:true}));
  const reports:any[]=[],receipts:any[]=[];
  const {canonicalJson}=await load('check-policy-lock');
  for(const name of ['one','two']){
    const out=join(dir,name),spec=process.env.WESEP_APPROVED_PILOT_SPEC!;
    const prepare=cli('prepare-pilot',['--pilot-contract',spec,'--private-out',out]);
    assert.equal(prepare.status,0,prepare.stderr);
    const args=['--profile','exploratory-pilot','--pilot-contract',spec];
    const build=cli('build-corpus',[...args,'--manifest',join(out,'input.json'),'--private-out',out]);
    const audit=cli('audit-corpus',[...args,'--manifest',join(out,'manifest.json')]);
    for(const r of [build,audit]){
      assert.equal(r.status,0,r.stdout+r.stderr);const report=JSON.parse(r.stdout);
      assert.equal(report.status,'frozen-pilot');assert.equal(report.pilotReady,true);assert.equal(report.corpusSufficient,false);reports.push(report);
    }
    const frozen=JSON.parse(await readFile(join(out,'manifest.json'),'utf8'));
    const recomputed=createHash('sha256').update(canonicalJson(frozen.content)).digest('hex');
    assert.equal(recomputed,frozen.contentSha256);
    const files:Record<string,string>={};
    for(const file of ['labels.json','recipe.json','approval.json','contract.json','source-group.json','selection.json','digest.sha256'])
      files[file]=createHash('sha256').update(await readFile(join(out,file))).digest('hex');
    receipts.push({directory:out,prepareExit:prepare.status,buildExit:build.status,auditExit:audit.status,files,contentSha256:recomputed});
  }
  for(const r of reports)assert.deepEqual(r.bindings,reports[0].bindings);
  assert.deepEqual(receipts[0].files,receipts[1].files);
  await writeFile(join(dir,'receipt.json'),JSON.stringify({commands:['prepare-pilot','build-corpus --profile exploratory-pilot','audit-corpus --profile exploratory-pilot'],receipts},null,2)+'\n');
  t.diagnostic('actual approved two-freeze digest='+reports[0].contentSha256+'; prepare/build/audit exits=0,0,0 twice; stable component file hashes match');
});

test('signed-legacy-controls: pending production policy remains rejected without pilot flag', async () => {
  const v = cli('build-corpus', ['--profile','not-approved','--manifest','absent','--private-out','absent']);
  assert.equal(v.status, 1);
  assert.match(v.stderr, /CAUSE=/);
  const env = {...process.env}; delete env.NODE_TEST_CONTEXT;
  const legacy = spawnSync(process.execPath,['--import','tsx','--test','--test-name-pattern=corpus-negative-controls|policy-and-privacy',join(root,'test/continuous-corpus.test.ts')],
    {cwd:root,encoding:'utf8',env});
  assert.equal(legacy.status,0,legacy.stdout+legacy.stderr);
  assert.match(legacy.stdout,/positive: signed fixture policy/);
  assert.match(legacy.stdout,/pending review permits private draft only/);
});
