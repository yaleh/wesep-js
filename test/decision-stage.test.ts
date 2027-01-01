import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, writeFile, rm, cp, chmod, readdir, stat, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const root = fileURLToPath(new URL('../', import.meta.url));
const core = () => import(new URL('../tools/experiments/cascade/decision-stage.mjs', import.meta.url).href);
const checker = () => import(new URL('../tools/experiments/cascade/check-decision-contract.mjs', import.meta.url).href);
const fixture = async () => {
  const { decideSegments, contractRecord } = await core();
  const activity = [[0, 60000], [64000, 68000]];
  const judgments = [
    { start: 0, end: 8000, state: 'target' }, { start: 8000, end: 16000, state: 'other' },
    { start: 16000, end: 24000, state: 'overlap' }, { start: 24000, end: 60000, state: 'unknown' },
  ];
  return contractRecord({ frames: 68000, activity, segments: decideSegments({ frames: 68000, activity, judgments }) });
};

test('four-state-exhaustiveness|coverage-and-exclusivity: exact activity support, ordered disjoint half-open samples', async () => {
  const { STATES, verifyRecord } = await core();
  const row = await fixture(), reading = verifyRecord(row);
  assert.deepEqual(STATES, ['target', 'other', 'overlap', 'unknown']);
  assert.deepEqual([...new Set(row.segments.map((s: any) => s.state))], STATES);
  assert.equal(reading.activeSamples, 64000);
  assert.equal(reading.samples.unknown, 40000, 'missing caller judgment is explicit unknown, never other');
  assert.equal(reading.maxBufferedSamples, 24000);
  assert.equal(row.routes.filter((r: any) => r.separation).length, 1);
  assert.equal(row.routes.every((r: any) => r.replay === false), true);
});

test('four named negative controls exit nonzero after mutating a valid private segment/route', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'decision-controls-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const controls: [string, (v: any) => void, RegExp][] = [
    ['unknown 回放', v => { v.routes[3].replay = true; }, /decision-route/],
    ['target 送分离', v => { v.routes[0].separation = true; }, /decision-route/],
    ['区间重叠', v => { v.segments[1].start--; }, /decision-timeline/],
    ['缺 state', v => { delete v.segments[0].state; }, /decision-state/],
  ];
  for (const [name, mutate, reason] of controls) await t.test(name, async () => {
    const row = await fixture(); mutate(row);
    const path = join(dir, 'segments.json'); await writeFile(path, JSON.stringify(row));
    const r = spawnSync(process.execPath, [resolve(root, 'tools/experiments/cascade/check-decision-contract.mjs'), '--segments', path], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 1, r.stderr); assert.match(r.stderr, reason);
  });
});

test('fail-closed: gaps, out-of-order, invented states, unbounded buffers, other output and overlap bypass', async () => {
  const { decideSegments, verifyRecord } = await core();
  for (const mutate of [
    (v: any) => { v.segments.pop(); }, (v: any) => { v.segments.reverse(); },
    (v: any) => { v.segments[0].state = 'silence'; }, (v: any) => { v.routes[3].bufferedSamples = 36000; },
    (v: any) => { v.routes[1].output = 'input'; }, (v: any) => { v.routes[2].separation = false; },
    (v: any) => { v.activity = []; }, (v: any) => { v.segments[0].start = .5; },
    (v: any) => { v.unknownBufferSamples = 48000; }, (v: any) => { v.routes[0].start++; },
  ]) { const row = await fixture(); mutate(row); assert.throws(() => verifyRecord(row), /CAUSE=decision-/); }
  assert.throws(() => decideSegments({ frames: 10, activity: [[0, 10]], judgments: [{ start: 0, end: 8, state: 'target' }, { start: 7, end: 10, state: 'other' }] }));
  assert.throws(() => decideSegments({ frames: 10, activity: [[0, 11]], judgments: [] }));
  assert.throws(() => decideSegments({ frames: 10, activity: [[0, 10]], judgments: null }));
  const empty = decideSegments({ frames: 10, activity: [], judgments: [] }); assert.deepEqual(empty, []);
});

