import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, cp, access, mkdir, chmod, readdir, lstat } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { createHash } from 'node:crypto';
// @ts-ignore research JavaScript validates canonical hashes at runtime
import { digest } from '../tools/experiments/cascade/real-detectors.mjs';
// @ts-ignore closed runtime contract for research JavaScript
import { contractRecord } from '../tools/experiments/cascade/decision-stage.mjs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
// @ts-ignore research JavaScript has runtime-validated schemas
import { placementTruth, executeV2, scoreAudio, compareArms, assertPublicReport, checkScope, validateRoutes } from '../tools/experiments/cascade/check-cascade-v2.mjs';

const recipe = { id: 'fixture', durationSamples: 64000, parts: [
  { sourceId: 'a', range: [0, 32000], offsetSamples: 8000 },
  { sourceId: 'b', range: [0, 24000], offsetSamples: 24000 },
] };
const selection = [{ id: 'a', identity: 'A' }, { id: 'b', identity: 'B' }];
const policy = { topK: 2, marginFloor: 0, absoluteFloor: -1, rawFloor: .15, minClusterSeconds: .5, windowSeconds: 1.5 };

test('placement truth is integer placement ownership, never VAD or energy', () => {
  const t = placementTruth(recipe, selection);
  assert.deepEqual(t.target, [[8000, 40000]]);
  assert.deepEqual(t.nonTarget, [[24000, 48000]]);
  assert.deepEqual(t.overlap, [[24000, 40000]]);
  assert.deepEqual(t.unlabeled, [[0, 8000], [48000, 64000]]);
  assert.throws(() => placementTruth({ ...recipe, labelSource: 'vad' }, selection), /label-source/);
  assert.throws(() => placementTruth({ ...recipe, parts: [{ ...recipe.parts[0], offsetSamples: -1 }] }, selection));
  assert.throws(() => placementTruth({ ...recipe, parts: [{ ...recipe.parts[0], sourceId: 'missing' }] }, selection));
});

test('four-state routing isolates target from separation and rejects unknown without replay', async () => {
  const input = new Float32Array(64000).fill(.25);
  const contract = contractRecord({ frames: 64000, activity: [[0,64000]], segments: [
    { start: 0, end: 16000, state: 'target' }, { start: 16000, end: 32000, state: 'unknown' },
    { start: 32000, end: 48000, state: 'overlap' }, { start: 48000, end: 64000, state: 'other' },
  ] });
  let calls = 0;
  const result = await executeV2(input, contract, async (x: Float32Array) => {
    calls++; assert.equal(x.subarray(16000).some(x => x !== 0), false); return x;
  }, async () => ({ embedding: [1, 0], elapsedSeconds: .01 }), [[1, 0]], [[0, 1], [0, -1], [-1, 0]], policy);
  assert.equal(calls, 1);
  await assert.rejects(executeV2(new Float32Array(4).fill(.25), {frames:4,segments:[
    {start:0,end:4,state:'target'},{start:0,end:4,state:'unknown'}
  ]}, async () => { throw new Error('must not infer'); }, async () => null, [[1,0]], [[0,1],[0,-1],[-1,0]], policy), /decision-record/);
  const overlapping = structuredClone(contract); overlapping.segments[1].start = 0;
  await assert.rejects(executeV2(input, overlapping, async () => { throw new Error('must not infer'); }, async () => null, [[1,0]], [[0,1],[0,-1],[-1,0]], policy), /decision-timeline/);
  assert.deepEqual(result.audio.subarray(0, 16000), input.subarray(0, 16000));
  assert.equal(result.audio.subarray(16000, 32000).some((v: number) => v !== 0), false);
  assert.equal(result.audio.subarray(48000).some((v: number) => v !== 0), false);
  assert.equal(result.blocks.length, 1);
  const forged = structuredClone(result.routes); forged.find((r: {state: string}) => r.state === 'unknown').output = 'input';
  assert.throws(() => validateRoutes(contract, forged), /unknown-replay/);
  const rejected = await executeV2(input, contract, async (x: Float32Array) => x,
    async () => ({ embedding: [0, 1], elapsedSeconds: .01 }), [[1, 0]], [[0, 1], [0, -1], [-1, 0]], policy);
  assert.equal(rejected.audio.subarray(32000).some((v: number) => v !== 0), false);
  await assert.rejects(executeV2(input, contract, async () => { throw new Error('mid-run'); }, async () => null, [[1,0]], [[0,1],[0,-1],[-1,0]], policy), /separation/);
  await assert.rejects(executeV2(input, contract, async () => new Float32Array(1), async () => null, [[1,0]], [[0,1],[0,-1],[-1,0]], policy), /separation/);
});

