import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
// @ts-expect-error additive offline measurement tool has no declaration file
import { PROTOCOL, contrast, decide, freezeSelection, protocolState, polarity, composition, groupedCI, ROOT, PUBLIC, inspectReport } from '../tools/experiments/cascade/output-domain-precheck-matched-negatives.mjs';
const block = (i: number, positive: boolean, groups = 12) => ({ id: String(i), corpus: 'owner', recording: 'same', language: 'zh',
  group: `g${i % groups}`, split: 'heldout', full: true, unknown: false, turn: true,
  targetSupportRatio: positive ? .5 : 0, otherSupportRatio: .5,
  cosIn: i % 2, cosOut: positive ? 1 : 0, nearSilent: false });
const cohort = (groups = 12) => Array.from({ length: 120 }, (_, i) => block(i, i < 60, groups));
const adequate = () => ({ positive: { n: 60 }, negative: { n: 60 }, groups: 12, status: 'measured',
  cosIn: .8, cosOut: .9, difference: .1, headroom: .2, ci95: { difference: [.01, .2] }, ciUse: 'decision-eligible' });

test('(a) headroom < 0.05 => criterion_inapplicable, not no_go or data_insufficient', () => {
  const c = adequate(); c.cosIn = .98; c.headroom = 1 - c.cosIn;
  assert.equal(decide(c, 60).value, 'criterion_inapplicable');
  assert.match(decide(c, 60).meaning, /固定增量判据/);
});
test('(b) headroom >= 0.05 and grouped delta CI lower > 0 => go', () => {
  assert.equal(decide(adequate(), 60).value, 'go');
  const low = adequate(); low.cosOut = .79;
  assert.equal(decide(low, 60).value, 'no_go');
  assert.equal(contrast(cohort(), 'C1').ciUse, 'decision-eligible');
});
test('(c) headroom >= 0.05 and CI contains zero => no_go', () => {
  const c = adequate(); c.ci95.difference = [-.01, .2];
  assert.equal(decide(c, 60).value, 'no_go');
});
test('(d) either contrast side n < 30 => suppressed AUROC and named data_insufficient', () => {
  const c = contrast(cohort().filter((r: any) => r.targetSupportRatio > 0 || Number(r.id) < 89), 'C1');
  assert.equal(c.negative.n, 29); assert.equal(c.cosIn, null); assert.equal(c.cosOut, null);
  assert.equal(c.headroom, null); assert.equal(decide(c, 29).value, 'data_insufficient');
  assert.ok(c.shortfalls.some((s: any) => s.side === 'negative' && s.layer === 'only-other' && s.missing === 1));
});
test('(e) single-class strata are composition, not self-contained AUROC populations', () => {
  const rs = cohort(); const layers = composition(rs);
  assert.equal(layers['target+other'].negative, 0); assert.equal(layers['target+other'].positive, 60);
  assert.equal('cosIn' in layers['target+other'], false);
  assert.throws(() => contrast(rs, 'target+other'));
  assert.equal(contrast(rs, 'C1').positive.layer, 'target+other');
  assert.equal(contrast(rs, 'C1').negative.layer, 'only-other');
  assert.equal(polarity(block(0, true)), 'positive'); assert.equal(polarity(block(0, false)), 'negative');
  assert.equal(contrast(rs, 'C2').positive.n, 60); assert.equal(contrast(rs, 'C2').negative.n, 60);
  const mismatched = rs.map((r: any, i: number) => ({ ...r, recording: polarity(r) === 'positive' && i > 3 ? 'unmatched' : 'same' }));
  const deficit = contrast(mismatched, 'C1').shortfalls.find((s: any) => s.side === 'positive');
  assert.equal(deficit.kind, 'structural-matched-recording-support');
  assert.equal(deficit.beforeMatching, 60); assert.equal(deficit.n, 4); assert.equal(deficit.lostToMatching, 56);
});
test('(f) cross-corpus negatives cannot enter the matched main aggregate', () => {
  const rs = cohort(), first = contrast(rs, 'C1');
  const external = Array.from({ length: 90 }, (_, i) => ({ ...block(200 + i, false), corpus: 'falcon', cosIn: -100 }));
  assert.deepEqual(contrast([...rs, ...external], 'C1'), first);
  assert.equal(contrast(rs.map((r: any) => ({ ...r, recording: polarity(r) === 'positive' ? 'a' : 'b' })), 'C1').negative.n, 0);
});
test('(g) any post-freeze negative change => protocol-violation, never adjudicated', () => {
  const selection = { protocol: PROTOCOL, negatives: ['b', 'a'], pairing: 'same-recording-and-language' };
  const frozen = freezeSelection(selection); assert.equal(protocolState(frozen, selection).valid, true);
  for (const negatives of [['a', 'b'], ['a'], ['b', 'a', 'c']]) {
    const state = protocolState(frozen, { ...selection, negatives });
    assert.equal(state.status, 'protocol-violation'); assert.equal(state.adjudicationAllowed, false);
  }
});
test('(h) fewer than ten groups => descriptive CI, not for adjudication', () => {
  const c = contrast(cohort(3), 'C1'); assert.equal(c.groups, 3);
  assert.equal(c.ciUse, 'descriptive-not-for-decision'); assert.ok(c.ci95.difference);
  assert.equal(decide(c, 60).value, 'data_insufficient');
  const rs = cohort(12), ci = groupedCI(rs.slice(0, 60), rs.slice(60));
  assert.equal(ci.method, 'recording-speaker-connected-component-paired-bootstrap');
  assert.deepEqual(ci, groupedCI(rs.slice(0, 60), rs.slice(60)));
});

