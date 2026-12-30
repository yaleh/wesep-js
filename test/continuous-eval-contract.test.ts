import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, writeFile, rm, symlink, link } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const tools = join(root, 'tools/experiments/continuous');
const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const load = (name: string): Promise<any> => import(new URL(`../tools/experiments/continuous/${name}.mjs`, import.meta.url).href);
const json = async (path: string, value: unknown) => writeFile(path, JSON.stringify(value, null, 2) + '\n');
function cli(name: string, args: string[]) {
  return spawnSync(process.execPath, [join(tools, `${name}.mjs`), ...args], { cwd: root, encoding: 'utf8' });
}
function refused(result: ReturnType<typeof cli>, cause: string) {
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, new RegExp(`CAUSE=${cause}(?:\\s|$)`));
  const report = JSON.parse(result.stdout);
  assert.equal(report.scoringStarted, false);
  assert.equal(report.testAudioRead, false);
}
async function fixture(dir: string) {
  const rows = [];
  for (const [index, split] of ['enrollment', 'calibration', 'test'].entries()) {
    const file = `source-${index}.bin`;
    await writeFile(join(dir, file), `local-fixture-${index}`);
    rows.push({ id: `r${index}`, role: 'raw', split, scenario: 'natural', path: file,
      sha256: sha(`local-fixture-${index}`), sampleRate: 10, totalSamples: 100,
      range: { start: 0, end: 100 }, ancestorRecordingIds: [`a${index}`],
      originalSessionIds: [`s${index}`], parents: [], transform: null,
      targetId: 'speaker-a', speakerIds: ['speaker-a'], identityConfirmed: true,
      enrollmentSourceIds: split === 'enrollment' ? [] : ['r0'],
      independentSourceIds: [], annotations: { target: [[1, 3]], nonTarget: [[4, 6]] } });
  }
  return { schema: 'wesep-continuous/manifest@1', records: rows };
}

test('manifest-contract: versioned schema and validator exist before acceptance', async () => {
  const schema = JSON.parse(await readFile(join(tools, 'manifest.schema.json'), 'utf8').catch(() => '{}'));
  assert.equal(schema.properties?.schema?.const, 'wesep-continuous/manifest@1', 'versioned raw/derived/processed contract must exist');
  const { validateManifest } = await load('validate-manifest');
  assert.equal(typeof validateManifest, 'function');
});

test('manifest-negative-controls', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'continuous-manifest-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const good = await fixture(dir);
  const path = join(dir, 'manifest.json');
  async function run(value: unknown) { await json(path, value); return cli('validate-manifest', ['--manifest', path]); }
  await t.test('legal raw, derived and processed provenance positive control', async () => {
    const value: any = structuredClone(good);
    for (const role of ['derived', 'processed']) {
      value.records.push({ ...structuredClone(value.records[1]), id: role, role,
        parents: ['r1'], transform: role === 'processed' ? 'tse' : 'crop' });
    }
    const result = await run(value);
    assert.equal(result.status, 0, result.stderr);
    const audit = JSON.parse(result.stdout);
    assert.equal(audit.metadataValid, true);
    assert.equal(audit.corpusSufficient, false, 'no approved sufficiency budget exists');
    assert.deepEqual(audit.support.roles, { raw: 3, derived: 1, processed: 1 });
  });
  const mutations: [string, string, (v: any) => void][] = [
    ['wrong role', 'manifest-shape', v => { v.records[1].role = 'clean'; }],
    ['wrong whole-file SHA', 'manifest-sha-mismatch', v => { v.records[1].sha256 = '0'.repeat(64); }],
    ['bad interval', 'manifest-range', v => { v.records[1].range.end = 101; }],
    ['missing target identity', 'manifest-shape', v => { delete v.records[1].targetId; }],
    ['unconfirmed identity', 'manifest-identity', v => { v.records[1].identityConfirmed = false; }],
    ['missing enrollment provenance', 'manifest-enrollment', v => { v.records[1].enrollmentSourceIds = []; }],
    ['overlapping labels', 'manifest-annotations', v => { v.records[1].annotations.nonTarget = [[2, 4]]; }],
    ['processed output cannot claim raw', 'manifest-role', v => { v.records[1].transform = 'tse'; }],
    ['reused bytes across splits', 'manifest-split-leakage', v => { v.records[1].path = v.records[0].path; v.records[1].sha256 = v.records[0].sha256; }],
  ];
  for (const [name, cause, mutate] of mutations) await t.test(name, async () => {
    const value = structuredClone(good); mutate(value); refused(await run(value), cause);
  });
  for (const pair of [[0, 1], [0, 2], [1, 2]]) await t.test(`ancestor/session split leakage ${pair.join('-')}`, async () => {
    for (const field of ['ancestorRecordingIds', 'originalSessionIds']) {
      const value: any = structuredClone(good);
      value.records[pair[1]!][field] = value.records[pair[0]!][field];
      refused(await run(value), 'manifest-split-leakage');
    }
  });
  await t.test('derived node cannot hide transitive ancestry', async () => {
    const v: any = structuredClone(good);
    v.records[2].role = 'derived'; v.records[2].transform = 'crop'; v.records[2].parents = ['r1'];
    refused(await run(v), 'manifest-ancestry');
  });
  await t.test('output alias guards preserve private manifest and asset bytes', async () => {
    await json(path, good);
    const before = await readFile(path);
    refused(cli('validate-manifest', ['--manifest', path, '--out', path]), 'manifest-output-alias');
    assert.deepEqual(await readFile(path), before);
    const alias = join(dir, 'alias.json'); await symlink(path, alias);
    refused(cli('validate-manifest', ['--manifest', path, '--out', alias]), 'manifest-output-alias');
    assert.deepEqual(await readFile(path), before);
    const assetPath = join(dir, good.records[0]!.path), assetBefore = await readFile(assetPath);
    refused(cli('validate-manifest', ['--manifest', path, '--out', assetPath]), 'manifest-output-alias');
    assert.deepEqual(await readFile(assetPath), assetBefore);
    const hardAlias = join(dir, 'hard-alias.json'); await link(path, hardAlias);
    refused(cli('validate-manifest', ['--manifest', path, '--out', hardAlias]), 'manifest-output-alias');
    assert.deepEqual(await readFile(path), before);
    await writeFile(path, '{');
    refused(cli('validate-manifest', ['--manifest', path, '--out', alias]), 'manifest-output-alias');
    assert.equal(await readFile(path, 'utf8'), '{', 'malformed private input must not be overwritten via a symlink');
  });
  await t.test('missing asset fails without echoing private path', async () => {
    const v = structuredClone(good); v.records[1]!.path = 'missing-private-asset.bin';
    const result = await run(v); refused(result, 'manifest-asset-unreadable');
    assert.doesNotMatch(result.stdout + result.stderr, /missing-private-asset/);
  });
  await t.test('malformed JSON, missing input and absent schema fail closed', async () => {
    await writeFile(path, '{'); refused(cli('validate-manifest', ['--manifest', path]), 'manifest-unreadable');
    refused(cli('validate-manifest', ['--manifest', join(dir, 'absent')]), 'manifest-unreadable');
    refused(await run(null), 'manifest-shape');
  });
});