test('exact recall excludes unlabeled, severe exclusive events and no-go preserve negative deltas', () => {
  const truth = placementTruth(recipe, selection), output = new Float32Array(64000).fill(.25);
  const metrics = scoreAudio(output, truth);
  assert.equal(metrics.targetSamples, 32000);
  assert.equal(metrics.targetKeptSamples, 32000);
  assert.equal(metrics.falseAcceptSamples, 8000);
  assert.equal(metrics.unlabeledSamples, 24000);
  const summary = { targetRecall: 1, falseAcceptSeconds: 0, severeWrongPersonCases: 0, separationDuty: .5 };
  const c = compareArms({ B2: summary, V2: { ...summary, targetRecall: .5, falseAcceptSeconds: 1 } });
  assert.equal(c.decision, 'no_go'); assert.equal(c.delta.targetRecall, -.5);
  assert.equal(compareArms({ B2: summary, V2: { ...summary, targetRecall: null } }).decision, 'no_go');
});

test('scope-and-privacy: closed public schema and repository write surfaces', async () => {
  assert.throws(() => assertPublicReport({ schema: 'cascade-v2@1', embedding: [1, 2] }));
  assert.equal((await checkScope([{ path: 'recording.wav', bytes: '' }])).ok, false);
  assert.equal((await checkScope([{ path: 'src/extractor.ts', bytes: '' }])).ok, false);
  assert.equal((await checkScope([{ path: 'evidence/cascade/cascade-v2-evaluation.json', bytes: '{"privateRoot":"/private/data"}' }])).ok, false);
  assert.equal((await checkScope()).ok, true);
});

test('real-cache negative controls: VAD labels and unknown replay are semantically rejected after hash rebinding', async t => {
  const original = process.env.WESEP_CASCADE_V2_PRIVATE || resolve(homedir(), '.local/share/wesep-cascade-private/cascade-v2-e2e-20270101-v2');
  try { await access(resolve(original, 'cached-report.json')); } catch { t.skip('private V2 execution not available on this host'); return; }
  const cli = new URL('../tools/experiments/cascade/check-cascade-v2.mjs', import.meta.url).pathname;
  const hash = (x: string | Buffer) => createHash('sha256').update(x).digest('hex');
  for (const mutation of ['VAD-labels', 'unknown-replay']) await t.test(mutation, async () => {
    const dir = await mkdtemp(resolve(tmpdir(), 'cascade-v2-negative-'));
    try {
      const dest = resolve(dir, 'cache'); await cp(original, dest, { recursive: true });
      const read = async (name: string) => JSON.parse(await readFile(resolve(dest,name), 'utf8'));
      const report = JSON.parse(await readFile(publicV2,'utf8')), invocation = await read('invocation.json'), outputs = await read('outputs.json');
      if (mutation === 'VAD-labels') {
        const manifest = JSON.parse(await readFile(invocation.options.manifestPath,'utf8')); manifest.labelSource = 'vad';
        const bytes = JSON.stringify(manifest) + '\n'; invocation.options.manifestPath = resolve(dest,'forged-manifest.json');
        await writeFile(invocation.options.manifestPath, bytes, { mode:0o600 });
        invocation.bindings.manifestSha256 = hash(bytes); report.stable.bindings.manifestSha256 = hash(bytes);
      } else {
        const row = outputs.receipts.find((r: {routes: {state: string}[]}) => r.routes.some(r => r.state === 'unknown'));
        assert.ok(row, 'negative control must actually mutate an unknown run');
        const route = row.routes.find((r: {state: string}) => r.state === 'unknown'); route.output = 'input'; route.replay = true;
        const bytes = JSON.stringify(outputs) + '\n'; await writeFile(resolve(dest,'outputs.json'),bytes);
        report.stable.bindings.outputsSha256 = hash(bytes);
      }
      await writeFile(resolve(dest,'invocation.json'),JSON.stringify(invocation) + '\n');
      report.stableSha256 = digest(report.stable);
      await writeFile(resolve(dest,'cached-report.json'),JSON.stringify(report) + '\n');
      const p = spawnSync(process.execPath,[cli,'--report',resolve(dest,'cached-report.json'),'--private',dest],{encoding:'utf8',timeout:120000});
      assert.notEqual(p.status,0); assert.equal(p.signal,null);
      assert.match(p.stderr, mutation === 'VAD-labels' ? /CAUSE=cascade-v2-label-source/ : /CAUSE=cascade-v2-unknown-replay/);
      t.diagnostic(`${mutation}: exit=${p.status} ${p.stderr.trim()}`);
    } finally { await rm(dir,{recursive:true,force:true}); }
  });
});

