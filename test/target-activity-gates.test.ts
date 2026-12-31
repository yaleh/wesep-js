import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, writeFile, mkdtemp, mkdir, rm, copyFile, unlink, chmod, link, symlink, lstat, cp } from 'node:fs/promises';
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
const publicReportPath = fileURLToPath(new URL('../evidence/continuous/activity-gate-evaluation.json', import.meta.url));
const historicalReportPath = () => process.env.WESEP_ACTIVITY_T1_REPORT || publicReportPath;
const historicalResults = () => process.env.WESEP_ACTIVITY_T1_RESULTS || process.env.WESEP_PRIVATE_RESULTS!;

test('evidence-root-binding: synthetic locator lifecycle and CLI permission controls need no private host data', async t => {
  const binding = await import(new URL('../tools/experiments/continuous/activity-evidence-root.mjs', import.meta.url).href);
  const { ARTIFACTS, artifactHashes } = await runner();
  const dir = await mkdtemp(join(tmpdir(), 'activity-locator-fixture-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const cache = join(dir, 'cache'), parent = join(dir, 'locator-dir'), locator = join(parent, 'locator.json');
  await mkdir(cache, { mode: 0o700 }); await mkdir(parent, { mode: 0o700 });
  for (const name of ARTIFACTS) await writeFile(join(cache, name), '{}\n', { mode: 0o600 });
  const report = join(dir, 'report.json');
  // This synthetic binding tests only locator mechanics, not experiment completion.
  await writeFile(report, JSON.stringify({ experimentStatus: 'complete', finalHeldoutEvaluations: 1,
    executedArms: ['vad-all', 'sv', 'diarization'], artifactHashes: await artifactHashes(cache) }));
  await binding.registerActivityEvidenceRoot({ reportPath: report, privateRoot: cache, locatorPath: locator });
  const invoke = (args: string[]) => {
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (key.startsWith('WESEP_')) delete env[key];
    return spawnSync(process.execPath, [fileURLToPath(checkerUrl), '--report', report, ...args], { cwd: root, encoding: 'utf8', env });
  };
  const reject = (path: string, cause: string) => {
    const result = invoke(['--locator', path]);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr.trim(), `CAUSE=${cause}`);
  };
  await t.test('synthetic binding resolves and revokes without touching the live locator', async () => {
    assert.equal(await binding.resolveActivityEvidenceRoot({ reportPath: report, locatorPath: locator }), cache);
    await binding.revokeActivityEvidenceRoot({ locatorPath: locator });
    reject(locator, 'activity-locator-permissions');
    await binding.registerActivityEvidenceRoot({ reportPath: report, privateRoot: cache, locatorPath: locator });
  });
  await t.test('weak locator parent is rejected on a new CLI read', async () => {
    await chmod(parent, 0o755);
    try { reject(locator, 'activity-locator-permissions'); } finally { await chmod(parent, 0o700); }
  });
  await t.test('weak locator file is rejected on a new CLI read', async () => {
    await chmod(locator, 0o644);
    try { reject(locator, 'activity-locator-permissions'); } finally { await chmod(locator, 0o600); }
  });
  await t.test('weak cache file is rejected on a new CLI read', async () => {
    const file = join(cache, 'heldout-inference.json'); await chmod(file, 0o644);
    try { reject(locator, 'activity-cache-permissions'); } finally { await chmod(file, 0o600); }
  });
  await t.test('locator symlink is rejected on a new CLI read', async () => {
    const alias = join(parent, 'symlink.json'); await symlink(locator, alias);
    try { reject(alias, 'activity-locator-permissions'); } finally { await unlink(alias); }
  });
  await t.test('locator hardlink is rejected on a new CLI read', async () => {
    const alias = join(parent, 'hardlink.json'); await link(locator, alias);
    try { reject(alias, 'activity-locator-permissions'); } finally { await unlink(alias); }
  });
  for (const name of ['ordinary', '..prefixed']) await t.test(`in-checkout ${name} locator registration fails before creating private output`, async () => {
    const destination = join(root, `${name}-locator-refusal-${dir.split('/').at(-1)}`, 'locator.json');
    t.after(() => rm(join(destination, '..'), { recursive: true, force: true }));
    const result = invoke(['--register-private-root', cache, '--locator', destination]);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr.trim(), 'CAUSE=activity-locator-in-repo');
    await assert.rejects(() => lstat(join(destination, '..')), { code: 'ENOENT' });
  });
  await t.test('in-checkout locator alias is rejected before creating output', async () => {
    const alias = join(dir, 'checkout-alias'); await symlink(root, alias, 'dir');
    const name = `alias-locator-refusal-${dir.split('/').at(-1)}`;
    t.after(() => rm(join(root, name), { recursive: true, force: true }));
    const result = invoke(['--register-private-root', cache, '--locator', join(alias, name, 'locator.json')]);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr.trim(), 'CAUSE=activity-locator-in-repo');
    await assert.rejects(() => lstat(join(root, name)), { code: 'ENOENT' });
  });
  for (const option of ['--private-out', '--locator', '--register-private-root']) await t.test(`empty ${option} never becomes a default operation`, () => {
    const result = invoke([option, '']);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr.trim(), 'CAUSE=activity-arguments');
  });
});

