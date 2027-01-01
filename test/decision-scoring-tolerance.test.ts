import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
// @ts-expect-error Experimental JavaScript is tested behaviorally.
import { expandKept, computeTolerance, makeToleranceReport, assertToleranceReport, POLICY } from '../tools/experiments/cascade/score-decision-tolerance.mjs';
// @ts-expect-error Experimental JavaScript is tested behaviorally.
import { verifyToleranceReport } from '../tools/experiments/cascade/check-decision-scoring-tolerance.mjs';
// @ts-expect-error Existing offline digest helper.
import { digest } from '../tools/experiments/continuous/activity-policy.mjs';

const root = resolve(import.meta.dirname, '..');
const cli = (file: string, args: string[]) => spawnSync(process.execPath, [resolve(root, 'tools/experiments/cascade', file), ...args], { cwd: root, encoding: 'utf8' });
const bindings = { scoredSha256: 'a'.repeat(64), labelsSha256: 'b'.repeat(64), originalReportSha256: 'c'.repeat(64) };
function fixture() {
  const rows = [
    { id: 'p0-short', scene: 'P0', target: [[0, 2]], kept: [[.5, 1.5]] },
    { id: 'p0-long', scene: 'P0', target: [[0, 8]], kept: [[.5, 7.5]] },
    { id: 'p3', scene: 'P3', target: [[0, 4]], kept: [[2, 4]] },
  ];
  const content = { manifest: rows.map(r => ({ id: r.id, scene: r.scene, split: 'heldout', durationSamples: 160000 })),
    labels: rows.map(r => ({ recordId: r.id, target: r.target, nonTarget: [[8, 10]], unknown: [] })) };
  const frozen = { content, contentSha256: digest(content) };
  const scored = { split: 'heldout', records: rows.map(r => ({ id: r.id,
    baseline: { kept: [[0, 10]], unknown: [] },
    contract: { frames: 160000, sampleRate: 16000, segments: [
      ...r.kept.map(([a, b]) => ({ start: a! * 16000, end: b! * 16000, state: 'target' })),
      { start: 128000, end: 144000, state: 'unknown' },
    ] },
  })) };
  return { scored, frozen };
}
function rehash(report: Record<string, unknown>) {
  const { reportSha256: _, ...body } = report;
  return { ...body, reportSha256: digest(body) };
}
async function sandbox(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(resolve(tmpdir(), 'decision-tolerance-'));
  try { await run(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('expansion-and-clipping: union, endpoints, empty keeps and no cross-record credit', () => {
  assert.deepEqual(expandKept([[.1, .2], [.8, .9], [1.8, 2]], 2, .5), [[0, 2]]);
  assert.deepEqual(expandKept([[.1, .2]], 1, .5), [[0, .7]]);
  assert.deepEqual(expandKept([[.8, 1]], 1, .5), [[.30000000000000004, 1]]);
  assert.deepEqual(expandKept([], 1, .5), []);
  assert.throws(() => expandKept([[0, 2]], 1, .5), /interval/);
  assert.throws(() => expandKept([[0, 1]], 1, -.5), /tau/);
  const { scored, frozen } = fixture();
  scored.records[0]!.contract.segments = [];
  const result = computeTolerance(scored, frozen);
  assert.equal(result.points.clusterNormalized[0].toleranceRecall, 0);
});

test('P0-subset: duration-weighted and excludes P3; missing support is null and no_go', () => {
  const { scored, frozen } = fixture();
  const result = computeTolerance(scored, frozen);
  assert.equal(result.comparison.clusterNormalized.rawRecallP0, .8);
  assert.equal(result.comparison.clusterNormalized.toleranceRecallP0, 1);
  assert.equal(result.comparison.clusterNormalized.p0TargetSeconds, 10);
  assert.equal(result.comparison.clusterNormalized.toleranceRecall, 12.5 / 14);
  const noP0 = structuredClone(frozen);
  noP0.content.manifest.forEach(r => { r.scene = 'P3'; });
  noP0.contentSha256 = digest(noP0.content);
  const report = makeToleranceReport(scored, noP0, bindings);
  assert.equal(report.comparison.clusterNormalized.toleranceRecallP0, null);
  assert.equal(report.decision, 'no_go');
  const noTarget = structuredClone(frozen);
  noTarget.content.labels.forEach(r => { r.target = []; });
  noTarget.contentSha256 = digest(noTarget.content);
  assert.equal(makeToleranceReport(scored, noTarget, bindings).comparison.clusterNormalized.rawRecall, null);
});

test('raw-and-tolerance-side-by-side: same tau, raw false acceptance/unknown/severe unchanged', () => {
  const { scored, frozen } = fixture();
  const report = makeToleranceReport(scored, frozen, bindings);
  const a = report.comparison.clusterNormalized, b = report.comparison.windowThreshold;
  assert.equal(a.rawRecall, 10 / 14);
  assert.equal(a.toleranceRecall, 12.5 / 14);
  assert.equal(b.rawRecall, 1);
  assert.equal(b.toleranceRecall, 1);
  assert.equal(a.falseAcceptSeconds, 0);
  assert.equal(b.falseAcceptSeconds, 6);
  assert.equal(a.unknownRate, .1);
  assert.equal(a.falseAcceptEvents, 0);
  assert.equal(b.severeWrongPersonCases, 3);
  assert.equal(report.rawRecallDelta.candidateMinusBaseline, 10 / 14 - 1);
  assert.equal(report.decision, 'no_go');
  assert.equal(report.deploymentGo, false);
  assert.doesNotThrow(() => verifyToleranceReport(report, scored, frozen, bindings));
  assert.ok(computeTolerance(scored, frozen).points.windowThreshold.length >= 3);
});

test('fixed-floors: go at inclusive floors; false acceptance regression and misses are no_go', () => {
  const { scored, frozen } = fixture();
  scored.records.forEach(r => { r.contract.segments = [{ start: 0, end: 128000, state: 'target' }]; });
  assert.equal(makeToleranceReport(scored, frozen, bindings).decision, 'go');
  scored.records[0]!.baseline.kept = [];
  scored.records[0]!.contract.segments.push({ start: 128000, end: 160000, state: 'target' });
  // Remove all baseline false acceptance, but leave candidate's false acceptance.
  scored.records.forEach(r => { r.baseline.kept = [[0, 8]]; });
  assert.equal(makeToleranceReport(scored, frozen, bindings).decision, 'no_go');
  assert.equal(POLICY.floors.overall, .95);
  assert.equal(POLICY.floors.P0, .97);
});

test('inclusive-floors: exact .95 overall and .97 P0 pass, one sample below either fails', () => {
  const { scored, frozen } = fixture();
  frozen.content.manifest.forEach(r => { r.durationSamples = 1600000; });
  frozen.content.labels.forEach((r, i) => { r.target = i < 2 ? [[0, 100]] : []; r.nonTarget = []; });
  frozen.content.manifest[1]!.scene = 'P3';
  scored.records.forEach((r, i) => {
    r.baseline = { kept: [[0, 100]], unknown: [] };
    r.contract = { frames: 1600000, sampleRate: 16000, segments: i < 2
      ? [{ start: 8000, end: (i === 0 ? 96.5 : 92.5) * 16000, state: 'target' }] : [] };
  });
  frozen.contentSha256 = digest(frozen.content);
  const exact = makeToleranceReport(scored, frozen, bindings);
  assert.equal(exact.comparison.clusterNormalized.toleranceRecall, .95);
  assert.equal(exact.comparison.clusterNormalized.toleranceRecallP0, .97);
  assert.equal(exact.decision, 'go');
  scored.records[1]!.contract.segments[0]!.end--;
  assert.equal(makeToleranceReport(scored, frozen, bindings).decision, 'no_go');
  scored.records[1]!.contract.segments[0]!.end += 2;
  scored.records[0]!.contract.segments[0]!.end--;
  const belowP0 = makeToleranceReport(scored, frozen, bindings);
  assert.equal(belowP0.floorReadings.clusterNormalized.overall, true);
  assert.equal(belowP0.floorReadings.clusterNormalized.P0, false);
  assert.equal(belowP0.decision, 'no_go');
});

test('malformed-input: duplicate/missing records, duration mismatch and changed frozen labels fail closed', () => {
  const { scored, frozen } = fixture();
  assert.throws(() => computeTolerance({ ...scored, records: [] }, frozen), /coverage/);
  assert.throws(() => computeTolerance({ ...scored, records: [scored.records[0], scored.records[0]] }, frozen), /coverage/);
  const mismatch = structuredClone(scored); mismatch.records[0]!.contract.frames = 1;
  assert.throws(() => computeTolerance(mismatch, frozen), /duration/);
  const changed = structuredClone(frozen); changed.content.labels[0]!.target = [];
  assert.throws(() => computeTolerance(scored, changed), /frozen/);
});

test('sample-duration-regression: valid 1001-sample records must not round-trip through seconds', () => {
  const { scored, frozen } = fixture();
  frozen.content.manifest.forEach(r => { r.durationSamples = 1001; });
  frozen.content.labels.forEach(r => { r.target = [[0, 1001 / 16000]]; r.nonTarget = []; });
  frozen.contentSha256 = digest(frozen.content);
  scored.records.forEach(r => {
    r.baseline = { kept: [[0, 1001 / 16000]], unknown: [] };
    r.contract = { frames: 1001, sampleRate: 16000, segments: [{ start: 0, end: 1001, state: 'target' }] };
  });
  assert.notEqual((1001 / 16000) * 16000, 1001);
  const result = computeTolerance(scored, frozen);
  assert.equal(result.comparison.clusterNormalized.rawRecall, 1);
  assert.equal(result.comparison.clusterNormalized.toleranceRecall, 1);
});

test('tampered-tau: rehashed report and CLI override are both nonzero rejected', async () => sandbox(async dir => {
  const { scored, frozen } = fixture();
  const report = makeToleranceReport(scored, frozen, bindings);
  report.policy.tauSeconds = .6;
  const forged = rehash(report);
  assert.throws(() => verifyToleranceReport(forged, scored, frozen, bindings), /policy/);
  await writeFile(resolve(dir, 'report.json'), JSON.stringify(forged));
  const check = cli('check-decision-scoring-tolerance.mjs', ['--report', resolve(dir, 'report.json'), '--private', dir]);
  assert.notEqual(check.status, 0); assert.match(check.stderr, /policy/);
  const score = cli('score-decision-tolerance.mjs', ['--scored', '/missing', '--labels', '/missing', '--tau', '.6', '--out', resolve(dir, 'decision-scoring-tolerance.json')]);
  assert.notEqual(score.status, 0); assert.match(score.stderr, /tau/);
}));

test('eval-selection-negative: rehashed selection claim and evaluation tuning flag nonzero rejected', async () => sandbox(async dir => {
  const { scored, frozen } = fixture();
  const report = makeToleranceReport(scored, frozen, bindings);
  report.policy.selection = 'eval';
  await writeFile(resolve(dir, 'report.json'), JSON.stringify(rehash(report)));
  const check = cli('check-decision-scoring-tolerance.mjs', ['--report', resolve(dir, 'report.json'), '--private', dir]);
  assert.notEqual(check.status, 0); assert.match(check.stderr, /policy/);
  const score = cli('score-decision-tolerance.mjs', ['--selection-split', 'heldout']);
  assert.notEqual(score.status, 0); assert.match(score.stderr, /selection-split/);
}));

test('private-recomputation: forged aggregate with valid digest cannot pass; absence is not public-only success', async () => sandbox(async dir => {
  const { scored, frozen } = fixture();
  const report = makeToleranceReport(scored, frozen, bindings);
  report.comparison.clusterNormalized.toleranceRecall = .9;
  assert.throws(() => verifyToleranceReport(rehash(report), scored, frozen, bindings), /recompute/);
  const valid = makeToleranceReport(scored, frozen, bindings);
  await writeFile(resolve(dir, 'report.json'), JSON.stringify(valid));
  const check = cli('check-decision-scoring-tolerance.mjs', ['--report', resolve(dir, 'report.json'), '--private', dir]);
  assert.notEqual(check.status, 0); assert.match(check.stderr, /ENOENT/);
}));

test('scope-and-privacy: closed report schema, fixed review exception, and read-only production dependencies', async () => {
  const { scored, frozen } = fixture();
  const report = makeToleranceReport(scored, frozen, bindings);
  assert.doesNotThrow(() => assertToleranceReport(report));
  assert.throws(() => assertToleranceReport(rehash({ ...report, embedding: [1, 0] })), /public/);
  assert.throws(() => assertToleranceReport(rehash({ ...report, privatePath: '/private/example' })), /public/);
  assert.equal(report.ownerReview.acceptedFragments.length, 4);
  assert.doesNotMatch(JSON.stringify(report), /embedding|\/home\/|\/data\/|windows|clusters|privatePath/);
  for (const file of ['score-decision-tolerance.mjs', 'check-decision-scoring-tolerance.mjs']) {
    const source = await readFile(resolve(root, 'tools/experiments/cascade', file), 'utf8');
    assert.doesNotMatch(source, /onnxruntime|InferenceSession|scoreDataset|selectConfig|spawn|execFile/);
  }
  // Shipped aggregate is checked when present; the first red-first run has none.
  const publicPath = resolve(root, 'evidence/cascade/decision-scoring-tolerance.json');
  const shipped = await readFile(publicPath, 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; });
  if (shipped !== null) assertToleranceReport(JSON.parse(shipped));
});