test('checker rejects all six semantic tampering classes', async () => {
  const report = JSON.parse(await readFile(new URL('../' + PUBLIC, import.meta.url), 'utf8'));
  inspectReport(report);
  const changes = [
    (r: any) => { r.analysis.contrasts.C1.headroom = .5; },
    (r: any) => { r.analysis.layers['target+other'].cosIn = .8; },
    (r: any) => { r.analysis.layers['target+other'].negative = 1; },
    (r: any) => { r.analysis.contrasts.C1.negative.n += r.analysis.externalStress.results.pooled.negative;
      r.analysis.sameCorpusNegativeTotal += r.analysis.externalStress.results.pooled.negative; },
    (r: any) => { r.analysis.contrasts.C1.ciMethod = 'independent-block-bootstrap'; },
    (r: any) => { r.analysis.contrasts.C1.cosIn = .8; },
  ];
  for (const change of changes) { const r = structuredClone(report); change(r); assert.throws(() => inspectReport(r)); }
});

test('scope-and-privacy', async () => {
  for (const p of [PUBLIC, 'docs/experiments/output-domain-precheck-matched-negatives.md']) {
    const raw = await readFile(new URL('../' + p, import.meta.url), 'utf8');
    assert.doesNotMatch(raw, /\/(?:home|data)\/|file:\/\/|PRIVATE_SENTINEL/);
    if (p.endsWith('.json')) {
      assert.doesNotMatch(raw, /"(?:embedding|embeddings|frameScores|cosineScores|samples)"\s*:/);
      const r = JSON.parse(raw); assert.equal(r.execution.positiveTseCalls, 0); assert.ok(r.execution.negativeTseCalls <= 240);
      assert.equal(r.execution.uploads, 0); assert.equal(r.execution.trainingSteps, 0); assert.equal(r.execution.threads, 1);
    }
  }
  const added = execFileSync('git', ['diff', '--name-only', '--diff-filter=A', 'fa5c085'], { cwd: ROOT, encoding: 'utf8' });
  assert.doesNotMatch(added, /\.(?:wav|flac|mp3|f32|npz|npy)$/m);
  assert.equal(fileURLToPath(new URL('../', import.meta.url)), ROOT);
});

test('checker CLI refuses explicit absent raw cache rather than downgrading', () => {
  const child = spawnSync(process.execPath, ['tools/experiments/cascade/check-output-domain-precheck-matched-negatives.mjs',
    '--private-out', '/nonexistent/matched-precheck-cache'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(child.status, 1);
});
