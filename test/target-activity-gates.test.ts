import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const runnerUrl = new URL('../tools/experiments/continuous/run-activity-gates.mjs', import.meta.url);
const runner = () => import(runnerUrl.href);
const cli = (args: string[], env = process.env) => spawnSync(process.execPath, [fileURLToPath(runnerUrl), ...args], { cwd: root, encoding: 'utf8', env });
const realArgs = () => ['--profile', 'exploratory-pilot', '--pilot-contract', process.env.WESEP_APPROVED_PILOT_SPEC!, '--manifest', process.env.WESEP_CONTINUOUS_MANIFEST!, '--models', process.env.WESEP_CONTINUOUS_MODELS!];
const real = Boolean(process.env.WESEP_APPROVED_PILOT_SPEC && process.env.WESEP_CONTINUOUS_MANIFEST && process.env.WESEP_CONTINUOUS_MODELS);

const policyUrl = new URL('../tools/experiments/continuous/activity-policy.mjs', import.meta.url);
const policy = () => import(policyUrl.href);
const checkerUrl = new URL('../tools/experiments/continuous/check-activity-gates.mjs', import.meta.url);

test('admission-negative-controls: substantive checker exists and refuses refusal-only reports', async () => {
  const source = await readFile(checkerUrl, 'utf8').catch(() => '');
  assert.match(source, /export async function checkActivityGates/, 'checker must verify actual three-arm inference and locked evaluation, not just refusal');
  const { checkActivityGates } = await import(checkerUrl.href);
  const dir = await mkdtemp(join(tmpdir(), 'activity-refusal-'));
  try {
    const path = join(dir, 'refusal.json'); await writeFile(path, JSON.stringify((await runner()).refusalReport('activity-model')));
    await assert.rejects(() => checkActivityGates({ reportPath: path }), /CAUSE=activity-report-incomplete/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('window-hysteresis-hangover-multireference-cache: activity policy exists', async () => {
  const source = await readFile(policyUrl, 'utf8').catch(() => '');
  assert.match(source, /export function gateWindows/, 'short-window gate must implement hysteresis and hangover');
  assert.equal(typeof (await policy()).BoundedCache, 'function');
  const { gateWindows, referenceScore, BoundedCache, diarize } = await policy();
  const windows = [0.6, 0.48, 0.1, null, 0.6].map((score, i) => ({ start: i / 10, end: (i + 1) / 10, vad: true, score }));
  const result = gateWindows(windows, { threshold: .5, hysteresis: .05, hangoverSeconds: .1 }, .5);
  assert.deepEqual(result.kept, [[0, .3], [.4, .5]]);
  assert.deepEqual(result.unknown, [[.3, .4]]);
  const coarse = gateWindows([{ start: 0, end: .5, vad: true, score: .8 }, { start: .5, end: 1, vad: true, score: .1 }], { threshold: .5, hysteresis: 0, hangoverSeconds: .2 }, 1);
  assert.deepEqual(coarse.kept, [[0, .7]], 'hangover clips at its deadline even inside a longer window');
  assert.equal(referenceScore([0, 1], [[1, 0], [0, 1]]), 1);
  assert.equal(referenceScore([0, 0], [[1, 0]]), null);
  assert.throws(() => gateWindows([{ ...windows[0], score: NaN }], { threshold: .5, hysteresis: 0, hangoverSeconds: 0 }, 1));
  const cache = new BoundedCache(2); let calls = 0;
  for (const key of ['a', 'b', 'a', 'c']) cache.get(key, () => ++calls);
  assert.equal(calls, 3); assert.equal(cache.hits, 1); assert.equal(cache.values.size, 2); assert.equal(cache.values.has('b'), false);
  const clustered = diarize([{ vad: true, embedding: [1, 0] }, { vad: true, embedding: [0, 1] }, { vad: false, embedding: null }], [[1, 0]]);
  assert.deepEqual(clustered.map((x: any) => x.score), [1, 0, null]);
});

test('admission-negative-controls: strict default cannot be bypassed by pilot environment', async () => {
  const result = cli(['--manifest', 'absent', '--models', 'absent', '--private-out', 'absent'], { ...process.env, WESEP_APPROVE_ALL: '1' });
  assert.equal(result.status, 1); assert.match(result.stderr, /CAUSE=policy-/);
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
  const legacy = spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-name-pattern=corpus-negative-controls|policy-and-privacy', join(root, 'test/continuous-corpus.test.ts')], { cwd: root, encoding: 'utf8', env });
  assert.equal(legacy.status, 0, legacy.stdout + legacy.stderr);
  assert.match(legacy.stdout, /positive: signed fixture policy/);
  assert.match(legacy.stdout, /pending review permits private draft only/);
});

test('admission-negative-controls: actual pilot runner accepts approved frozen input and fails before scoring', { skip: !real }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'activity-admission-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const args = [...realArgs(), '--private-out', join(dir, 'never-scored'), '--admission-only'];
  const { admitPilotInputs, inspectModels } = await runner();
  const corpus = await admitPilotInputs({ specPath: process.env.WESEP_APPROVED_PILOT_SPEC, manifestPath: process.env.WESEP_CONTINUOUS_MANIFEST });
  assert.equal(corpus.audit.pilotReady, true); assert.equal(corpus.audit.status, 'frozen-pilot');
  assert.equal(corpus.frozen.content.labels.every((l: any) => l.assumptionBased && !l.reliableFrameTruth), true);
  const positive = cli(args); assert.equal(positive.status, 1, positive.stderr);
  // Corpus acceptance is NOT full admission: missing weight licenses remain a hard stop.
  const admitted = JSON.parse(positive.stdout); assert.equal(admitted.scoringStarted, false); assert.equal(admitted.corpusAdmitted, true);
  assert.equal(admitted.admitted, false); assert.equal(admitted.cause, 'activity-model-license-missing');
  const modelAdmission = await inspectModels(process.env.WESEP_CONTINUOUS_MODELS);
  assert.deepEqual(modelAdmission.admitted, ['vad'], 'original Silero grant admits independent baseline');
  assert.deepEqual(modelAdmission.blocked, [{ model: 'sv', cause: 'activity-model-license-missing', affectedArms: ['sv', 'diarization'] }]);
  const refuse = (result: ReturnType<typeof cli>, cause: string) => {
    assert.equal(result.status, 1, result.stdout + result.stderr); assert.match(result.stderr, new RegExp('CAUSE=' + cause + '\\b'));
    assert.equal(JSON.parse(result.stdout).scoringStarted, false);
  };
  const spec = JSON.parse(await readFile(process.env.WESEP_APPROVED_PILOT_SPEC!, 'utf8'));
  for (const [name, mutate] of [
    ['wrong-approval', (v: any) => { v.contract.version = 'fake'; }],
    ['self-signed-registry', (v: any) => { v.registry = { publicKey: 'caller', signature: 'fake' }; }],
    ['fake-human-signature', (v: any) => { v.approval.humanSignature = 'fabricated'; }],
  ] as const) await t.test(name, async () => {
    const v = structuredClone(spec); mutate(v); const p = join(dir, name + '.json'); await writeFile(p, JSON.stringify(v));
    const a = [...args]; a[a.indexOf('--pilot-contract') + 1] = p; refuse(cli(a), 'pilot-approval-digest');
  });
  const manifest = JSON.parse(await readFile(process.env.WESEP_CONTINUOUS_MANIFEST!, 'utf8'));
  for (const [name, cause, mutate] of [
    ['production-claim', 'pilot-production-claim', (v: any) => { v.content.productionLabelsReliable = true; }],
    ['identity-missing', 'pilot-identity', (v: any) => { v.content.selection[0].identityConfirmed = false; }],
    ['same-hash', 'pilot-split-leakage', (v: any) => { v.content.selection[0].sha256 = v.content.selection[2].sha256; }],
    ['ancestor', 'pilot-split-leakage', (v: any) => { v.content.selection[0].ancestor = v.content.selection[2].ancestor; }],
    ['selection', 'pilot-selection-drift', (v: any) => { v.content.selection[0].range[1]--; }],
    ['contract', 'pilot-content-drift', (v: any) => { v.content.contractSha256 = '0'.repeat(64); }],
    ['sv-truth', 'pilot-label-scope', (v: any) => { v.content.labels[0].identityProvenance = 'evaluated-sv'; }],
  ] as const) await t.test(name, async () => {
    const v = structuredClone(manifest); mutate(v); const p = join(dir, name + '.json'); await writeFile(p, JSON.stringify(v));
    const a = [...args]; a[a.indexOf('--manifest') + 1] = p; refuse(cli(a), cause);
  });
  const models = JSON.parse(await readFile(process.env.WESEP_CONTINUOUS_MODELS!, 'utf8'));
  for (const [name, mutate] of [
    ['model-sha', (v: any) => { v.sv.sha256 = '0'.repeat(64); }],
    ['model-missing', (v: any) => { delete v.vad; }],
    ['license-substitution', (v: any) => { v.sv.license = { status: 'approved', path: join(dir, 'runtime-LICENSE'), name: 'Apache-2.0' }; }],
    ['english-only', (v: any) => { v.sv.languages = ['en']; }],
  ] as const) await t.test(name, async () => {
    const v = structuredClone(models); mutate(v); const p = join(dir, name + '.json'); await writeFile(p, JSON.stringify(v));
    const a = [...args]; a[a.indexOf('--models') + 1] = p; refuse(cli(a), name === 'license-substitution' ? 'activity-model-license-unverified' : 'activity-model');
  });
  const drift = join(dir, 'drift.json'); await writeFile(drift, '{}');
  refuse(cli([...args, '--strategy', drift]), 'activity-lock-drift');
});

test('calibration-test-isolation: lock and label independence reject heldout selection and reordered access', async () => {
  const { selectPolicy, digest, assertLock, assertOrder, CONVENTIONS, scoreRecord } = await policy();
  assert.throws(() => selectPolicy({ split: 'heldout', records: [] }, { content: { manifest: [] } }), /CAUSE=activity-heldout-tuning/);
  const bindings = { selection: 'fixed' }, payload = { conventions: CONVENTIONS, referenceSelection: CONVENTIONS.reference };
  const lock = { schema: 'activity-lock@1', bindings, conventions: CONVENTIONS, payload, policySha256: digest(payload) };
  assertLock(lock, bindings);
  assert.throws(() => assertLock({ ...lock, policySha256: '0'.repeat(64) }, bindings));
  assert.throws(() => assertLock(lock, { selection: 'drift' }));
  const receipt = { lockSha256: digest(lock), finalHeldoutEvaluations: 1, tunedOn: 'calibration', referenceSelection: CONVENTIONS.reference,
    events: ['admitted', 'calibration-scored', 'policy-locked', 'heldout-lock-checked', 'heldout-scored-once'] };
  assertOrder(receipt, lock);
  for (const patch of [{ finalHeldoutEvaluations: 2 }, { tunedOn: 'heldout' }, { referenceSelection: 'heldout-best' }, { events: [...receipt.events].reverse() }, { lockSha256: 'missing' }]) assert.throws(() => assertOrder({ ...receipt, ...patch }, lock));
  assert.throws(() => scoreRecord({ durationSamples: 16000 }, { identityProvenance: 'evaluated-sv' }, { kept: [], unknown: [] }, .5));
});

test('pilot-p95-and-budget: full misses count, p95 differs from mean and cumulative; approved budgets only', async () => {
  const { scoreRecord, budgetReadings } = await policy();
  const { LABEL_CONVENTIONS } = await import(new URL('../tools/experiments/continuous/pilot-contract.mjs', import.meta.url).href);
  const label = { target: [[0, 1], [2, 3], [4, 5], [6, 7]], nonTarget: [[8, 9]], unknown: [], identityProvenance: 'fixed-selection-ownership', reliableFrameTruth: false, assumptionBased: true, activityProvenance: LABEL_CONVENTIONS };
  const v = scoreRecord({ id: 'x', scene: 'P0', durationSamples: 160000 }, label, { kept: [[0, 1], [2, 3], [4, 5], [8, 9]], unknown: [] }, .5);
  assert.equal(v.metrics.p95OnsetCutSeconds, 1); assert.equal(v.onsetCuts.reduce((a: number, b: number) => a + b) / 4, .25);
  assert.equal(v.metrics.wrongPersonEvents.length, 1); assert.equal(v.metrics.wrongPersonEvents[0].severity, 'severe');
  assert.equal(v.metrics.targetDurationRecall, .75); assert.equal(v.siSdriDb, null);
  const budgets = { maxFalseKeepSecondsPerNonTargetActiveMinute: .5, maxFalseKeepEventsPerListeningHour: 6, minTargetDurationRecallOverall: .9, minTargetOnlyP0DurationRecall: .95, minOverlapP3DurationRecall: .85, maxOnsetCutP95Seconds: .25, maxOffsetCutP95Seconds: .3 };
  assert.equal(budgetReadings(v.metrics, budgets).length, 7);
  assert.equal(budgetReadings(v.metrics, budgets).find((x: any) => x.metric === 'targetDurationRecallP3').passed, null);
});

test('pilot-p95-and-budget: severe cases share inclusive event-merge arithmetic', async () => {
  const { scoreRecord } = await policy();
  const { LABEL_CONVENTIONS } = await import(new URL('../tools/experiments/continuous/pilot-contract.mjs', import.meta.url).href);
  const label = { target: [], nonTarget: [[0, .6], [.8, 1]], unknown: [], identityProvenance: 'fixed-selection-ownership', reliableFrameTruth: false, assumptionBased: true, activityProvenance: LABEL_CONVENTIONS };
  const { metrics } = scoreRecord({ id: 'boundary', scene: 'P1', durationSamples: 16000 }, label, { kept: [[0, 1]], unknown: [] }, .5);
  assert.equal(metrics.counts.falseKeepEvents, 1);
  assert.equal(metrics.wrongPersonEvents.length, 1, 'severe cases must use the same inclusive endpoint addition as pilot events');
  assert.ok(Math.abs(metrics.wrongPersonEvents[0].falseKeepSeconds - .8) < 1e-12);
});

test('scope-and-privacy: unknown nested keys cannot carry private label intervals', async () => {
  const { assertPublicReport } = await runner();
  const report = JSON.parse(await readFile(new URL('../evidence/continuous/activity-gate-evaluation.json', import.meta.url), 'utf8'));
  assertPublicReport(report);
  for (const location of [
    (v: any) => v.partial,
    (v: any) => v.partial.result,
    (v: any) => v.partial.result.overall['vad-all'].metrics,
    (v: any) => v.partial.result.overall['vad-all'].metrics.support,
    (v: any) => v.partial.result.overall['vad-all'].metrics.wrongPersonEvents[0],
    (v: any) => v.partial.support.bySplit.heldout,
    (v: any) => v.assets.sv,
  ]) {
    const bad = structuredClone(report);
    location(bad).labels = [{ target: [[0, 1]], nonTarget: [[1, 2]], unknown: [] }];
    assert.throws(() => assertPublicReport(bad), /CAUSE=activity-public-payload/, 'closed nested schema rejects arbitrary label-bearing keys');
  }
});

test('calibration-test-isolation|pilot-p95-and-budget: partial baseline is not complete three-arm evaluation', { skip: !real || !process.env.WESEP_PRIVATE_RESULTS }, async () => {
  const { checkActivityGates } = await import(checkerUrl.href);
  const reportPath = fileURLToPath(new URL('../evidence/continuous/activity-gate-evaluation.json', import.meta.url));
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  assert.equal(report.experimentStatus, 'not_evaluable'); assert.equal(report.finalHeldoutEvaluations, 0);
  assert.deepEqual(report.executedArms, ['vad-all']); assert.equal(report.deploymentGo, false);
  assert.equal(report.partial.requiredExperimentComplete, false);
  assert.equal(report.partial.baselineHeldoutEvaluations, 1); assert.equal(report.partial.svCalls, 0);
  await assert.rejects(() => checkActivityGates({ reportPath, privateOut: process.env.WESEP_PRIVATE_RESULTS }), /CAUSE=activity-report-incomplete/);
  const result = cli([...realArgs(), '--private-out', process.env.WESEP_PRIVATE_RESULTS!]);
  assert.equal(result.status, 1); assert.match(result.stderr, /CAUSE=activity-run-exists/, 'persistent reservation refuses rerunning heldout');
  // AC2–AC5 remain unfulfilled: partial independent execution is not the required three-arm run.
});

test('admission-negative-controls: runtime startup failure is bounded and does not fabricate outputs', async () => {
  const { inferStage } = await runner();
  const enrollment = ['source-3', 'source-4'].map(id => ({ id: `source-window-${id}`, asset: 'absent.wav' }));
  assert.throws(() => inferStage({ frozen: { content: { manifest: enrollment }, locations: { assetRoot: root } },
    models: { python: '/nonexistent-activity-python' }, split: 'calibration', widths: [.5] }), /local inference failed/);
});

test('scope-and-privacy: private output rejects this and every linked repository root', async () => {
  const { privateDirectory } = await runner();
  const trees = spawnSync('git', ['worktree', 'list', '--porcelain', '-z'], { cwd: root, encoding: 'utf8' });
  assert.equal(trees.status, 0);
  for (const item of trees.stdout.split('\0').filter(s => s.startsWith('worktree '))) {
    await assert.rejects(() => privateDirectory(item.slice(9)), /CAUSE=activity-private-output-in-repo/);
  }
});

test('scope-and-privacy: strict public schema rejects raw payload injection and no network/production delta', async () => {
  const { assertPublicReport } = await runner();
  const reportPath = new URL('../evidence/continuous/activity-gate-evaluation.json', import.meta.url);
  let report: any; try { report = JSON.parse(await readFile(reportPath, 'utf8')); } catch { return assert.fail('actual aggregate report must exist'); }
  assertPublicReport(report);
  for (const patch of [{ frameScores: [1] }, { audio: 'raw' }, { embedding: [1] }, { transcript: 'private' }, { privatePath: '/private' }]) assert.throws(() => assertPublicReport({ ...report, ...patch }));
  assert.throws(() => assertPublicReport({ ...report, limitations: [...report.limitations, '/private/secret'] }));
  // Public grant URLs are provenance data, not network calls; inference stays offline.
  for (const file of [policyUrl, runnerUrl, checkerUrl]) assert.doesNotMatch(await readFile(file, 'utf8'), /\bfetch\s*\(|\bdownload\s*\(|\bsocket\s*\(|\b(?:curl|wget)\s/);
  const changed = spawnSync('git', ['diff', '--name-only', 'develop...HEAD'], { cwd: root, encoding: 'utf8' });
  assert.equal(changed.status, 0); assert.equal(changed.stdout.split('\n').filter((s: string) => /^(src\/|package(?:-lock)?\.json)/.test(s)).length, 0);
});
