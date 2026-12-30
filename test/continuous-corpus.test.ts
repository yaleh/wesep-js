import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const tool = (name: string) => join(root, 'tools/experiments/continuous', name + '.mjs');
const sha = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
const json = (p: string, v: unknown) => writeFile(p, JSON.stringify(v, null, 2) + '\n');
const load = (name: string): Promise<any> => import(tool(name));
const scenes = ['silence', 'environment', 'P0', 'P1', 'P2', 'P3', 'P4', 'return'];
function cli(name: string, args: string[]) {
  return spawnSync(process.execPath, [tool(name), ...args], { cwd: root, encoding: 'utf8' });
}
async function fixture(dir: string, sufficiency: Record<string, number> = {}) {
  const { canonicalJson, policyDigest } = await load('check-policy-lock');
  const policy = JSON.parse(await readFile(join(root, 'tools/experiments/continuous/quality-policy.proposal.json'), 'utf8'));
  policy.status = 'locked';
  for (const key of Object.keys(policy.contract.budgets)) policy.contract.budgets[key] = 0.5;
  Object.assign(policy.contract.sufficiency, { minimumSessionCount: 1, minimumListeningHours: 0.001,
    minimumNonTargetMinutes: 0.01, minimumTargetSeconds: 1, minimumEvents: 1, minimumClusters: 1,
    confidenceLevel: 0.95, intervalMethod: 'session-cluster-bootstrap', ...sufficiency });
  const digest = policyDigest(policy.contract);
  policy.lock = { version: policy.contract.version, policySha256: digest, approval: 'approval.json' };
  // Isolated fixture authority only, never an approval for real assets.
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const receipt = { schema: 'wesep-continuous/approval@1', reviewerId: 'fixture',
    scope: 'continuous-quality-policy', decision: 'approved', approvedAt: '2026-01-01T00:00:00Z',
    version: policy.contract.version, policySha256: digest };
  await json(join(dir, 'approval.json'), { ...receipt, signature: sign(null, Buffer.from(canonicalJson(receipt)), privateKey).toString('base64') });
  await json(join(dir, 'trust.json'), { schema: 'wesep-continuous/reviewers@1', reviewers: [{ id: 'fixture',
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }), scopes: ['continuous-quality-policy'] }] });
  await json(join(dir, 'policy.json'), policy);
  const records: any[] = [], labels: any[] = [];
  for (const [i, split] of ['enrollment', 'calibration', 'test'].entries()) {
    for (const family of (split === 'enrollment' ? ['natural'] : ['natural', 'synthetic'])) {
      const id = `r${i}-${family}`, source = `r${i}-natural`;
      await writeFile(join(dir, id + '.bin'), id);
      records.push({ id, role: family === 'synthetic' ? 'derived' : 'raw', split, scenario: family,
        path: id + '.bin', sha256: sha(id), sampleRate: 10, totalSamples: 100,
        range: { start: 0, end: 100 }, ancestorRecordingIds: [`a${i}`], originalSessionIds: [`s${i}`],
        parents: family === 'synthetic' ? [source] : [], transform: family === 'synthetic' ? 'mix' : null,
        targetId: 'target', speakerIds: ['target', 'other-a', 'other-b'], identityConfirmed: true,
        enrollmentSourceIds: split === 'enrollment' ? [] : ['r0-natural'], independentSourceIds: [],
        annotations: { target: [[1, 3]], nonTarget: [[4, 6]] } });
      labels.push({ recordId: id, language: 'zh', reliable: true, provenance: 'isolated-owner-label-fixture',
        uncertain: [], scenes: split === 'enrollment' ? [] : scenes.map((kind, k) => ({ kind, range: [k, k + 1] })) });
    }
  }
  const input = { schema: 'wesep-continuous/corpus-input@1', manifest: { schema: 'wesep-continuous/manifest@1', records },
    labels, declaredSessionCount: 3, oracleReferences: [] };
  await json(join(dir, 'input.json'), input);
  return { input, policy };
}
function buildArgs(dir: string, dest = 'private') {
  return ['--manifest', join(dir, 'input.json'), '--policy', join(dir, 'policy.json'),
    '--trust', join(dir, 'trust.json'), '--private-out', join(dir, dest)];
}
function rejected(result: ReturnType<typeof cli>, cause: string) {
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, new RegExp(`CAUSE=${cause}(?:\\s|$)`));
  const audit = JSON.parse(result.stdout);
  assert.equal(audit.corpusSufficient, false);
  assert.equal(audit.scoringStarted, false);
}