test('scope-and-privacy: closed aggregate schema rejects private payload and all worktree destinations', async () => {
  const { publicReport, assertPublicReport, privateDestination } = await core();
  const report = publicReport([await fixture()], { inputsSha256: 'a'.repeat(64), segmentsSha256: 'b'.repeat(64) });
  assertPublicReport(report);
  for (const patch of [{ audio: 'raw' }, { embedding: [1] }, { frames: [1] }, { privatePath: '/private' }]) assert.throws(() => assertPublicReport({ ...report, ...patch }));
  for (const mutate of [(v: any) => { v.samples.target = { embedding: [1] }; }, (v: any) => { v.scope = '/private/index'; }]) {
    const r = structuredClone(report); mutate(r); assert.throws(() => assertPublicReport(r));
  }
  const trees = spawnSync('git', ['worktree', 'list', '--porcelain', '-z'], { cwd: root, encoding: 'utf8' }); assert.equal(trees.status, 0);
  for (const line of trees.stdout.split('\0').filter((s: string) => s.startsWith('worktree '))) await assert.rejects(() => privateDestination(line.slice(9), false));
  const { execFileSync } = await import('node:child_process');
  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  if (git('branch', '--show-current').trim() === 'task/gap-decision-stage-states') {
    const base = git('merge-base', 'develop', 'HEAD').trim();
    const paths = new Set([...git('diff', '--name-only', '-z', base).split('\0'), ...git('ls-files', '--others', '--exclude-standard', '-z').split('\0')].filter(Boolean));
    const allowed = new Set(['tools/experiments/cascade/decision-stage.mjs', 'tools/experiments/cascade/check-decision-contract.mjs', 'tools/experiments/cascade/run-real-cascade.mjs', 'test/decision-stage.test.ts', 'evidence/cascade/decision-contract.json', 'evidence/cascade/activity-root-reader-derivation.json', 'docs/experiments/decision-stage.md', 'tasks/gap-decision-stage-states.md']);
    for (const path of paths) {
      assert.ok(allowed.has(path), `undeclared changed file: ${path}`);
      assert.doesNotMatch(path, /\.(wav|f32|npz|onnx|mp3|m4a)$/i);
    }
  }
  const { main } = await import(new URL('../tools/experiments/cascade/run-real-cascade.mjs', import.meta.url).href);
  const required = ['--phase', 'wesep-baseline', '--manifest', 'missing', '--pilot-contract', 'missing', '--activity-report', 'missing', '--private-out', 'missing', '--out', 'missing'];
  assert.equal(await main([...required, '--decision-stage', 'bad']), 1);
  assert.equal(await main([...required, '--decision-stage', '']), 1);
  assert.equal(await main([...required, '--decision-stage', 'contract', '--rebuild']), 1);
});

test('audit-regression: source prediction hash must agree with the frozen route lock and admitted inputs', async () => {
  const { verifySourceLock, digest } = await core();
  const { CONVENTIONS } = await import(new URL('../tools/experiments/cascade/real-detectors.mjs', import.meta.url).href);
  const ctx = { source: { audit: { bindings: { corpus: 'fixed' } }, model: { sha256: 'model' } }, activityLock: { policy: 'fixed' }, activityReportSha256: 'a'.repeat(64) };
  const invocation = { implementation: { reader: 'fixed' }, activityReportSha256: ctx.activityReportSha256, candidatePhase2: 'not_run' };
  const lock = { implementation: invocation.implementation, conventions: CONVENTIONS, corpusBindings: ctx.source.audit.bindings,
    activityLockSha256: digest(ctx.activityLock), activityReportSha256: ctx.activityReportSha256, model: ctx.source.model,
    referencePolicy: CONVENTIONS.references, selection: CONVENTIONS.selection, calibrationPredictionSha256: 'b'.repeat(64) };
  const context = { invocation, lock, baselineReport: { stable: { routeLockSha256: digest(lock) } }, ctx, calibrationHash: lock.calibrationPredictionSha256 };
  verifySourceLock(context);
  assert.throws(() => verifySourceLock({ ...context, calibrationHash: 'c'.repeat(64) }), /decision-source-calibration-lock/);
  for (const change of [
    (v: any) => { v.ctx.source.audit.bindings.corpus = 'changed'; },
    (v: any) => { v.ctx.activityReportSha256 = 'd'.repeat(64); },
    (v: any) => { v.ctx.source.model.sha256 = 'changed'; },
    (v: any) => { v.invocation.implementation = { reader: 'changed' }; },
  ]) { const changed = structuredClone(context); change(changed); assert.throws(() => verifySourceLock(changed), /decision-source-/); }
});