const sealedV2 = process.env.WESEP_CASCADE_V2_PRIVATE || resolve(homedir(), '.local/share/wesep-cascade-private/cascade-v2-e2e-20270101-v2');
const checkerCli = new URL('../tools/experiments/cascade/check-cascade-v2.mjs', import.meta.url).pathname;
const publicV2 = new URL('../evidence/cascade/cascade-v2-evaluation.json', import.meta.url);
const hashBytes = (x: string | Buffer) => createHash('sha256').update(x).digest('hex');
async function snapshotTree(root: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const name of (await readdir(root)).sort()) {
    const path = resolve(root, name), st = await lstat(path);
    assert.equal(st.isSymbolicLink(), false); assert.equal(st.mode & 0o077, 0);
    if (st.isDirectory()) Object.assign(result, Object.fromEntries(Object.entries(await snapshotTree(path)).map(([k,v]) => [`${name}/${k}`,v])));
    else { assert.equal(st.isFile(), true); result[name] = hashBytes(await readFile(path)); }
  }
  return result;
}
async function privateCopy(source: string, dest: string) {
  await cp(source, dest, { recursive: true }); await chmod(dest, 0o700);
  await snapshotTree(dest);
}
function invokeChecker(args: string[], home: string, override?: string) {
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home };
  delete env.WESEP_CASCADE_V2_PRIVATE; delete env.WESEP_SCORING_PRIVATE;
  if (override !== undefined) env.WESEP_CASCADE_V2_PRIVATE = override;
  return spawnSync(process.execPath, [checkerCli, ...args], { encoding:'utf8', timeout:120000, env });
}
function positive(result: ReturnType<typeof invokeChecker>) {
  assert.equal(result.signal, null); assert.equal(result.status, 0, result.stderr);
  const r = JSON.parse(result.stdout);
  assert.equal(r.ok,true); assert.deepEqual(r.arms,['B0','B1','B2','V2']);
  assert.ok(r.records > 0); assert.equal(r.labelSource,'exact-placement-ownership@1');
  assert.ok(r.rederivedOutputReverifications > 0); assert.equal(r.newInferenceCalls,0);
}

test('report-only-cli', async t => {
  // Missing authorized real artifacts is a failure, never a silently skipped positive arm.
  const before = await snapshotTree(sealedV2);
  const dir = await mkdtemp(resolve(tmpdir(),'cascade-v2-cli-'));
  try {
    const home = resolve(dir,'home'); await mkdir(home,{mode:0o700});
    const defaultRoot = resolve(home,'.local/share/wesep-cascade-private/cascade-v2-e2e-20270101-v2');
    await mkdir(resolve(defaultRoot,'..'),{recursive:true,mode:0o700}); await privateCopy(sealedV2,defaultRoot);
    const report = resolve(dir,'report.json'); await writeFile(report,await readFile(publicV2),{mode:0o600});
    await t.test('default-root-in-isolated-HOME', () => positive(invokeChecker(['--report',report],home)));
    await rm(defaultRoot,{recursive:true});
    const override = resolve(dir,'override'); await privateCopy(sealedV2,override);
    await t.test('WESEP_CASCADE_V2_PRIVATE-override-with-absent-default', () => positive(invokeChecker(['--report',report],home,override)));
    await t.test('explicit-private-beats-invalid-environment', () => positive(invokeChecker(['--report',report,'--private',override],home,resolve(dir,'missing'))));
    const invalids: [string,string[],string|undefined,RegExp][] = [
      ['missing-report',['--private',override],undefined,/CAUSE=cascade-v2-arguments/],
      ['explicit-empty-private',['--report',report,'--private',''],override,/CAUSE=cascade-v2-private-root/],
      ['empty-environment',['--report',report],'',/CAUSE=cascade-v2-private-root/],
      ['missing-private',['--report',report],resolve(dir,'missing'),/CAUSE=activity-rebuild-missing/],
    ];
    const malformed = resolve(dir,'malformed'); await mkdir(malformed,{mode:0o700});
    await writeFile(resolve(malformed,'invocation.json'),'null\n',{mode:0o600});
    invalids.push(['malformed-private',['--report',report],malformed,/CAUSE=cascade-v2-check-input/]);
    const permissions = resolve(dir,'permissions'); await privateCopy(sealedV2,permissions); await chmod(permissions,0o755);
    invalids.push(['permission-error-private',['--report',report],permissions,/CAUSE=.*private/]);
    for (const [name,args,env,cause] of invalids) await t.test(name, () => {
      const r = invokeChecker(args,home,env); assert.equal(r.signal,null); assert.equal(r.status,1); assert.match(r.stderr,cause);
      t.diagnostic(`${name}: exit=${r.status} ${r.stderr.trim()}`);
    });
    assert.equal(await readFile(report,'utf8'),await readFile(publicV2,'utf8'),'CLI checks do not write the report');
  } finally { await rm(dir,{recursive:true,force:true}); }
  assert.deepEqual(await snapshotTree(sealedV2),before,'sealed inference bytes unchanged');
});

