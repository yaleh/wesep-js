import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, writeFile, rm, copyFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const root = fileURLToPath(new URL('../', import.meta.url));
const runner = join(root, 'tools/experiments/continuous/run-oracle-routing.mjs');
const load = (): Promise<any> => import(runner);
const configured = !!(process.env.WESEP_APPROVED_PILOT_SPEC && process.env.WESEP_CONTINUOUS_MANIFEST && process.env.WESEP_MODEL_DIR);
const options = () => ({ profile: 'exploratory-pilot', specPath: process.env.WESEP_APPROVED_PILOT_SPEC,
  manifestPath: process.env.WESEP_CONTINUOUS_MANIFEST, modelDir: process.env.WESEP_MODEL_DIR });
const cause = (name: string) => (e: any) => e.causeCode === name;
const childEnv = { ...process.env }; delete childEnv.NODE_TEST_CONTEXT;
const label = { target: [[0, .02], [.04, .06]], nonTarget: [[.02, .06]], unknown: [], reliableFrameTruth: false,
  assumptionBased: true, activityProvenance: { version: 'pilot-energy-ownership@1', precisionSeconds: .02 }, identityProvenance: 'fixed-selection-ownership' };
const tone = (n = 1280) => Float32Array.from({ length: n }, (_, i) => .1 * Math.sin(i * .1));

test('oracle-routing-red-first: three distinct arms and explicit immutable timeline lock', async () => {
  const source = await readFile(runner, 'utf8').catch(() => '');
  assert.match(source, /export const ARMS/, 'three-arm oracle routing mechanism must exist before acceptance');
  const m = await load();
  assert.deepEqual(m.ARMS, ['vad-wesep', 'target-gate-wesep', 'overlap-only-wesep']);
  assert.equal(m.LOCK.frameSamples, 320); assert.equal(m.LOCK.blockSamples, 32000);
  assert.equal(Object.isFrozen(m.LOCK), true);
});

test('three-arms-fixed-timeline', async () => {
  const m = await load(), input = tone(); let calls = 0;
  const infer = async (v: Float32Array) => { calls++; return Float32Array.from(v, n => n * .5); };
  for (const arm of m.ARMS) {
    const result = await m.routeRecord({ input, label, arm, infer });
    assert.equal(result.output.length, input.length); assert.ok(result.modelCalls > 0);
    if (arm === 'overlap-only-wesep') {
      for (let i = 0; i < 320; i++) assert.equal(result.output[i], input[i]);
      for (let i = 320; i < 640; i++) assert.equal(result.output[i], 0);
      for (let i = 960; i < input.length; i++) assert.equal(result.output[i], 0);
      assert.equal(result.invariants.soloExact, true); assert.equal(result.invariants.nonTargetZero, true);
    }
  }
  assert.equal(calls, 3);
  await assert.rejects(m.routeRecord({ input, label, arm: m.ARMS[0], infer: async () => { throw Error('private model failure'); } }), cause('oracle-model-inference'));
  await assert.rejects(m.routeRecord({ input, label, arm: m.ARMS[0], infer: async () => [NaN] }), cause('oracle-model-output'));
});