test('audit-regression: persisted effective inputs survive a different cwd and poisoned default environment', async t => {
  const { defaultPrivateOut } = await checker();
  const dir = await mkdtemp(join(tmpdir(), 'decision-cwd-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const inputs = JSON.parse(await readFile(join(defaultPrivateOut(), 'inputs.json'), 'utf8'));
  for (const key of ['manifestPath', 'specPath', 'activityReport', 'activityPrivate', 'modelDir', 'segmentationDir', 'baselinePrivate', 'privateOut', 'out']) assert.equal(inputs.options[key].startsWith('/'), true, key);
  const { realpath } = await import('node:fs/promises');
  assert.equal(await realpath(inputs.options.activityReport), await realpath(resolve(defaultPrivateOut(), 'activity-report.json')), 'admitted report snapshot survives disposable checkout removal');
  assert.deepEqual(await readFile(inputs.options.activityReport), await readFile(resolve(root, 'evidence/continuous/activity-gate-evaluation.json')));
  const result = spawnSync(process.execPath, [resolve(root, 'tools/experiments/cascade/check-decision-contract.mjs'), '--report', resolve(root, 'evidence/cascade/decision-contract.json'), '--private', defaultPrivateOut()], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, WESEP_PRIVATE_CASCADE_RUN: join(dir, 'absent'), WESEP_ACTIVITY_PRIVATE: join(dir, 'absent'), WESEP_CASCADE_MODEL: join(dir, 'absent'), WESEP_SEGMENTATION_DIR: join(dir, 'absent') },
  });
  assert.equal(result.status, 0, result.stderr); assert.equal(JSON.parse(result.stdout).ok, true);
});

test('audit-regression: atomic publication preserves old report when rename fails and cleans its temp file', async t => {
  const { publishReport, publicReport } = await core();
  const { readdir } = await import('node:fs/promises');
  const dir = await mkdtemp(join(tmpdir(), 'decision-atomic-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'report.json'), old = 'old report bytes'; await writeFile(path, old);
  const report = publicReport([await fixture()], { inputsSha256: 'a'.repeat(64), segmentsSha256: 'b'.repeat(64) });
  await assert.rejects(() => publishReport(path, report, async () => { throw Error('rename-failed'); }), /rename-failed/);
  assert.equal(await readFile(path, 'utf8'), old); assert.deepEqual(await readdir(dir), ['report.json']);
  await publishReport(path, report); assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), report);
});

const reportPath = resolve(root, 'evidence/cascade/decision-contract.json');
const runChecker = (args: string[], env: NodeJS.ProcessEnv = process.env) => spawnSync(process.execPath,
  [resolve(root, 'tools/experiments/cascade/check-decision-contract.mjs'), ...args],
  { cwd: root, encoding: 'utf8', env, timeout: 120000 });
const assertRealReading = (r: ReturnType<typeof runChecker>) => {
  assert.equal(r.error, undefined); assert.equal(r.status, 0, r.stderr);
  const { ok, report } = JSON.parse(r.stdout); assert.equal(ok, true);
  for (const key of ['records', 'segments', 'activeSamples']) assert.ok(report[key] > 0, key);
  for (const state of ['target', 'other', 'overlap', 'unknown']) assert.ok(report.samples[state] > 0, state);
  assert.equal(Object.values(report.samples).reduce((a: number, b: any) => a + b, 0), report.activeSamples);
  assert.equal(Object.values(report.invariantViolations).every(v => v === 0), true);
  return report;
};
async function artifactSnapshot(privateRoot: string) {
  const paths = [reportPath, resolve(root, 'evidence/cascade/real-cascade-evaluation.json')];
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path); else paths.push(path);
    }
  };
  await walk(privateRoot);
  return Promise.all(paths.sort().map(async path => {
    const info = await stat(path);
    return [path, createHash('sha256').update(await readFile(path)).digest('hex'), info.size, info.mtimeMs, info.mode];
  }));
}