test('real-private-three-negative-controls', async t => {
  const before = await snapshotTree(sealedV2), canonical = new URL('../evidence/cascade/real-cascade-evaluation.json',import.meta.url);
  const canonicalBefore = hashBytes(await readFile(canonical));
  for (const mutation of ['VAD-labels','unknown-replay','eval-tuning']) await t.test(mutation, async () => {
    const dir = await mkdtemp(resolve(tmpdir(),'cascade-v2-three-'));
    try {
      const dest = resolve(dir,'cache'); await privateCopy(sealedV2,dest);
      const reportPath = resolve(dir,'report.json'); const report = JSON.parse(await readFile(publicV2,'utf8'));
      await writeFile(reportPath,JSON.stringify(report)+'\n',{mode:0o600});
      positive(invokeChecker(['--report',reportPath,'--private',dest],dir));
      const invocation = JSON.parse(await readFile(resolve(dest,'invocation.json'),'utf8'));
      if (mutation === 'VAD-labels') {
        const manifest = JSON.parse(await readFile(invocation.options.manifestPath,'utf8')); manifest.labelSource = 'vad';
        const bytes = JSON.stringify(manifest)+'\n'; invocation.options.manifestPath = resolve(dest,'forged-manifest.json');
        await writeFile(invocation.options.manifestPath,bytes,{mode:0o600});
        invocation.bindings.manifestSha256 = hashBytes(bytes); report.stable.bindings.manifestSha256 = hashBytes(bytes);
      } else if (mutation === 'unknown-replay') {
        const outputs = JSON.parse(await readFile(resolve(dest,'outputs.json'),'utf8'));
        const route = outputs.receipts.flatMap((r: {routes: {state:string}[]}) => r.routes).find((r: {state:string}) => r.state === 'unknown');
        assert.ok(route,'real unknown route must be mutated'); route.output = 'input'; route.replay = true;
        const bytes = JSON.stringify(outputs)+'\n'; await writeFile(resolve(dest,'outputs.json'),bytes,{mode:0o600});
        report.stable.bindings.outputsSha256 = hashBytes(bytes);
      } else {
        const scoring = resolve(dir,'scoring'); await privateCopy(invocation.options.scoringPrivate,scoring);
        // Also verify the unchanged copied scoring stage before its receipt is
        // mutated. The V2 producer invocation is sealed byte-for-byte, so moving
        // its locator alone cannot be a successful full-CLI counterfactual.
        const env: NodeJS.ProcessEnv = {...process.env,HOME:dir};
        delete env.WESEP_SCORING_PRIVATE; delete env.WESEP_CASCADE_V2_PRIVATE;
        const control = spawnSync(process.execPath,[new URL('../tools/experiments/cascade/check-decision-scoring.mjs',import.meta.url).pathname,
          '--report',new URL('../evidence/cascade/decision-scoring.json',import.meta.url).pathname,'--private',scoring],{encoding:'utf8',timeout:120000,env});
        assert.equal(control.signal,null); assert.equal(control.status,0,control.stderr);
        const verified = JSON.parse(control.stdout); assert.equal(verified.ok,true); assert.ok(verified.recomputedPoints > 0); assert.ok(verified.recomputedSelections > 0);
        t.diagnostic(`eval-tuning copied-scoring positive=0 points=${verified.recomputedPoints} selections=${verified.recomputedSelections}`);
        invocation.options.scoringPrivate = scoring;
        const receiptPath = resolve(scoring,'receipt.json'); const receipt = JSON.parse(await readFile(receiptPath,'utf8'));
        receipt.tunedOn = 'heldout'; receipt.events = ['calibration-only-selected','config-frozen','heldout-scored-once','evaluation-reserved'];
        await writeFile(receiptPath,JSON.stringify(receipt)+'\n',{mode:0o600});
      }
      await writeFile(resolve(dest,'invocation.json'),JSON.stringify(invocation)+'\n',{mode:0o600});
      report.stableSha256 = digest(report.stable);
      await writeFile(reportPath,JSON.stringify(report)+'\n',{mode:0o600});
      const r = invokeChecker(['--report',reportPath,'--private',dest],dir);
      assert.equal(r.signal,null); assert.equal(r.status,1);
      assert.match(r.stderr,mutation === 'VAD-labels' ? /CAUSE=cascade-v2-label-source/ : mutation === 'unknown-replay' ? /CAUSE=cascade-v2-unknown-replay/ : /CAUSE=scoring-order/);
      t.diagnostic(`${mutation}: positive=0 mutated=${r.status} ${r.stderr.trim()}`);
    } finally { await rm(dir,{recursive:true,force:true}); }
  });
  assert.deepEqual(await snapshotTree(sealedV2),before); assert.equal(hashBytes(await readFile(canonical)),canonicalBefore);
});