test('metrics-contract', async (t) => {
  const { activityMetrics, sourceMetrics, mergeIntervals } = await load('metrics');
  await t.test('rates use non-target-active minutes versus wall listening hours; events merge inclusively', () => {
    const result = activityMetrics({ durationSeconds: 120, target: [[20, 30]], nonTarget: [[0, 10]],
      kept: [[0, 1], [1.5, 2], [21, 29]], unknown: [[40, 50]], rejected: [[60, 65]], mergeGapSeconds: 0.5 });
    assert.equal(result.falseKeepSeconds, 1.5);
    assert.equal(result.falseKeepSecondsPerNonTargetMinute, 9);
    assert.equal(result.falseKeepEvents, 1);
    assert.equal(result.falseKeepEventsPerListeningHour, 30);
    assert.equal(result.targetRecall, 0.8);
    assert.equal(result.onsetCutSeconds, 1);
    assert.equal(result.offsetCutSeconds, 1);
    assert.equal(result.latencySeconds, 1);
    assert.equal(result.unknownRate, 10 / 120);
    assert.equal(result.rejectionRate, 5 / 120);
    assert.deepEqual(mergeIntervals([[1, 2], [2.5, 3]], 0.5), [[1, 3]]);
    assert.equal(activityMetrics({ durationSeconds: 1, target: [], nonTarget: [], kept: [], mergeGapSeconds: 0 }).falseKeepSecondsPerNonTargetMinute, null);
  });
  await t.test('missed target contributes full cuts and null latency, not a zero-delay success', () => {
    const result = activityMetrics({ durationSeconds: 10, target: [[2, 4]], nonTarget: [], kept: [], mergeGapSeconds: 0 });
    assert.equal(result.targetRecall, 0); assert.equal(result.onsetCutSeconds, 2);
    assert.equal(result.offsetCutSeconds, 2); assert.equal(result.latencySeconds, null);
    assert.equal(result.missedTargetSegments, 1);
  });
  await t.test('independent sources only, absent SI-SDRi null, noOp diagnostic not rejection', () => {
    const target = [1, -1, 1, -1], interferer = [1, 1, -1, -1], mixture = [2, 0, 0, -2];
    assert.equal(sourceMetrics({ output: mixture, mixture, target, interferer, targetPresent: true, independentSources: false }).siSdriDb, null);
    const absent = sourceMetrics({ output: mixture, mixture, target, interferer, targetPresent: false, independentSources: true });
    assert.equal(absent.siSdriDb, null); assert.equal(absent.retention, null);
    const result = sourceMetrics({ output: mixture, mixture, target, interferer, targetPresent: true, independentSources: true });
    assert.ok(Math.abs(result.siSdriDb) < 1e-10); assert.ok(Math.abs(result.retention - 2) < 1e-10);
    assert.ok(Math.abs(result.leakage - 0.5) < 1e-10);
    assert.equal(result.noOp, true); assert.equal(result.qualityRejected, false);
    assert.equal(sourceMetrics({ output: [0, 0, 0, 0], mixture, target, interferer, targetPresent: true, independentSources: true }).siSdriDb, null);
    assert.throws(() => sourceMetrics({ output: [1], mixture, target, interferer, targetPresent: true, independentSources: true }));
  });
  await t.test('reject invalid support, malformed intervals and overlapping target labels', () => {
    assert.throws(() => activityMetrics({ durationSeconds: 0, target: [], nonTarget: [], kept: [], mergeGapSeconds: 0 }));
    assert.throws(() => activityMetrics({ durationSeconds: 10, target: [[0, 2]], nonTarget: [[1, 3]], kept: [], mergeGapSeconds: 0 }));
    assert.throws(() => mergeIntervals([[3, 2]], 0));
    assert.throws(() => mergeIntervals([[1, 2]], -1));
  });
});