test('corpus-contract: dedicated builder and auditor expose the versioned freeze API', async () => {
  const builder = await readFile(tool('build-corpus'), 'utf8').catch(() => '');
  assert.match(builder, /export async function buildCorpus/, 'versioned deterministic corpus builder must exist');
  assert.equal(typeof (await load('audit-corpus')).auditCorpus, 'function');
});

test('corpus-negative-controls', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'continuous-corpus-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { input } = await fixture(dir);
  await t.test('positive: signed fixture policy, original-session splits and complete stratified scene matrix', async () => {
    const result = cli('build-corpus', buildArgs(dir));
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.status, 'frozen'); assert.equal(report.corpusSufficient, true);
    assert.equal(report.support.originalSessions, 3);
    assert.equal(report.support.bySplit.test.synthetic.clusters, 1);
    const audit = cli('audit-corpus', ['--manifest', join(dir, 'private/manifest.json'), '--policy', join(dir, 'policy.json'), '--trust', join(dir, 'trust.json')]);
    assert.equal(audit.status, 0, audit.stderr);
  });
  const mutations: [string, string, (v: any) => void][] = [
    ['wrong SHA', 'manifest-sha-mismatch', v => { v.manifest.records[1].sha256 = '0'.repeat(64); }],
    ['test-session reference', 'manifest-split-leakage', v => { v.manifest.records[0].originalSessionIds = ['s2']; }],
    ['shared ancestor', 'manifest-split-leakage', v => { for (const i of [3, 4]) v.manifest.records[i].ancestorRecordingIds = ['a1', 'a2']; }],
    ['synthetic windows cannot inflate sessions', 'corpus-session-count', v => { v.declaredSessionCount = 5; }],
    ['derived source cannot invent original sessions', 'corpus-session-lineage', v => {
      v.manifest.records[2].originalSessionIds.push('invented-session'); v.declaredSessionCount = 4;
    }],
    ['oracle mixed into actual enrollment', 'corpus-oracle-reference', v => { v.oracleReferences = [{ recordId: 'r2-natural', referenceId: 'r0-natural' }]; }],
    ['identity unconfirmed', 'manifest-identity', v => { v.manifest.records[1].identityConfirmed = false; }],
    ['unreliable labels', 'corpus-labels-unreliable', v => { v.labels[1].reliable = false; }],
    ['uncertain labels excluded', 'corpus-labels-unreliable', v => { v.labels[1].uncertain = [[1, 2]]; }],
    ['label provenance absent', 'corpus-labels', v => { v.labels[1].provenance = ''; }],
    ['scene matrix missing', 'corpus-insufficient-evidence', v => { v.labels[3].scenes = []; v.labels[4].scenes = []; }],
    ['synthetic scenes cannot replace natural scene coverage', 'corpus-insufficient-evidence', v => { v.labels[1].scenes = []; v.labels[3].scenes = []; }],
  ];
  for (const [name, cause, mutate] of mutations) await t.test(name, async () => {
    const value = structuredClone(input); mutate(value); await json(join(dir, 'input.json'), value);
    rejected(cli('build-corpus', buildArgs(dir, 'draft-' + mutations.findIndex(x => x[0] === name))), cause);
  });
  await json(join(dir, 'input.json'), input);
  await t.test('oracle remains separate and same-session explicit oracle cannot supply actual enrollment', async () => {
    const value = structuredClone(input);
    value.oracleReferences = [{ recordId: 'r2-natural', referenceId: 'r2-synthetic' }] as any;
    await json(join(dir, 'input.json'), value);
    assert.equal(cli('build-corpus', buildArgs(dir, 'oracle')).status, 0);
  });
  await t.test('frozen digest and policy binding are rederived, not trusted', async () => {
    const path = join(dir, 'private/manifest.json');
    const frozen = JSON.parse(await readFile(path, 'utf8'));
    frozen.content.labels[1].reliable = false; await json(join(dir, 'tampered.json'), frozen);
    rejected(cli('audit-corpus', ['--manifest', join(dir, 'tampered.json'), '--policy', join(dir, 'policy.json'), '--trust', join(dir, 'trust.json')]), 'corpus-content-drift');
  });
  await t.test('duplicate raw bytes and renamed sessions cannot satisfy independent support', async () => {
    const isolated = await mkdtemp(join(tmpdir(), 'corpus-duplicate-'));
    try {
      const { input: v } = await fixture(isolated, { minimumSessionCount: 2, minimumClusters: 2 });
      rejected(cli('build-corpus', buildArgs(isolated, 'baseline')), 'corpus-insufficient-evidence');
      for (const i of [1, 2, 3, 4]) {
        const row = structuredClone(v.manifest.records[i]);
        row.id += '-duplicate'; row.originalSessionIds = ['duplicate-session-' + row.split];
        if (row.parents.length) row.parents = row.parents.map((id: string) => id + '-duplicate');
        v.manifest.records.push(row);
        v.labels.push({ ...structuredClone(v.labels[i]), recordId: row.id });
      }
      v.declaredSessionCount = 5; await json(join(isolated, 'input.json'), v);
      rejected(cli('build-corpus', buildArgs(isolated, 'duplicated')), 'corpus-insufficient-evidence');
    } finally { await rm(isolated, { recursive: true, force: true }); }
  });
  await t.test('gain variants do not multiply original listening, labels or events', async () => {
    const isolated = await mkdtemp(join(tmpdir(), 'corpus-gain-'));
    try {
      const { input: v } = await fixture(isolated, { minimumListeningHours: 15 / 3600, minimumTargetSeconds: 3,
        minimumNonTargetMinutes: 3 / 60, minimumEvents: 2 });
      rejected(cli('build-corpus', buildArgs(isolated, 'baseline')), 'corpus-insufficient-evidence');
      for (const i of [1, 2, 3, 4]) {
        const parent = v.manifest.records[i], row = structuredClone(parent);
        row.id += '-gain'; row.role = 'derived'; row.parents = [parent.id]; row.transform = 'gain';
        row.path = row.id + '.bin'; row.sha256 = sha(row.id); await writeFile(join(isolated, row.path), row.id);
        v.manifest.records.push(row); v.labels.push({ ...structuredClone(v.labels[i]), recordId: row.id });
      }
      await json(join(isolated, 'input.json'), v);
      const result = cli('build-corpus', buildArgs(isolated, 'variants'));
      rejected(result, 'corpus-insufficient-evidence');
      for (const split of ['calibration', 'test']) for (const family of ['natural', 'synthetic']) {
        const s = JSON.parse(result.stdout).support.bySplit[split][family];
        assert.equal(s.listeningSeconds, 10); assert.equal(s.targetSeconds, 2); assert.equal(s.events, 1);
      }
    } finally { await rm(isolated, { recursive: true, force: true }); }
  });
  await t.test('synthetic ancestry stays synthetic through gain descendants', async () => {
    const v=structuredClone(input), parent=v.manifest.records[2], row=structuredClone(parent);
    row.id+='-relabeled';row.parents=[parent.id];row.transform='gain';row.scenario='natural';
    v.manifest.records.push(row);v.labels.push({...structuredClone(v.labels[2]),recordId:row.id});
    await json(join(dir,'input.json'),v);
    rejected(cli('build-corpus',buildArgs(dir,'transitive-synthetic')),'corpus-synthetic-lineage');
    await json(join(dir,'input.json'),input);
  });
  await t.test('multi-source mixtures join independent raw sessions into one cluster', async () => {
    const isolated=await mkdtemp(join(tmpdir(),'corpus-clusters-'));
    try {
      const {input:v}=await fixture(isolated,{minimumClusters:2});
      for(const split of ['calibration','test']) {
        const parent=v.manifest.records.find((r:any)=>r.split===split&&r.role==='raw')!;
        const row=structuredClone(parent);row.id+='-second';row.path=row.id+'.bin';row.sha256=sha(row.id);
        row.originalSessionIds=[row.id];row.ancestorRecordingIds=[row.id];
        await writeFile(join(isolated,row.path),row.id);v.manifest.records.push(row);
        const label=v.labels.find((l:any)=>l.recordId===parent.id)!;v.labels.push({...structuredClone(label),recordId:row.id});
        const mix=v.manifest.records.find((r:any)=>r.split===split&&r.scenario==='synthetic')!;
        mix.parents.push(row.id);mix.originalSessionIds.push(row.id);mix.ancestorRecordingIds.push(row.id);
      }
      v.declaredSessionCount=5;await json(join(isolated,'input.json'),v);
      const result=cli('build-corpus',buildArgs(isolated));rejected(result,'corpus-insufficient-evidence');
      for(const split of ['calibration','test']) {
        assert.equal(JSON.parse(result.stdout).support.bySplit[split].natural.clusters,2);
        assert.equal(JSON.parse(result.stdout).support.bySplit[split].synthetic.clusters,1);
      }
    } finally {await rm(isolated,{recursive:true,force:true});}
  });
  await t.test('startup, malformed input and missing assets refuse with sanitized causes', async () => {
    await writeFile(join(dir, 'input.json'), '{'); rejected(cli('build-corpus', buildArgs(dir, 'broken')), 'corpus-input');
    await json(join(dir, 'input.json'), input); await rm(join(dir, 'r1-natural.bin'));
    rejected(cli('build-corpus', buildArgs(dir, 'missing')), 'manifest-asset-unreadable');
  });
});