test('reader-derivation rejects rebound bindings, PCM, policy and provenance tampering', async t => {
  const before = await snapshotTree(sealedV2);
  for (const mutation of ['reader-binding','producer-code','output-PCM','policy']) await t.test(mutation, async () => {
    const dir = await mkdtemp(resolve(tmpdir(),'cascade-v2-tamper-'));
    try {
      const dest = resolve(dir,'cache'); await privateCopy(sealedV2,dest);
      const report = JSON.parse(await readFile(publicV2,'utf8')), reportPath = resolve(dir,'report.json');
      const invocation = JSON.parse(await readFile(resolve(dest,'invocation.json'),'utf8'));
      if (mutation === 'reader-binding') report.reader.implementation['tools/experiments/cascade/check-cascade-v2.mjs'] = '0'.repeat(64);
      if (mutation === 'producer-code') invocation.bindings.implementation['src/extractor.ts'] = '0'.repeat(64);
      if (mutation === 'policy') invocation.policy.toleranceSeconds = 99;
      if (mutation === 'output-PCM') {
        const outputs = JSON.parse(await readFile(resolve(dest,'outputs.json'),'utf8')), receipt = outputs.receipts[0];
        const path = resolve(dest,receipt.file), bytes = await readFile(path); bytes[bytes.length-1] = bytes.at(-1)! ^ 1;
        await writeFile(path,bytes,{mode:0o600}); receipt.outputSha256 = hashBytes(bytes);
        const raw = JSON.stringify(outputs)+'\n'; await writeFile(resolve(dest,'outputs.json'),raw,{mode:0o600});
        report.stable.bindings.outputsSha256 = hashBytes(raw); report.stableSha256 = digest(report.stable);
      }
      await writeFile(resolve(dest,'invocation.json'),JSON.stringify(invocation)+'\n',{mode:0o600});
      await writeFile(reportPath,JSON.stringify(report)+'\n',{mode:0o600});
      const r = invokeChecker(['--report',reportPath,'--private',dest],dir);
      assert.equal(r.signal,null); assert.equal(r.status,1);
      const causes: Record<string,RegExp> = {'reader-binding':/CAUSE=cascade-v2-reader-binding/,'producer-code':/CAUSE=cascade-v2-implementation-drift/,
        'output-PCM':/CAUSE=cascade-v2-output-route-reverify/,'policy':/CAUSE=cascade-v2-policy/};
      assert.match(r.stderr,causes[mutation]!); t.diagnostic(`${mutation}: exit=${r.status} ${r.stderr.trim()}`);
    } finally { await rm(dir,{recursive:true,force:true}); }
  });
  assert.deepEqual(await snapshotTree(sealedV2),before);
});

test('CLI fails closed on absent/malformed inputs and does not publish a report', async () => {
  const dir = await mkdtemp(resolve(tmpdir(), 'cascade-v2-test-'));
  try {
    const report = resolve(dir, 'report.json');
    await writeFile(report, '{}\n');
    const cli = new URL('../tools/experiments/cascade/check-cascade-v2.mjs', import.meta.url).pathname;
    const p = spawnSync(process.execPath, [cli, '--report', report, '--private', dir], { encoding: 'utf8' });
    assert.notEqual(p.status, 0); assert.match(p.stderr, /CAUSE=/);
    assert.equal(await readFile(report, 'utf8'), '{}\n');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