test('policy-positive-negative', async (t) => {
  const { canonicalJson, policyDigest } = await load('check-policy-lock');
  const dir = await mkdtemp(join(tmpdir(), 'continuous-policy-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const proposal = JSON.parse(await readFile(join(tools, 'quality-policy.proposal.json'), 'utf8'));
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const trust = { schema: 'wesep-continuous/reviewers@1', reviewers: [{ id: 'isolated-fixture-only',
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }), scopes: ['continuous-quality-policy'] }] };
  const contract: any = structuredClone(proposal.contract);
  for (const key of Object.keys(contract.budgets)) contract.budgets[key] = 1;
  contract.sufficiency = { minimumSessionCount: 3, minimumListeningHours: 1, minimumNonTargetMinutes: 1,
    minimumTargetSeconds: 1, minimumEvents: 1, requiredScenarios: ['natural', 'synthetic'], confidenceLevel: 0.95,
    intervalMethod: 'session-cluster-bootstrap', minimumClusters: 3 };
  const policy: any = { ...proposal, status: 'locked', contract,
    lock: { version: contract.version, policySha256: policyDigest(contract), approval: 'approval.json' } };
  const receipt: any = { schema: 'wesep-continuous/approval@1', reviewerId: 'isolated-fixture-only',
    scope: 'continuous-quality-policy', decision: 'approved', approvedAt: '2026-12-30T00:00:00Z',
    version: contract.version, policySha256: policyDigest(contract) };
  const signature = sign(null, Buffer.from(canonicalJson(receipt)), privateKey).toString('base64');
  const approval = { ...receipt, signature };
  await json(join(dir, 'trust.json'), trust);
  const run = async (p = policy, a = approval, extra: string[] = []) => {
    await json(join(dir, 'policy.json'), p); await json(join(dir, 'approval.json'), a);
    return cli('check-policy-lock', ['--policy', join(dir, 'policy.json'), '--trust', join(dir, 'trust.json'), ...extra]);
  };
  await t.test('isolated fixture signed approval positive control; no scoring or test read', async () => {
    const r = await run(); assert.equal(r.status, 0, r.stderr);
    const report = JSON.parse(r.stdout); assert.equal(report.admitted, true);
    assert.equal(report.scoringStarted, false); assert.equal(report.testAudioRead, false);
  });
  const negatives: [string, string, (p: any, a: any) => void, string[]?][] = [
    ['pending proposal', 'policy-not-locked', p => { p.status = 'pending_review'; }],
    ['forged reviewer claim', 'policy-approval-invalid', (_p, a) => { a.reviewerId = 'untrusted'; }],
    ['forged signature', 'policy-approval-invalid', (_p, a) => { a.signature = Buffer.alloc(64).toString('base64'); }],
    ['threshold drift', 'policy-content-drift', p => { p.contract.budgets.maxUnknownRate = 0.25; }],
    ['lock version mismatch', 'policy-version-mismatch', p => { p.lock.version = 'future'; }],
    ['locked but incomplete budget', 'policy-budget-incomplete', p => { p.contract.budgets.maxUnknownRate = null; p.lock.policySha256 = policyDigest(p.contract); }],
    ['boolean budget is not numeric', 'policy-shape', p => { p.contract.budgets.maxUnknownRate = true; }],
    ['changed content plus rehashed lock still needs reapproval', 'policy-approval-invalid', p => { p.contract.budgets.maxUnknownRate = 0.25; p.lock.policySha256 = policyDigest(p.contract); }],
    ['test-set tuning', 'policy-test-tuning', () => {}, ['--operation', 'tune', '--split', 'test']],
    ['test read before retuning calibration', 'policy-test-tuning', () => {}, ['--operation', 'tune', '--test-access-record', join(dir, 'test-access.json')]],
    ['locked calibration tuning', 'policy-locked-tuning', () => {}, ['--operation', 'tune', '--split', 'calibration']],
    ['unknown operation', 'policy-operation', () => {}, ['--operation', 'score-anyway']],
  ];
  for (const [name, cause, mutate, extra] of negatives) await t.test(name, async () => {
    const p = structuredClone(policy), a = structuredClone(approval); mutate(p, a);
    refused(await run(p, a, extra), cause);
  });
  await t.test('missing receipt and invalid trust never admit', async () => {
    await json(join(dir, 'policy.json'), { ...policy, lock: { ...policy.lock, approval: 'absent.json' } });
    refused(cli('check-policy-lock', ['--policy', join(dir, 'policy.json'), '--trust', join(dir, 'trust.json')]), 'policy-approval-invalid');
    await json(join(dir, 'policy.json'), policy);
    refused(cli('check-policy-lock', ['--policy', join(dir, 'policy.json')]), 'policy-approval-invalid');
  });
  await t.test('pending policy is real review proposal with no invented thresholds', async () => {
    assert.equal(proposal.status, 'pending_review');
    assert.ok(Object.values(proposal.contract.budgets).every(v => v === null));
    refused(cli('check-policy-lock', ['--policy', join(tools, 'quality-policy.proposal.json')]), 'policy-not-locked');
  });
});