test('two-freezes-same-digest: fixture deterministic content and explicit real-input requirement', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'corpus-two-freezes-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await fixture(dir);
  for (const dest of ['one', 'two']) assert.equal(cli('build-corpus', buildArgs(dir, dest)).status, 0);
  const a = JSON.parse(await readFile(join(dir, 'one/manifest.json'), 'utf8'));
  const b = JSON.parse(await readFile(join(dir, 'two/manifest.json'), 'utf8'));
  const { canonicalJson } = await load('check-policy-lock');
  assert.equal(a.contentSha256, sha(canonicalJson(a.content)));
  assert.equal(a.contentSha256, b.contentSha256);
  assert.deepEqual(await readFile(join(dir, 'one/labels.json')), await readFile(join(dir, 'two/labels.json')));
  // Explicit skip is not real-data acceptance. The worker must run with real inputs for AC5.
  await t.test('real-authorized-input-two-freezes', { skip: !process.env.WESEP_CONTINUOUS_MANIFEST }, async () => {
    assert.ok(process.env.WESEP_CONTINUOUS_MANIFEST && process.env.WESEP_CONTINUOUS_POLICY,
      'real authorized corpus input and policy required; fixture parity alone does not satisfy AC5');
    const args = ['--manifest', process.env.WESEP_CONTINUOUS_MANIFEST!, '--policy', process.env.WESEP_CONTINUOUS_POLICY!];
    if (process.env.WESEP_CONTINUOUS_TRUST) args.push('--trust', process.env.WESEP_CONTINUOUS_TRUST);
    const reports = [], exits = [];
    for (const dest of ['real-one', 'real-two']) {
      const result = cli('build-corpus', [...args, '--private-out', join(dir, dest)]);
      exits.push(result.status);
      const frozen = JSON.parse(await readFile(join(dir, dest, 'manifest.json'), 'utf8'));
      assert.equal(frozen.contentSha256, sha(canonicalJson(frozen.content))); reports.push(frozen.contentSha256);
    }
    assert.equal(reports[0], reports[1]);
    t.diagnostic(`real content digests equal=${reports[0] === reports[1]}; build exits=${exits.join(',')}; digest=${reports[0]}`);
    assert.deepEqual(exits, [0, 0], 'real frozen completion required; equal draft digests do not satisfy AC5');
  });
});