test('evidence-root-binding: default and explicit T2 roots survive a new CLI process and bind the exact report', async t => {
  const { defaultLocatorPath, resolveActivityEvidenceRoot } = await import(new URL('../tools/experiments/continuous/activity-evidence-root.mjs', import.meta.url).href);
  const locator = defaultLocatorPath();
  if (!await lstat(locator).catch(error => { if (error.code !== 'ENOENT') throw error; return null; }) && !process.env.WESEP_ACTIVITY_COMPLETE) {
    t.skip('real-cache integration requires a registered local T2 cache; synthetic controls always run'); return;
  }
  const privateRoot = await resolveActivityEvidenceRoot({ reportPath: publicReportPath, locatorPath: locator });
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (name.startsWith('WESEP_')) delete env[name];
  for (const extra of [[], ['--private-out', privateRoot]]) await t.test(extra.length ? 'real explicit T2 root CLI positive' : 'real default-root CLI positive without WESEP overrides', () => {
    const checked = spawnSync(process.execPath, [fileURLToPath(checkerUrl), '--report', publicReportPath, ...extra], { cwd: root, encoding: 'utf8', env });
    assert.equal(checked.status, 0, checked.stderr + checked.stdout);
    const value = JSON.parse(checked.stdout);
    assert.equal(value.ok, true); assert.deepEqual(value.executedArms, ['vad-all', 'sv', 'diarization']);
    assert.equal(value.finalHeldoutEvaluations, 1); assert.equal(value.pilotDecision, 'no_go');
    assert.equal(value.stableSha256, 'd6837578cc6668ae0eeb55fba8bb806e9b8fbf7bd0e3d126d111338a6962d532');
  });
  const dir = await mkdtemp(join(tmpdir(), 'activity-root-bind-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const baseline = JSON.parse(await readFile(publicReportPath, 'utf8'));
  await t.test('real default-root CLI positive from an independent reader checkout', async () => {
    const checkout = join(dir, 'reader-checkout');
    await cp(join(root, 'tools/experiments/continuous'), join(checkout, 'tools/experiments/continuous'), { recursive: true });
    await mkdir(join(checkout, 'tools/evidence'), { recursive: true });
    await copyFile(join(root, 'tools/evidence/target_absent.mjs'), join(checkout, 'tools/evidence/target_absent.mjs'));
    await mkdir(join(checkout, 'evidence/continuous'), { recursive: true });
    await copyFile(publicReportPath, join(checkout, 'evidence/continuous/activity-gate-evaluation.json'));
    const gitEnv = { ...env };
    for (const key of Object.keys(gitEnv)) if (key.startsWith('GIT_')) delete gitEnv[key];
    assert.equal(spawnSync('git', ['init', '--quiet', checkout], { env: gitEnv }).status, 0);
    const checked = spawnSync(process.execPath, ['tools/experiments/continuous/check-activity-gates.mjs', '--report', 'evidence/continuous/activity-gate-evaluation.json'], { cwd: checkout, encoding: 'utf8', env: gitEnv });
    assert.equal(checked.status, 0, checked.stderr + checked.stdout);
    assert.equal(JSON.parse(checked.stdout).stableSha256, baseline.stableSha256);
  });
  for (const source of ['argument', 'environment']) for (const kind of ['missing', 'empty']) await t.test(`invalid ${kind} ${source} override never falls back to the valid locator`, () => {
    const invalid = kind === 'empty' ? '' : join(dir, 'missing-cache');
    const checked = spawnSync(process.execPath, [fileURLToPath(checkerUrl), '--report', publicReportPath, ...(source === 'argument' ? ['--private-out', invalid] : [])], {
      cwd: root, encoding: 'utf8', env: source === 'environment' ? { ...env, WESEP_PRIVATE_RESULTS: invalid } : { ...env, WESEP_PRIVATE_RESULTS: privateRoot },
    });
    assert.equal(checked.status, 1, checked.stdout + checked.stderr);
    assert.equal(checked.stderr.trim(), `CAUSE=${kind === 'empty' ? 'activity-arguments' : 'activity-rebuild-missing'}`);
  });
  for (const [name, cause, mutate] of [
    ['missing-arm', 'activity-report-incomplete', (v: any) => { v.executedArms.pop(); }],
    ['not-evaluable', 'activity-report-incomplete', (v: any) => { v.experimentStatus = 'not_evaluable'; }],
    ['forged-complete', 'activity-report-incomplete', (v: any) => { v.finalHeldoutEvaluations = 0; }],
    ['rehashed-public-metric', 'activity-report-drift', (v: any) => { v.stable.result.overall.sv.metrics.p95OnsetCutSeconds += .01; }],
  ] as const) {
    const bad = structuredClone(baseline); mutate(bad); const report = join(dir, `${name}.json`);
    if (name === 'rehashed-public-metric') {
      const { digest } = await import(new URL('../tools/experiments/continuous/activity-policy.mjs', import.meta.url).href);
      bad.stableSha256 = digest(bad.stable);
    }
    await writeFile(report, JSON.stringify(bad));
    const result = spawnSync(process.execPath, [fileURLToPath(checkerUrl), '--report', report, '--private-out', privateRoot], { cwd: root, encoding: 'utf8', env });
    assert.equal(result.status, 1, `${name}: ${result.stdout}${result.stderr}`); assert.match(result.stderr, new RegExp(`CAUSE=${cause}`));
  }
  const emptyReport = join(dir, 'empty-report.json'); await writeFile(emptyReport, '');
  const empty = spawnSync(process.execPath, [fileURLToPath(checkerUrl), '--report', emptyReport, '--private-out', privateRoot], { cwd: root, encoding: 'utf8', env });
  assert.equal(empty.status, 1); assert.match(empty.stderr, /CAUSE=activity-report-unreadable/);
  const badLocator = join(dir, 'locator.json');
  const registered = await import(new URL('../tools/experiments/continuous/activity-evidence-root.mjs', import.meta.url).href);
  await registered.registerActivityEvidenceRoot({ reportPath: publicReportPath, privateRoot, locatorPath: badLocator });
  const rejectLocatorRoot = async (candidate: string, expectedCause: string) => {
    const path = join(dir, `locator-${expectedCause}.json`);
    const value = JSON.parse(await readFile(badLocator, 'utf8')); value.privateRoot = candidate;
    await writeFile(path, JSON.stringify(value), { mode: 0o600 });
    const result = spawnSync(process.execPath, [fileURLToPath(checkerUrl), '--report', publicReportPath, '--locator', path], { cwd: root, encoding: 'utf8', env });
    assert.equal(result.status, 1, result.stdout + result.stderr); assert.match(result.stderr, new RegExp(`CAUSE=${expectedCause}`));
  };
  const locatorValue = JSON.parse(await readFile(badLocator, 'utf8'));
  locatorValue.reportSha256 = '0'.repeat(64); const mismatchLocator = join(dir, 'report-mismatch.json');
  await writeFile(mismatchLocator, JSON.stringify(locatorValue), { mode: 0o600 });
  const mismatch = spawnSync(process.execPath, [fileURLToPath(checkerUrl), '--report', publicReportPath, '--locator', mismatchLocator], { cwd: root, encoding: 'utf8', env });
  assert.equal(mismatch.status, 1); assert.match(mismatch.stderr, /CAUSE=activity-locator-report-mismatch/);
  const weak = join(dir, 'weak-root'); await mkdir(weak, { mode: 0o700 });
  for (const name of ['invocation.json', 'calibration-inference.json', 'policy-lock.json', 'heldout-reservation.json', 'heldout-inference.json', 'heldout-scores.json', 'evaluation-receipt.json']) await copyFile(join(privateRoot, name), join(weak, name));
  await chmod(weak, 0o755);
  await assert.rejects(() => registered.registerActivityEvidenceRoot({ reportPath: publicReportPath, privateRoot: weak, locatorPath: join(dir, 'weak-locator.json') }), /CAUSE=activity-private-permissions/);
  await rejectLocatorRoot(weak, 'activity-private-permissions');
  await chmod(weak, 0o700);
  await unlink(join(weak, 'heldout-inference.json'));
  await assert.rejects(() => registered.registerActivityEvidenceRoot({ reportPath: publicReportPath, privateRoot: weak, locatorPath: join(dir, 'missing-locator.json') }), /CAUSE=activity-cache-permissions/);
  await rejectLocatorRoot(weak, 'activity-cache-permissions');
  const aliasDir = join(dir, 'alias-root'); await mkdir(aliasDir, { mode: 0o700 });
  for (const name of ['invocation.json', 'calibration-inference.json', 'policy-lock.json', 'heldout-reservation.json', 'heldout-inference.json', 'heldout-scores.json', 'evaluation-receipt.json']) await copyFile(join(privateRoot, name), join(aliasDir, name));
  await unlink(join(aliasDir, 'heldout-inference.json')); await symlink(join(privateRoot, 'heldout-inference.json'), join(aliasDir, 'heldout-inference.json'));
  await assert.rejects(() => registered.registerActivityEvidenceRoot({ reportPath: publicReportPath, privateRoot: aliasDir, locatorPath: join(dir, 'symlink-locator.json') }), /CAUSE=activity-cache-permissions/);
  await rejectLocatorRoot(aliasDir, 'activity-cache-permissions');
  await unlink(join(aliasDir, 'heldout-inference.json')); await copyFile(join(privateRoot, 'heldout-inference.json'), join(aliasDir, 'heldout-inference-original.json'));
  await link(join(aliasDir, 'heldout-inference-original.json'), join(aliasDir, 'heldout-inference.json'));
  await assert.rejects(() => registered.registerActivityEvidenceRoot({ reportPath: publicReportPath, privateRoot: aliasDir, locatorPath: join(dir, 'hardlink-locator.json') }), /CAUSE=activity-cache-permissions/);
  await rejectLocatorRoot(aliasDir, 'activity-cache-permissions');
});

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

test('admission-negative-controls: actual complete three-arm checker positive is not a refusal-only test', { skip: !process.env.WESEP_ACTIVITY_COMPLETE }, async () => {
  const { checkActivityGates } = await import(checkerUrl.href);
  const result = await checkActivityGates({ reportPath: publicReportPath, privateOut: process.env.WESEP_PRIVATE_RESULTS });
  assert.equal(result.ok, true);
  assert.equal(result.experimentStatus, 'complete');
  assert.deepEqual(result.executedArms, ['vad-all', 'sv', 'diarization']);
  assert.equal(result.finalHeldoutEvaluations, 1, 'one T2 evaluation, not one lifetime heldout access');
  assert.equal(result.pilotDecision, 'no_go', 'the complete no_go result remains a valid, verified experiment conclusion');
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

test('admission-negative-controls: actual pilot runner admits approved frozen input and rejects invalid controls before scoring', { skip: !real }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'activity-admission-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const args = [...realArgs(), '--private-out', join(dir, 'never-scored'), '--admission-only'];
  const { admitPilotInputs, inspectModels } = await runner();
  const corpus = await admitPilotInputs({ specPath: process.env.WESEP_APPROVED_PILOT_SPEC, manifestPath: process.env.WESEP_CONTINUOUS_MANIFEST });
  assert.equal(corpus.audit.pilotReady, true); assert.equal(corpus.audit.status, 'frozen-pilot');
  assert.equal(corpus.frozen.content.labels.every((l: any) => l.assumptionBased && !l.reliableFrameTruth), true);
  const positive = cli(args); assert.equal(positive.status, 0, positive.stderr);
  // This is real corpus/model admission, not inference or experiment completion.
  const admitted = JSON.parse(positive.stdout); assert.equal(admitted.scoringStarted, false); assert.equal(admitted.corpusAdmitted, true);
  assert.equal(admitted.admitted, true);
  const modelAdmission = await inspectModels(process.env.WESEP_CONTINUOUS_MODELS);
  assert.deepEqual(modelAdmission.admitted, ['vad', 'sv']);
  assert.deepEqual(modelAdmission.blocked, []);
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
  const missingLicense = structuredClone(models); missingLicense.sv.license = { status: 'missing', path: null };
  const missingPath = join(dir, 'missing-license.json'); await writeFile(missingPath, JSON.stringify(missingLicense));
  assert.deepEqual((await inspectModels(missingPath)).admitted, ['vad'], 'missing SV evidence does not block independent VAD');
  assert.deepEqual((await inspectModels(missingPath)).blocked, [{ model: 'sv', cause: 'activity-model-license-missing', affectedArms: ['sv', 'diarization'] }]);
  const missingArgs = [...args]; missingArgs[missingArgs.indexOf('--models') + 1] = missingPath;
  refuse(cli(missingArgs), 'activity-model-license-missing');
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

test('admission-negative-controls: exact publisher declaration standard admits CAM++ without inventing a standalone license', { skip: !real || !process.env.WESEP_PRIVATE_RESULTS }, async t => {
  const { inspectModels, completeReport, refusalReport } = await runner();
  const historicalReport = JSON.parse(await readFile(historicalReportPath(), 'utf8'));
  assert.equal(historicalReport.licenseEvidenceStandards.sv.reason, 'no-standalone-license-file');
  assert.equal(refusalReport('activity-model').licenseEvidenceStandards.sv.reason, 'no-standalone-license-file');
  const disclosure = completeReport({ invocation: { budgets: { maxFalseKeepSecondsPerNonTargetActiveMinute: .5, maxFalseKeepEventsPerListeningHour: 6, minTargetDurationRecallOverall: .9, minTargetOnlyP0DurationRecall: .95, minOverlapP3DurationRecall: .85, maxOnsetCutP95Seconds: .25, maxOffsetCutP95Seconds: .3 } }, scores: { primary: [], sensitivity: [] }, receipt: {}, lock: {}, hashes: {} });
  assert.equal(disclosure.licenseEvidenceStandards.sv.reason, 'no-standalone-license-file', 'complete reports must disclose the same evidence caveat without asserting a standalone grant');
  const dir = await mkdtemp(join(tmpdir(), 'activity-publisher-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const registry = JSON.parse(await readFile(process.env.WESEP_CONTINUOUS_MODELS!, 'utf8'));
  const evidence = join(historicalResults(), 'provenance');
  registry.sv.license = {
    status: 'verified', scope: 'model-weights', spdx: 'Apache-2.0',
    evidenceKind: 'publisher-model-declaration+upstream-license+exact-conversion',
    path: join(evidence, 'source-ax41lc6n/asset'),
    sha256: 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4',
    source: 'https://raw.githubusercontent.com/modelscope/3D-Speaker/065629c313eaf1a01c65c640c46d77e61e9607b4/LICENSE',
    upstreamRevision: '8f015938038d619e4e94227f320c6c78e5321315',
    artifactRevision: '8be2a75c9ed7a590538b268e46fbb65e1aa9d208',
    conversionRevision: '0743f301363dec56491a490f6d6cbc9d67f9a3bf',
    declaration: { modelId: 'iic/speech_campplus_sv_zh_en_16k-common_advanced',
      path: join(evidence, 'source-maosxoj2/asset'),
      source: 'https://www.modelscope.cn/api/v1/models/iic/speech_campplus_sv_zh_en_16k-common_advanced',
      sha256: 'aa291d6795a220479d3291d531d58be6cf31342dcecc85df68a5ba59450fd134',
      license: 'Apache License 2.0', licenseName: '', licenseLink: '', lastUpdatedTime: 1719208861 },
    reason: 'no-standalone-license-file', use: 'local-research-no-redistribution-no-commercial-no-publication',
  };
  const check = async (value: any) => { const p = join(dir, 'models.json'); await writeFile(p, JSON.stringify(value)); return inspectModels(p); };
  const admitted = await check(registry);
  assert.deepEqual(admitted.admitted, ['vad', 'sv'], 'the approved evidence standard must admit these exact real local bytes');
  assert.deepEqual(admitted.blocked, []);
  for (const [name, mutate] of [
    ['runtime-substitution', (v: any) => { v.sv.license.sha256 = '0'.repeat(64); }],
    ['declaration-drift', (v: any) => { v.sv.license.declaration.sha256 = '0'.repeat(64); }],
    ['different-model', (v: any) => { v.sv.license.declaration.modelId += '-other'; }],
    ['conversion-drift', (v: any) => { v.sv.license.conversionRevision = '0'.repeat(40); }],
    ['missing-caveat', (v: any) => { delete v.sv.license.reason; }],
    ['stronger-false-grant', (v: any) => { v.sv.license.evidenceKind = 'standalone-weight-grant'; }],
  ] as const) await t.test(name, async () => {
    const bad = structuredClone(registry); mutate(bad);
    assert.deepEqual((await check(bad)).blocked, [{ model: 'sv', cause: 'activity-model-license-unverified', affectedArms: ['sv', 'diarization'] }]);
  });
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
  const locations = report.experimentStatus === 'complete' ? [
    (v: any) => v.stable,
    (v: any) => v.stable.result,
    (v: any) => v.stable.result.overall['vad-all'].metrics,
    (v: any) => v.stable.result.overall['vad-all'].metrics.support,
    (v: any) => v.stable.result.overall['vad-all'].metrics.wrongPersonEvents[0],
    (v: any) => v.stable.support.bySplit.heldout,
    (v: any) => v.assets.sv,
  ] : [
    (v: any) => v.partial,
    (v: any) => v.partial.result,
    (v: any) => v.partial.result.overall['vad-all'].metrics,
    (v: any) => v.partial.result.overall['vad-all'].metrics.support,
    (v: any) => v.partial.result.overall['vad-all'].metrics.wrongPersonEvents[0],
    (v: any) => v.partial.support.bySplit.heldout,
    (v: any) => v.assets.sv,
  ];
  for (const location of locations) {
    const bad = structuredClone(report);
    location(bad).labels = [{ target: [[0, 1]], nonTarget: [[1, 2]], unknown: [] }];
    assert.throws(() => assertPublicReport(bad), /CAUSE=activity-public-payload/, 'closed nested schema rejects arbitrary label-bearing keys');
  }
});

test('calibration-test-isolation|pilot-p95-and-budget: partial baseline is not complete three-arm evaluation', { skip: !real || !process.env.WESEP_PRIVATE_RESULTS }, async () => {
  const { checkActivityGates } = await import(checkerUrl.href);
  const reportPath = historicalReportPath();
  const privateOut = historicalResults();
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  assert.equal(report.experimentStatus, 'not_evaluable'); assert.equal(report.finalHeldoutEvaluations, 0);
  assert.deepEqual(report.executedArms, ['vad-all']); assert.equal(report.deploymentGo, false);
  assert.equal(report.partial.requiredExperimentComplete, false);
  assert.equal(report.partial.baselineHeldoutEvaluations, 1); assert.equal(report.partial.svCalls, 0);
  await assert.rejects(() => checkActivityGates({ reportPath, privateOut }), /CAUSE=activity-report-incomplete/);
  const files = ['partial-invocation.json', 'partial-vad-lock.json', 'partial-heldout-reservation.json', 'partial-calibration-inference.json', 'partial-heldout-inference.json', 'partial-vad-result.json'];
  const before = await Promise.all(files.map(name => readFile(join(privateOut, name), 'utf8')));
  const originalLock = JSON.parse(before[1]!);
  const { assertLock, digest } = await policy();
  assert.deepEqual(originalLock.policy, { windowSeconds: .5, threshold: 0, hysteresis: 0, hangoverSeconds: 0 });
  assert.equal(originalLock.payload, undefined, 'baseline lock did not select or freeze the SV strategy');
  assert.equal(originalLock.calibrationSha256, undefined, 'full calibration inference was not bound before baseline heldout');
  assert.equal(JSON.parse(before[2]!).lockSha256, digest(originalLock));
  assert.throws(() => assertLock(originalLock, originalLock.bindings), /CAUSE=activity-lock-drift/);
  const result = cli([...realArgs(), '--private-out', privateOut]);
  assert.equal(result.status, 1); assert.match(result.stderr, /CAUSE=activity-continuation-lock-incomplete/, 'do not retrospectively turn a baseline-only lock into the common three-arm strategy');
  assert.deepEqual(await Promise.all(files.map(name => readFile(join(privateOut, name), 'utf8'))), before, 'refusal preserves the lock, reservations and original heldout evidence byte for byte');
  // T1 remains partial even after the separately authorized new-root T2 run.
});

test('admission-negative-controls|calibration-test-isolation|pilot-p95-and-budget: actual T2 artifacts reject rebound tampering', { skip: !process.env.WESEP_ACTIVITY_COMPLETE }, async t => {
  const { checkActivityGates } = await import(checkerUrl.href);
  const { ARTIFACTS, artifactHashes } = await runner();
  const { digest } = await policy();
  const { sha256 } = await import(new URL('../tools/experiments/continuous/validate-manifest.mjs', import.meta.url).href);
  const dir = await mkdtemp(join(tmpdir(), 'activity-t2-tamper-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const baseline = JSON.parse(await readFile(publicReportPath, 'utf8'));
  assert.equal(baseline.experimentStatus, 'complete', 'negative controls require a real admitted three-arm positive');
  const read = async (name: string) => JSON.parse(await readFile(join(dir, name), 'utf8'));
  const put = async (name: string, value: any) => writeFile(join(dir, name), JSON.stringify(value) + '\n', { mode: 0o600 });
  const reset = async () => {
    for (const name of ARTIFACTS) await copyFile(join(process.env.WESEP_PRIVATE_RESULTS!, name), join(dir, name));
    return structuredClone(baseline);
  };
  const verify = async (report: any) => { await put('report.json', report); return checkActivityGates({ reportPath: join(dir, 'report.json'), privateOut: dir }); };
  await t.test('real-three-arm-positive', async () => assert.equal((await verify(await reset())).ok, true));
  for (const [name, mutate] of [
    ['missing-arm', (r: any) => { r.executedArms.pop(); }],
    ['refusal-only', (r: any) => { r.experimentStatus = 'not_evaluable'; }],
  ] as const) await t.test(name, async () => { const r = await reset(); mutate(r); await assert.rejects(() => verify(r), /CAUSE=activity-report-incomplete/); });
  await t.test('missing-cache', async () => { const r = await reset(); await unlink(join(dir, 'heldout-inference.json')); await assert.rejects(() => verify(r), /CAUSE=activity-cache-permissions/); });
  for (const [name, file, mutate, cause] of [
    ['strategy-lock', 'policy-lock.json', (v: any) => { v.payload.policy.threshold += .01; }, 'activity-lock-drift'],
    ['heldout-before-lock', 'evaluation-receipt.json', (v: any) => { v.chronology.heldoutStartedNs = '1'; }, 'activity-evaluation-order'],
    ['fake-clustering', 'heldout-scores.json', (v: any) => { for (const row of v.primary) row.arms.diarization.clustering.clusters = []; }, 'activity-scores-drift'],
    ['score-metric', 'heldout-scores.json', (v: any) => { v.primary[0].arms.sv.metrics.p95OnsetCutSeconds += .01; }, 'activity-scores-drift'],
    ['reference-selection', 'heldout-inference.json', (v: any) => { v.references.primaryId = 'source-4'; }, 'activity-reference'],
  ] as const) await t.test(name, async () => {
    const r = await reset(), value = await read(file); mutate(value); await put(file, value);
    // Rebind hashes (and receipt hashes) so rejection must come from semantics,
    // not merely the first file-integrity comparison.
    if (file === 'heldout-scores.json' || file === 'heldout-inference.json') {
      const receipt = await read('evaluation-receipt.json');
      receipt[file === 'heldout-scores.json' ? 'scoresSha256' : 'heldoutInferenceSha256'] = sha256(await readFile(join(dir, file)));
      await put('evaluation-receipt.json', receipt);
    }
    r.artifactHashes = await artifactHashes(dir);
    await assert.rejects(() => verify(r), new RegExp('CAUSE=' + cause));
  });
  await t.test('public-metric-with-rehashed-stable-body', async () => {
    const r = await reset(); r.stable.result.overall.sv.metrics.p95OnsetCutSeconds += .01; r.stableSha256 = digest(r.stable);
    await assert.rejects(() => verify(r), /CAUSE=activity-report-drift/);
  });
});

test('calibration-test-isolation|pilot-p95-and-budget: actual T2 rebuild is cache-only and rejects missing or corrupt scores', { skip: !process.env.WESEP_ACTIVITY_COMPLETE }, async t => {
  const { rebuild, ARTIFACTS, artifactHashes } = await runner();
  const { checkActivityGates } = await import(checkerUrl.href);
  const options = { specPath: process.env.WESEP_APPROVED_PILOT_SPEC, manifestPath: process.env.WESEP_CONTINUOUS_MANIFEST, modelsPath: process.env.WESEP_CONTINUOUS_MODELS, privateOut: process.env.WESEP_PRIVATE_RESULTS };
  const before = await artifactHashes(options.privateOut);
  const rebuilt = await rebuild(options), report = JSON.parse(await readFile(publicReportPath, 'utf8'));
  assert.equal(rebuilt.execution.mode, 'cache-rebuild');
  assert.deepEqual(rebuilt.stable, report.stable); assert.equal(rebuilt.stableSha256, report.stableSha256);
  assert.deepEqual(await artifactHashes(options.privateOut), before, 'rebuild cannot alter invocation, inference, scores, locks or reservations');
  assert.equal((await checkActivityGates({ reportPath: publicReportPath, privateOut: options.privateOut })).ok, true);
  const dir = await mkdtemp(join(tmpdir(), 'activity-t2-rebuild-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const reset = async () => { for (const name of ARTIFACTS) await copyFile(join(options.privateOut!, name), join(dir, name)); };
  await t.test('missing-scores-no-inference-fallback', async () => { await reset(); await unlink(join(dir, 'heldout-scores.json')); await assert.rejects(() => rebuild({ ...options, privateOut: dir }), /CAUSE=activity-rebuild-missing/); });
  await t.test('tampered-scores-no-inference-fallback', async () => { await reset(); await writeFile(join(dir, 'heldout-scores.json'), '{}\n', { mode: 0o600 }); await assert.rejects(() => rebuild({ ...options, privateOut: dir }), /CAUSE=activity-rebuild-drift/); });
  await t.test('strategy-scope-drift', async () => { await reset(); const path = join(dir, 'wrong-strategy.json'); await writeFile(path, '{}\n', { mode: 0o600 }); await assert.rejects(() => rebuild({ ...options, privateOut: dir, strategyPath: path }), /CAUSE=activity-lock-drift/); });
  assert.deepEqual(await artifactHashes(options.privateOut), before);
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
  const bad = structuredClone(report);
  if (bad.experimentStatus === 'complete') bad.stable.limitations.push('/private/secret');
  else bad.limitations.push('/private/secret');
  assert.throws(() => assertPublicReport(bad), /CAUSE=activity-public-payload/);
  // Public grant URLs are provenance data, not network calls; inference stays offline.
  for (const file of [policyUrl, runnerUrl, checkerUrl]) assert.doesNotMatch(await readFile(file, 'utf8'), /\bfetch\s*\(|\bdownload\s*\(|\bsocket\s*\(|\b(?:curl|wget)\s/);
  const changed = spawnSync('git', ['diff', '--name-only', 'develop...HEAD'], { cwd: root, encoding: 'utf8' });
  assert.equal(changed.status, 0); assert.equal(changed.stdout.split('\n').filter((s: string) => /^(src\/|package(?:-lock)?\.json)/.test(s)).length, 0);
});