test('scope-and-privacy', async (t) => {
  const { assertPublicAudit } = await load('validate-manifest');
  await t.test('leakage injection rejected, allowlist cannot launder private payloads', () => {
    for (const payload of [{ audio: [0, 1] }, { embedding: [1, 2] }, { transcript: 'private words' },
      { source: { path: '/private/recording.wav' } }, { unknown: 'private' }, { records: [] },
      { constructor: { transcript: 'hidden' } }, { toString: { embedding: [1, 2] } },
      JSON.parse('{"__proto__":{"audio":[1,2]}}')]) {
      assert.throws(() => assertPublicAudit(payload));
    }
    assert.throws(() => assertPublicAudit({ metadataValid: true, corpusSufficient: false, support: { raw: { transcript: 'hidden' } } }));
  });
  const owner = 'task/gap-continuous-target-eval-contract';
  function checkScope(branch: string, paths: Iterable<string>) {
    if (branch !== owner) return false;
    for (const path of paths) {
      assert.match(path, /^(tools\/experiments\/continuous\/(?:manifest\.schema\.json|validate-manifest\.mjs|metrics\.mjs|quality-policy\.(?:schema|proposal)\.json|check-policy-lock\.mjs)|docs\/experiments\/continuous-target-filtering\.md|test\/continuous-eval-contract\.test\.ts|evidence\/continuous\/protocol-audit\.json|tasks\/gap-continuous-target-eval-contract\.md)$/);
      assert.doesNotMatch(path, /\.(wav|mp3|flac|onnx|npy|npz)$/i);
    }
    return true;
  }
  await t.test('scope guard rejects owner production writes without freezing future tasks', () => {
    assert.throws(() => checkScope(owner, ['src/index.ts']));
    assert.throws(() => checkScope(owner, ['package.json']));
    assert.equal(checkScope(owner, ['tools/experiments/continuous/metrics.mjs']), true);
    assert.equal(checkScope('task/unrelated-future-work', ['src/index.ts']), false);
  });
  await t.test('actual owner-task delta stays in declared offline scope with no private artifacts', async (context) => {
    const git = (...args: string[]) => {
      const result = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr || result.error?.message);
      return result.stdout.trim();
    };
    const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
    if (branch !== owner) {
      context.diagnostic(`scope evaluated=false branch=${branch}; task-delta audit belongs only to ${owner}`);
      context.skip('not-applicable: another task may legitimately modify production files');
      return;
    }
    const paths = new Set([...git('diff', '--name-only', 'develop...HEAD').split('\n'),
      ...git('diff', '--name-only', 'HEAD').split('\n'),
      ...git('ls-files', '--others', '--exclude-standard').split('\n')].filter(Boolean));
    assert.equal(checkScope(branch, paths), true);
    context.diagnostic(`scope evaluated=true branch=${branch} paths=${paths.size}`);
  });
  await t.test('committed aggregate audit remains public on every branch', async () => {
    const audit = JSON.parse(await readFile(join(root, 'evidence/continuous/protocol-audit.json'), 'utf8'));
    assertPublicAudit(audit);
  });
});