test('report-only-cli: real default, environment override, explicit private and fail-closed argument/input paths', async t => {
  const { checkDecisionContract, defaultPrivateOut } = await checker();
  const source = defaultPrivateOut();
  const before = await artifactSnapshot(source);
  t.after(async () => assert.deepEqual(await artifactSnapshot(source), before, 'authorized artifacts must remain byte/metadata unchanged'));
  // Validate the real source before copying; no generator or stale output can supply a success.
  const baseline = await checkDecisionContract({ reportPath, privateOut: source });
  assert.equal(baseline.ok, true);
  const dir = await mkdtemp(join(tmpdir(), 'decision-cli-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const cache = join(dir, 'cache'); await cp(source, cache, { recursive: true }); await chmod(cache, 0o700);
  const home = join(dir, 'home'), fallback = join(home, '.local/share/wesep-cascade-private/decision-contract-v3');
  await mkdir(resolve(fallback, '..'), { recursive: true, mode: 0o700 });
  await cp(source, fallback, { recursive: true }); await chmod(fallback, 0o700);
  const emptyHome = join(dir, 'empty-home'); await mkdir(emptyHome, { mode: 0o700 });
  const noOverride: NodeJS.ProcessEnv = { ...process.env, HOME: home }; delete noOverride.WESEP_DECISION_PRIVATE;
  await t.test('report-only default private root', () => {
    assert.deepEqual(assertRealReading(runChecker(['--report', reportPath], noOverride)), baseline.report);
  });
  await t.test('report-only WESEP_DECISION_PRIVATE override', () => {
    assert.deepEqual(assertRealReading(runChecker(['--report', reportPath], { ...noOverride, HOME: emptyHome, WESEP_DECISION_PRIVATE: cache })), baseline.report);
  });
  await t.test('explicit private wins over missing environment root', () => {
    assert.deepEqual(assertRealReading(runChecker(['--report', reportPath, '--private', cache],
      { ...noOverride, WESEP_DECISION_PRIVATE: join(dir, 'absent') })), baseline.report);
  });
  for (const [name, args] of [
    ['missing report', []], ['private without report', ['--private', cache]],
    ['empty report', ['--report', '']], ['empty private', ['--report', reportPath, '--private', '']],
    ['missing private value', ['--report', reportPath, '--private']],
    ['segments cannot combine with report', ['--segments', join(cache, 'segments.json'), '--report', reportPath]],
    ['segments cannot combine with empty private', ['--segments', join(cache, 'segments.json'), '--private', '']],
  ] as [string, string[]][]) await t.test(name, () => {
    const r = runChecker(args, noOverride); assert.equal(r.status, 1); assert.equal(r.stdout, '');
    assert.match(r.stderr, /^CAUSE=decision-(arguments|checker-input)\n$/);
  });
  await t.test('missing environment root does not fall back to valid default', () => {
    const r = runChecker(['--report', reportPath], { ...noOverride, WESEP_DECISION_PRIVATE: join(dir, 'absent') });
    assert.equal(r.status, 1); assert.equal(r.stdout, ''); assert.match(r.stderr, /^CAUSE=/);
  });
  await t.test('invalid private input schema', async () => {
    const path = join(cache, 'inputs.json'), original = await readFile(path);
    const inputs = JSON.parse(original.toString()); inputs.schema = 'invalid';
    try {
      await writeFile(path, JSON.stringify(inputs), { mode: 0o600 });
      const r = runChecker(['--report', reportPath], { ...noOverride, WESEP_DECISION_PRIVATE: cache });
      assert.equal(r.status, 1); assert.equal(r.stdout, ''); assert.match(r.stderr, /^CAUSE=decision-private-schema\n$/);
    } finally { await writeFile(path, original); }
  });
  await t.test('private input permissions remain enforced', async () => {
    const path = join(cache, 'inputs.json');
    try {
      await chmod(path, 0o644);
      const r = runChecker(['--report', reportPath], { ...noOverride, WESEP_DECISION_PRIVATE: cache });
      assert.equal(r.status, 1); assert.match(r.stderr, /^CAUSE=decision-private-permissions\n$/);
    } finally { await chmod(path, 0o600); }
  });
});

test('real-private-four-negative-controls: real copied artifacts reject semantic mutations before hash checks', async t => {
  const { defaultPrivateOut } = await checker();
  const source = defaultPrivateOut(), before = await artifactSnapshot(source);
  t.after(async () => assert.deepEqual(await artifactSnapshot(source), before, 'original private and public artifacts untouched'));
  const baseline = assertRealReading(runChecker(['--report', reportPath, '--private', source]));
  const dir = await mkdtemp(join(tmpdir(), 'decision-real-controls-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const cache = join(dir, 'cache'); await cp(source, cache, { recursive: true }); await chmod(cache, 0o700);
  assert.deepEqual(assertRealReading(runChecker(['--report', reportPath, '--private', cache])), baseline);
  const path = join(cache, 'segments.json'), original = await readFile(path);
  const controls: [string, (v: any) => void, string][] = [
    ['unknown replay', v => {
      const row = v.records.find((r: any) => r.segments.some((s: any) => s.state === 'unknown')); assert.ok(row);
      row.routes[row.segments.findIndex((s: any) => s.state === 'unknown')].replay = true;
    }, 'decision-route'],
    ['target sent to separation', v => {
      const row = v.records.find((r: any) => r.segments.some((s: any) => s.state === 'target')); assert.ok(row);
      row.routes[row.segments.findIndex((s: any) => s.state === 'target')].separation = true;
    }, 'decision-route'],
    ['overlapping intervals', v => {
      const row = v.records.find((r: any) => r.segments.length > 1); assert.ok(row);
      row.segments[1].start = row.segments[0].end - 1;
    }, 'decision-timeline'],
    ['missing state', v => {
      const row = v.records.find((r: any) => r.segments.length); assert.ok(row); delete row.segments[0].state;
    }, 'decision-state'],
  ];
  for (const [name, mutate, cause] of controls) await t.test(name, async () => {
    const data = JSON.parse(original.toString()); mutate(data);
    try {
      await writeFile(path, JSON.stringify(data) + '\n', { mode: 0o600 });
      const r = runChecker(['--report', reportPath, '--private', cache]);
      assert.equal(r.error, undefined); assert.equal(r.status, 1); assert.equal(r.stdout, '');
      assert.equal(r.stderr, `CAUSE=${cause}\n`, 'must fail on the intended semantics, not arguments/files/hashes');
      t.diagnostic(`${name}: exit=1 CAUSE=${cause}`);
    } finally { await writeFile(path, original); }
  });
});

test('real-private-recomputation: aggregate rebuilt from actual segments and rebound segment tamper rejected', async t => {
  const { checkDecisionContract, defaultPrivateOut } = await checker();
  const reportPath = resolve(root, 'evidence/cascade/decision-contract.json');
  const result = await checkDecisionContract({ reportPath, privateOut: defaultPrivateOut() });
  assert.equal(result.ok, true); assert.ok(result.report.records > 0); assert.ok(result.report.activeSamples > 0);
  const { digest } = await core();
  const dir = await mkdtemp(join(tmpdir(), 'decision-report-tamper-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const { cp, chmod } = await import('node:fs/promises');
  const cache = join(dir, 'cache'); await cp(defaultPrivateOut(), cache, { recursive: true }); await chmod(cache, 0o700);
  const path = join(cache, 'segments.json'), data = JSON.parse(await readFile(path, 'utf8'));
  const row = data.records.find((v: any) => v.segments.length); row.segments[0].state = 'other'; row.routes[0].output = 'input';
  const bytes = JSON.stringify(data) + '\n'; await writeFile(path, bytes, { mode: 0o600 });
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  const { createHash } = await import('node:crypto'); report.segmentsSha256 = createHash('sha256').update(bytes).digest('hex');
  report.reportSha256 = digest(Object.fromEntries(Object.entries(report).filter(([k]) => k !== 'reportSha256')));
  const publicPath = join(dir, 'report.json'); await writeFile(publicPath, JSON.stringify(report));
  const r = spawnSync(process.execPath, [resolve(root, 'tools/experiments/cascade/check-decision-contract.mjs'), '--report', publicPath, '--private', cache], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 1); assert.match(r.stderr, /decision-route/);
  // A self-consistent forged state/route/count/hash set must still fail against
  // the admitted real source predictions, not merely pass its own new digest.
  const original = JSON.parse(await readFile(join(defaultPrivateOut(), 'segments.json'), 'utf8'));
  const changed = original.records.find((v: any) => v.segments.length);
  changed.segments[0].state = changed.segments[0].state === 'target' ? 'other' : 'target';
  const { routesFor, publicReport } = await core(); changed.routes = routesFor(changed.segments);
  const forgedBytes = JSON.stringify(original) + '\n'; await writeFile(path, forgedBytes);
  const forged = publicReport(original.records, { inputsSha256: report.inputsSha256, segmentsSha256: createHash('sha256').update(forgedBytes).digest('hex') });
  await writeFile(publicPath, JSON.stringify(forged));
  await assert.rejects(() => checkDecisionContract({ reportPath: publicPath, privateOut: cache }), /decision-source-segments/);
  // Public aggregates are not an authoritative input either.
  const aggregate = JSON.parse(await readFile(reportPath, 'utf8')); aggregate.records++;
  const { reportSha256: ignored, ...body } = aggregate; aggregate.reportSha256 = digest(body);
  await writeFile(publicPath, JSON.stringify(aggregate));
  await assert.rejects(() => checkDecisionContract({ reportPath: publicPath, privateOut: defaultPrivateOut() }), /decision-report-drift/);
});
