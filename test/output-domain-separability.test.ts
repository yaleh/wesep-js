import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
// @ts-expect-error additive offline ESM research tool has no declaration file
import { auc, cosine, classify, deduplicate, analyze, compareReport, PROTOCOL, languageFor, passesImprovement, resolveInterpreter, verifyCommitments, validateInventoryCommitments } from '../tools/experiments/cascade/output-domain-separability.mjs';

const row = (label: string, x: number, y = x) => ({ label, language: 'zh', r: 1, input: [x, Math.sqrt(1-x*x)], output: [y, Math.sqrt(1-y*y)] });
const fixture = () => ({ protocol: PROTOCOL, reference: [1, 0], permutationReference: [0, 1],
  inventory: { zh: { selectedBlocks: 2 }, en: { selectedBlocks: 2 } }, execution: { tseCalls: 4 },
  rows: [row('target', .9), row('target', .8), row('other', .2), row('other', .1), row('mixed', .95)] });

test('AUROC: perfect=1, reversed=0, tied/random=0.5', () => {
  assert.equal(auc([1, 2], [-2, -1]), 1);
  assert.equal(auc([-2, -1], [1, 2]), 0);
  assert.equal(auc([0, 1], [0, 1]), .5);
  assert.equal(auc([], [1]), null);
  assert.throws(() => auc([NaN], [1]));
});
test('constant-gain-invariance: cosine ranking and AUROC do not change', () => {
  const r = [1, 2, 3], positives = [[1, 2, 3], [2, 2, 3]], negatives = [[-1, 2, -3], [-1, -2, -3]];
  const score = (a: number[][], gain: number) => a.map(x => cosine(x.map(v => v * gain), r));
  assert.equal(auc(score(positives, 1), score(negatives, 1)), auc(score(positives, 7), score(negatives, 7)));
  assert.ok(Math.abs(cosine(positives[0], r) - cosine(positives[0]!.map(x => x * .01), r)) < 1e-12);
  assert.throws(() => cosine([0, 0], [1, 0]));
});
test('label-purity: target/other admitted, mixed and boundary unknown excluded and counted', () => {
  assert.equal(classify({ target: [[0, 2]], nonTarget: [], unknown: [] }, 0, 32000), 'target');
  assert.equal(classify({ target: [], nonTarget: [[0, 2]], unknown: [] }, 0, 32000), 'other');
  assert.equal(classify({ target: [[0, 1]], nonTarget: [[1, 2]], unknown: [] }, 0, 32000), 'mixed');
  assert.equal(classify({ target: [[0, 2]], nonTarget: [], unknown: [[1.9, 2.1]] }, 0, 32000), 'unknown');
  assert.equal(classify({ target: [[0, 1]], nonTarget: [], unknown: [] }, 0, 16000), 'partial');
  assert.equal(analyze(fixture()).exclusions.mixed, 1);
});
test('enrollment-permutation-negative-control: no main-level discrimination and fail-closed decision', () => {
  const f = fixture();
  const report = analyze(f);
  assert.ok(report.permutation.overall.cosOut < report.main.overall.cosOut);
  assert.equal(report.decision.value, 'no_go');
  assert.equal(report.decision.gateImplementation, '未进入门实现');
  assert.ok(report.decision.reasons.includes('permutation-not-chance'));
  assert.deepEqual(report.protocol, PROTOCOL);
  assert.equal(report.protocol.minimumOutputAuc, .8);
  assert.equal(report.protocol.minimumImprovement, .05);
});
test('variant-content-deduplication: seven renders cannot count as seven independent clips', () => {
  const variants = ['av_blank', 'av_shuffled', 'av_static', 'av_true', 'av_wrong_person', 'original', 'original_clean'];
  const rows = variants.map((v, i) => ({ name: `speaker_clip.${v}.wav`, contentSha256: String(i), frames: 64000 }));
  const d = deduplicate(rows, 'zh');
  assert.equal(d.length, 1);
  assert.equal(d[0].name, 'speaker_clip.original_clean.wav');
  assert.equal(deduplicate([{ name: 'a.wav', contentSha256: 'same' }, { name: 'b.wav', contentSha256: 'same' }], 'en').length, 1);
});
test('missing-and-near-silent: disjoint exclusions, not silently dropped or imputed', () => {
  const f = fixture();
  f.rows.push({ ...row('target', .7), r: PROTOCOL.rMin / 2 });
  f.rows.push({ ...row('other', .3), output: null } as never);
  const a = analyze(f);
  assert.equal(a.exclusions.nearSilent, 1);
  assert.equal(a.exclusions.missingEmbedding, 1);
  assert.equal(a.main.overall.positive, 2);
  assert.equal(a.main.overall.negative, 2);
  assert.equal(a.totalBlocks, 7);
});
test('checker-tampering: raised AUROC, main-as-permutation, mixed-as-target rejected', () => {
  const f = fixture(), baseline = analyze(f);
  const high = structuredClone(baseline); high.main.overall.cosOut = .99;
  assert.throws(() => compareReport(high, analyze(f)));
  const control = structuredClone(baseline); control.permutation = structuredClone(control.main);
  assert.throws(() => compareReport(control, analyze(f)));
  const mixed = structuredClone(f); mixed.rows.at(-1)!.label = 'target';
  assert.throws(() => compareReport(analyze(mixed), analyze(f)));
});
test('review-regressions: exact threshold, source language, canonical variants and interpreter fallback', () => {
  assert.equal(passesImprovement(.85, .8), true);
  assert.equal(passesImprovement(.849, .8), false);
  assert.equal(passesImprovement(.851, .8), true);
  assert.equal(languageFor({ parts: [{ sourceId: 'english', offsetSamples: 0, range: [0, 32000] }] },
    [{ id: 'english', language: 'en' }], 0, 32000), 'en');
  const languages = fixture();
  languages.rows.push({ ...row('other', .4), language: 'en' }, { ...row('other', .5), language: 'mixed' });
  const tables = analyze(languages).main.byNegativeLanguage;
  assert.equal(tables.zh.negative, 2);
  assert.equal(tables.en.negative, 1);
  assert.equal(tables.mixed.negative, 1);
  assert.throws(() => deduplicate([{ name: 'clip.av_true.wav', contentSha256: 'a' }], 'zh'));
  let started = '';
  assert.equal(resolveInterpreter({}, { inference: { python: '/fixture/python' } }, (path: string) => {
    started = path; return { status: 0, stdout: '3\n' };
  }), '/fixture/python');
  assert.equal(started, '/fixture/python');
  assert.throws(() => resolveInterpreter({}, { inference: { python: '/fixture/python' } }, () => ({ status: 1, stdout: '' })));
  assert.throws(() => resolveInterpreter({ python: '' }, {}));
  const inv = { zh: { selectionSha256: 'bad' }, en: { selectionSha256: 'bad' } };
  assert.throws(() => validateInventoryCommitments(inv));
});
test('review-regressions: label, block truncation/duplication and enrollment tampering rejected', () => {
  const original = { manifest: Buffer.from('labels'), calibration: Buffer.from('blocks'), heldout: Buffer.from('coverage'), enrollment: Buffer.from('reference') };
  const hashes = Object.fromEntries(Object.entries(original).map(([k, v]) => [k, createHash('sha256').update(v).digest('hex')]));
  verifyCommitments(original, hashes);
  for (const key of Object.keys(original)) {
    const bad = { ...original, [key]: Buffer.from('changed') };
    assert.throws(() => verifyCommitments(bad, hashes));
  }
});
test('scope-and-privacy', async () => {
  const root = new URL('../', import.meta.url);
  for (const p of ['evidence/cascade/output-domain-separability.json', 'docs/experiments/output-domain-separability.md']) {
    const raw = await readFile(new URL(p, root), 'utf8');
    assert.doesNotMatch(raw, /\/(?:home|data)\/|file:\/\/|PRIVATE_SENTINEL/);
    if (p.endsWith('.json')) {
      const r = JSON.parse(raw);
      assert.equal(r.schema, 'output-domain-separability@1');
      assert.doesNotMatch(raw, /"(?:embedding|input|output|rows|samples|frameScores)"\s*:/);
      assert.ok(r.execution.tseCalls <= 240);
      assert.equal(r.execution.threads, 1);
      assert.equal(r.execution.provider, 'cpu');
      assert.equal(r.execution.uploads, 0);
      assert.equal(r.execution.trainingSteps, 0);
      assert.ok(r.inventory.zh.selectedBlocks <= 120);
      assert.ok(r.inventory.en.selectedBlocks <= 120);
    }
  }
  assert.ok(fileURLToPath(root).length > 0);
});