test('executed-block-duty-not-mask-coverage', async () => {
  const m = await load(), input = tone(32000), truth = { ...label, target: [[0,.02]], nonTarget: [] };
  const infer = async (v: Float32Array) => Float32Array.from(v, n => n * .5);
  for (const arm of m.ARMS.slice(0,2)) {
    const result = await m.routeRecord({ input, label: truth, arm, infer });
    assert.equal(result.modelCalls, 1); assert.equal(result.validModelSamples, 32000);
    const row = m.scoreRecord({ input, label: truth, result, scene: 'P0', family: 'natural', stems: null });
    const summary = m.summarizeRows([row]); assert.equal(summary.tseDutyCycle, 1);
    assert.equal(summary.routedSampleFraction, arm === 'target-gate-wesep' ? .01 : 1);
  }
  assert.doesNotMatch(await readFile(runner, 'utf8'), /extractor\.dispose\s*\(/, 'do not invent an unsupported cleanup API');
});

test('admission-negative-controls', async t => {
  const m = await load();
  await t.test('default strict profile cannot silently admit pilot; no caller registry or env bypass', async () => {
    const r = spawnSync(process.execPath, [runner, '--trust', 'invented', '--profile', 'exploratory-pilot'], { encoding: 'utf8' });
    assert.equal(r.status, 1); assert.match(r.stderr, /CAUSE=oracle-arguments/);
    await assert.rejects(m.admit({}), cause('oracle-profile-required'));
  });
  await t.test('signed legacy policy positive and negative controls remain executable', () => {
    const r = spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-reporter=tap', '--test-name-pattern=policy-positive-negative', 'test/continuous-eval-contract.test.ts'], { cwd: root, encoding: 'utf8', env: childEnv });
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /# pass 16/); assert.match(r.stdout, /# skipped 0/);
  });
  await t.test('actual approved frozen pilot and model, with truthful coarse labels', { skip: !configured }, async () => {
    const a = await m.admit(options());
    assert.equal(a.audit.pilotReady, true); assert.equal(a.audit.labelsReliable, false);
    assert.equal(a.audit.corpusSufficient, false); assert.equal(a.audit.scoringStarted, false);
    assert.equal(a.frozen.content.sourceProcessing, 'unverified');
    const dir = await mkdtemp(join(tmpdir(), 'oracle-admission-')); t.after(() => rm(dir, { recursive: true, force: true }));
    const spec = JSON.parse(await readFile(process.env.WESEP_APPROVED_PILOT_SPEC!, 'utf8'));
    spec.status = 'self-signed'; await writeFile(join(dir, 'spec.json'), JSON.stringify(spec));
    await assert.rejects(m.admit({ ...options(), specPath: join(dir, 'spec.json') }), cause('oracle-pilot-approval-digest'));
    for (const mutate of [
      (v: any) => { v.content.contractSha256 = '0'.repeat(64); },
      (v: any) => { v.content.selection[0].identityConfirmed = false; },
      (v: any) => { v.content.selection[0].split = 'heldout'; },
      (v: any) => { v.content.selection[0].sha256 = v.content.selection[1].sha256; },
      (v: any) => { v.content.reference.primary = 'source-6'; },
      (v: any) => { v.content.labels[0].reliableFrameTruth = true; },
      (v: any) => { v.content.productionCorpusSufficient = true; },
      (v: any) => { v.content.manifest[0].sha256 = '0'.repeat(64); },
    ]) {
      const value = structuredClone(a.frozen); mutate(value);
      // Detached metadata is copied so the mutation is the only intended discrepancy.
      for (const name of ['labels.json','recipe.json','selection.json','source-group.json','approval.json','contract.json','digest.sha256'])
        await copyFile(join(a.manifestDir, name), join(dir, name));
      await writeFile(join(dir, 'manifest.json'), JSON.stringify(value));
      await assert.rejects(m.admit({ ...options(), manifestPath: join(dir, 'manifest.json') }), (e: any) => /^oracle-pilot-/.test(e.causeCode));
    }
    await assert.rejects(m.admit({ ...options(), modelDir: join(dir, 'absent') }), cause('oracle-model-integrity'));
    const model = join(dir, 'model'); await mkdir(model);
    for (const name of ['metadata.json','sha256sums','LICENSE','THIRD_PARTY_NOTICES']) await copyFile(join(process.env.WESEP_MODEL_DIR!, name), join(model, name));
    await writeFile(join(model, 'model.onnx'), 'invalid model bytes');
    await assert.rejects(m.admit({ ...options(), modelDir: model }), cause('oracle-model-integrity'));
    await copyFile(join(process.env.WESEP_MODEL_DIR!, 'model.onnx'), join(model, 'model.onnx'));
    await rm(join(model, 'LICENSE'));
    await assert.rejects(m.admit({ ...options(), modelDir: model }), cause('oracle-model-integrity'));
    const fakeLicense = 'invented license'; await writeFile(join(model, 'LICENSE'), fakeLicense);
    const sums = await readFile(join(model, 'sha256sums'), 'utf8');
    await writeFile(join(model, 'sha256sums'), sums.replace(/^[a-f0-9]{64}(?=  LICENSE$)/m, createHash('sha256').update(fakeLicense).digest('hex')));
    await assert.rejects(m.admit({ ...options(), modelDir: model }), cause('oracle-model-license'));
  });
});

test('identity-boundary-source-controls', async t => {
  const m = await load(), input = tone();
  for (const bad of [{ ...label, target: [[.001, .02]] }, { ...label, target: [[0, 10]] },
    { ...label, reliableFrameTruth: true }, { ...label, identityProvenance: 'predicted-by-evaluated-sv' }])
    assert.throws(() => m.routingMasks(input, bad), cause('oracle-label-boundary'));
  const result = await m.routeRecord({ input, label, arm: 'overlap-only-wesep', infer: async (v: Float32Array) => v });
  const row = m.scoreRecord({ input, label, result, scene: 'P3', family: 'natural', stems: null });
  assert.equal(row.source.siSdriDb, null); assert.equal(row.source.retention, null); assert.equal(row.source.leakage, null);
  assert.equal(row.source.reason, 'natural-no-independent-clean-stems');
  const absent = m.scoreRecord({ input, label: { ...label, target: [] }, result, scene: 'P1', family: 'synthetic', stems: { target: new Float32Array(input.length), interferer: input } });
  assert.equal(absent.source.siSdriDb, null);
  assert.throws(() => m.assertReferenceRoles({ primary: 'source-6', sensitivity: 'source-4' }), cause('oracle-reference-role'));
  assert.deepEqual(m.assertReferenceRoles({ primary: 'source-3', sensitivity: 'source-4' }), { sameRecordingOracleUsed: false, actualEnrollmentOnly: true });
  if (configured && process.env.WESEP_ORACLE_VERIFY_AUDIO_DIR) await t.test('actual stored output frame, identity and sample invariants', async () => {
    const a = await m.admit(options());
    const privateDir = process.env.WESEP_ORACLE_VERIFY_AUDIO_DIR!;
    const receipt = JSON.parse(await readFile(join(privateDir, 'receipt.json'), 'utf8'));
    const report = JSON.parse(await readFile(join(root, 'evidence/continuous/oracle-routing-evaluation.json'), 'utf8'));
    assert.equal(receipt.stableSha256, report.stableSha256);
    const records = a.frozen.content.manifest.filter((r: any) => r.split !== 'enrollment').sort((x: any, y: any) => (x.split === 'calibration' ? 0 : 1) - (y.split === 'calibration' ? 0 : 1));
    assert.equal(receipt.outputs.length, records.length * 2 * 3 * 2);
    const { decodePcm16 } = await import(join(root, 'tools/experiments/continuous/pilot-contract.mjs'));
    for (const output of receipt.outputs) {
      const bytes = await readFile(join(privateDir, output.name));
      assert.equal(createHash('sha256').update(bytes).digest('hex'), output.outputSha256);
      const r = records[output.recordOrdinal], input = Float32Array.from(decodePcm16(await readFile(join(a.frozen.locations.assetRoot, r.asset))));
      assert.equal(bytes.length, input.length * 4);
      if (r.family === 'natural') for (const metric of ['siSdriDb','retention','leakage']) assert.equal(output.source[metric], null);
      const truth = a.frozen.content.labels.find((v: any) => v.recordId === r.id);
      if (!truth.target.length) assert.equal(output.source.siSdriDb, null);
      if (output.arm === 'overlap-only-wesep') {
        const masks = m.routingMasks(input, truth);
        for (let i = 0; i < input.length; i++) {
          if (masks.solo[i]) assert.equal(bytes.readFloatLE(4 * i), input[i]);
          if (!masks.target[i]) assert.equal(bytes.readFloatLE(4 * i), 0);
        }
      }
    }
  });
});

test('pilot-p95-and-budget', async () => {
  const m = await load();
  const points = Array(19).fill(0).concat([10]);
  const row = m.summarizeRows([{ metrics: { support: { listeningSeconds: 20, targetSeconds: 10, targetKeptSeconds: 10, p0TargetSeconds: 10, p0TargetKeptSeconds: 10, p3TargetSeconds: 0, p3TargetKeptSeconds: 0, nonTargetExclusiveActiveSeconds: 2, falseKeepSeconds: 0, unknownSeconds: 1 }, counts: { falseKeepEvents: 0 } }, onsetCuts: points, offsetCuts: points, wrongPerson: [], modelSamples: 16000 }]);
  assert.equal(row.p95OnsetCutSeconds, 0); assert.equal(row.p95OffsetCutSeconds, 0);
  assert.equal(row.targetDurationRecallP3, null); assert.equal(row.unknownSeconds, 1);
  const d = m.budgetDecision({ ...row, targetDurationRecallP3: .9 });
  assert.equal(d.items.length, 7); assert.equal(d.decision, 'pilot_go');
  assert.equal(m.budgetDecision({ ...row, targetDurationRecallP3: .5 }).decision, 'no_go');
  assert.equal(m.budgetDecision(row).decision, 'not_evaluable');
  if (configured && process.env.WESEP_ORACLE_VERIFY_AUDIO_DIR) {
    const receipt = JSON.parse(await readFile(join(process.env.WESEP_ORACLE_VERIFY_AUDIO_DIR, 'receipt.json'), 'utf8'));
    const report = JSON.parse(await readFile(join(root, 'evidence/continuous/oracle-routing-evaluation.json'), 'utf8'));
    const { quantileNearestRank } = await import(join(root, 'tools/experiments/continuous/pilot-metrics.mjs'));
    for (const group of report.groups.filter((g: any) => g.scene === 'all')) {
      const records = receipt.outputs.filter((v: any) => v.repeat === 0 && v.arm === group.arm && v.referenceRole === group.referenceRole && v.split === group.split);
      assert.equal(group.summary.p95OnsetCutSeconds, quantileNearestRank(records.flatMap((r: any) => r.onsetCuts)));
      assert.equal(group.summary.p95OffsetCutSeconds, quantileNearestRank(records.flatMap((r: any) => r.offsetCuts)));
      assert.deepEqual(m.budgetDecision(group.summary), group.budget);
    }
  }
});

test('real-run-reproducibility', { skip: !configured || !process.env.WESEP_ORACLE_REAL_RUN, timeout: 1_800_000 }, async () => {
  const m = await load();
  const audioDir = process.env.WESEP_PRIVATE_AUDIO_DIR!;
  assert.ok(audioDir, 'explicit durable private destination required');
  const result = await m.runExperiment({ ...options(), audioDir });
  assert.equal(result.report.experimentStatus, 'complete'); assert.equal(result.report.reproducibility.allArmsIdentical, true);
  assert.equal(result.report.reproducibility.baselineDoubleRun, true);
  const admitted = await m.admit(options());
  const evaluatedRecords = admitted.frozen.content.manifest.filter((r: any) => r.split !== 'enrollment').length;
  assert.equal(result.report.outputs.length, evaluatedRecords * 2 * 3); assert.equal(result.report.groups.length > 0, true);
  m.assertPublicReport(result.report);
  const committed = JSON.parse(await readFile(join(root, 'evidence/continuous/oracle-routing-evaluation.json'), 'utf8'));
  assert.equal(result.report.stableSha256, committed.stableSha256, 'actual fresh inference must match recorded stable evidence');
});

test('scope-and-privacy', async () => {
  const m = await load();
  const result = await m.checkScope(root); assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal((await m.checkScope(root, [{ path: 'src/forbidden.ts', bytes: 'x' }])).ok, false);
  assert.equal((await m.checkScope(root, [{ path: 'evidence/continuous/leak.wav', bytes: 'RIFF' }])).ok, false);
  assert.equal((await m.checkScope(root, [{ path: 'evidence/continuous/oracle-routing-evaluation.json', bytes: '{"labels":[[1,2]],"embedding":[1]}' }])).ok, false);
  const common = spawnSync('git', ['-C',root,'rev-parse','--path-format=absolute','--git-common-dir'], { encoding:'utf8' });
  assert.equal(common.status,0);
  await assert.rejects(m.privateDestination(join(dirname(common.stdout.trim()),'evidence','private-forbidden-run')), cause('oracle-private-output-in-repo'));
  await assert.rejects(m.privateDestination(join(root,'evidence','private-forbidden-run')), cause('oracle-private-output-in-repo'));
  const source = await readFile(runner, 'utf8'); assert.doesNotMatch(source, /fetch\(|https\.request|http\.request/);
  const raw = await readFile(join(root, 'evidence/continuous/oracle-routing-evaluation.json'), 'utf8').catch(() => '');
  if (raw) {
    const report = JSON.parse(raw); m.assertPublicReport(report);
    assert.match(report.scope, /not a deployable detector/);
    assert.throws(() => m.assertPublicReport({ ...report, embedding: [1, 2] }));
    assert.throws(() => m.assertPublicReport({ ...report, outputs: [{ ...report.outputs[0], transcript: 'PRIVATE_SENTINEL' }] }));
    const { canonicalJson } = await import(join(root, 'tools/experiments/continuous/check-policy-lock.mjs'));
    const digest = (v: any) => createHash('sha256').update(canonicalJson(v)).digest('hex');
    for (const key of ['selection','scope','decisionScope','ciReason']) {
      const bad = structuredClone(report);
      (key === 'selection' ? bad.lock : bad)[key] = { labels: [[1,2]], transcript: 'PRIVATE_SENTINEL' };
      bad.lockSha256 = digest(bad.lock); const { stableSha256: _, ...body } = bad; bad.stableSha256 = digest(body);
      assert.throws(() => m.assertPublicReport(bad), cause('oracle-public-payload'));
      assert.equal((await m.checkScope(root, [{ path:'evidence/continuous/oracle-routing-evaluation.json', bytes:JSON.stringify(bad) }])).ok,false);
    }
  }
});
