import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, cp, access } from 'node:fs/promises';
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
      const report = await read('cached-report.json'), invocation = await read('invocation.json'), outputs = await read('outputs.json');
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