test('policy-and-privacy', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'corpus-privacy-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { input } = await fixture(dir);
  await t.test('pending review permits private draft only, never scoring or sufficiency', async () => {
    const pending = join(root, 'tools/experiments/continuous/quality-policy.proposal.json');
    const args = buildArgs(dir, 'pending'); args[3] = pending;
    const result = cli('build-corpus', args); rejected(result, 'policy-not-locked');
    assert.equal(JSON.parse(result.stdout).status, 'draft');
    const frozen = JSON.parse(await readFile(join(dir, 'pending/manifest.json'), 'utf8'));
    assert.equal(typeof frozen.contentSha256, 'string');
    rejected(cli('audit-corpus', ['--manifest', join(dir, 'pending/manifest.json'), '--policy', pending]), 'policy-not-locked');
  });
  await t.test('public allowlist rejects private payload injection and prototype keys', async () => {
    const { assertPublicCorpusAudit } = await load('audit-corpus');
    const report = JSON.parse(cli('build-corpus', buildArgs(dir, 'clean')).stdout);
    assertPublicCorpusAudit(report);
    for (const field of ['path', 'transcript', 'embedding', 'labels', 'constructor', '__proto__']) {
      assert.throws(() => assertPublicCorpusAudit(JSON.parse(JSON.stringify(report).replace(/}$/, `,"${field}":"PRIVATE_SENTINEL"}`))));
    }
    assert.doesNotMatch(JSON.stringify(report), /isolated-owner|other-a|r1-natural|PRIVATE_SENTINEL/);
  });
  await t.test('output paths cannot alias private inputs or enter tracked repository', async () => {
    const before = await readFile(join(dir, 'input.json'));
    rejected(cli('build-corpus', [...buildArgs(dir, 'alias'), '--out', join(dir, 'input.json')]), 'corpus-output-alias');
    await symlink(join(dir, 'input.json'), join(dir, 'alias.json'));
    rejected(cli('build-corpus', [...buildArgs(dir, 'alias2'), '--out', join(dir, 'alias.json')]), 'corpus-output-alias');
    assert.deepEqual(await readFile(join(dir, 'input.json')), before);
    const args = buildArgs(dir); args[7] = join(root, 'evidence/continuous/private-forbidden');
    rejected(cli('build-corpus', args), 'corpus-private-output-in-repo');
    args[7] = join(root, '..private-forbidden');
    rejected(cli('build-corpus', args), 'corpus-private-output-in-repo');
  });
  await t.test('plain protocol manifests preserve unknown labels as draft, never invent reliable truth', async () => {
    await json(join(dir, 'input.json'), input.manifest);
    rejected(cli('build-corpus', buildArgs(dir, 'plain')), 'corpus-labels-unreliable');
    const frozen = JSON.parse(await readFile(join(dir, 'plain/manifest.json'), 'utf8'));
    assert.ok(frozen.content.labels.every((label: any) => label.reliable === false));
  });
  await t.test('actual changed-content privacy scan plus discriminating injection control', async () => {
    const { checkRepositoryDelta, assertPublicCorpusAudit } = await load('audit-corpus');
    assertPublicCorpusAudit(JSON.parse(await readFile(join(root, 'evidence/continuous/corpus-audit.json'), 'utf8')));
    const scan = await checkRepositoryDelta(root);
    if (scan.evaluated) assert.ok(scan.checkedFiles > 0, 'actual task delta must be evaluated, not empty');
    else { assert.equal(scan.reason, 'not-owner-task-branch'); t.diagnostic('delta scope not applicable to another branch; committed audit privacy still checked'); }
    assert.equal(scan.ok, true, JSON.stringify(scan));
    assert.equal((await checkRepositoryDelta(root, [{ path: 'src/private.ts', bytes: 'safe' }])).ok, false);
    assert.equal((await checkRepositoryDelta(root, [{ path: 'evidence/continuous/leak.json', bytes: '{"records":[{"path":"/private/audio.wav"}]}' }])).ok, false);
    assert.equal((await checkRepositoryDelta(root, [{ path: 'evidence/continuous/leak.wav', bytes: 'RIFF' }])).ok, false);
    assert.equal((await checkRepositoryDelta(root, [{ path: 'tools/experiments/continuous/private-input.json', bytes: JSON.stringify(input) }])).ok, false);
    assert.equal((await checkRepositoryDelta(root, [{ path: 'tools/experiments/continuous/private.m4a', bytes: 'MEDIA' }])).ok, false);
  });
});
