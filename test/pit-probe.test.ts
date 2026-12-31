import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
// @ts-expect-error research MJS is deliberately outside the library TS API
import { selectTrack, validateScope, requireEffective, decision, assertPublic, privatePath, negativeControl, run } from '../tools/experiments/pit/run-pit-probe.mjs';
const root = resolve(import.meta.dirname, '..');
const runner = resolve(root, 'tools/experiments/pit/run-pit-probe.mjs');

test('two-track selection uses only CAM++ cosine; tie resolves to track zero', () => {
  assert.equal(selectTrack([[1, 0], [0, 1]], [0, 1]), 1);
  assert.equal(selectTrack([[1, 0], [1, 0]], [1, 0]), 0);
  assert.equal(selectTrack([[1, 0], [0, 1]], [-1, -1]), null);
  assert.throws(() => selectTrack([[0, 0], [1, 0]], [1, 0]), /embedding/);
  assert.throws(() => selectTrack([[NaN, 0], [1, 0]], [1, 0]), /embedding/);
  assert.throws(() => selectTrack([[1], [1, 0]], [1, 0]), /embedding/);
});

test('both tracks unmatched emit silence, which is not effective output', () => {
  const selected = selectTrack([[1, 0], [0, 1]], [-1, -1]);
  const output = selected === null ? new Float32Array(320) : new Float32Array(320).fill(.1);
  assert.equal(selected, null);
  assert(output.every(x => x === 0));
  assert.throws(() => requireEffective({ selected, rms: 0, siSdriDb: null }), /ineffective/);
  assert.throws(() => requireEffective({ selected: 0, rms: 0, siSdriDb: 9 }), /ineffective/);
  assert.doesNotThrow(() => requireEffective({ selected: 0, rms: .1, siSdriDb: 1 }));
});

for (const name of ['silence-as-effective', 'heldout-natural', 'oracle-stem-selection']) {
  test(`negative-control rejects ${name} with actual nonzero CLI exit`, () => {
    const r = spawnSync(process.execPath, [runner, '--negative-control', name], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /CAUSE=pit-/);
    assert.throws(() => negativeControl(name));
  });
}

test('scope requires precisely the four synthetic P3 SNRs, never extra natural input', () => {
  const rows = [-5, 0, 5, 10].map(snrDb => ({ id: `overlap-snr-${snrDb}`, family: 'synthetic', scene: 'P3', snrDb }));
  assert.doesNotThrow(() => validateScope(rows, 'campp-cosine'));
  assert.throws(() => validateScope([...rows, { id: 'natural-B-to-C', family: 'natural', scene: 'P2' }], 'campp-cosine'), /scope/);
  assert.throws(() => validateScope(rows, 'best-si-sdr-stem'), /oracle/);
});

test('go/no-go requires all four effective records; silence cannot win on severe alone', () => {
  const base = { siSdriMeanDb: 4.277, severe: 1, recall: .7, effectiveRecords: 4 };
  assert.equal(decision({ siSdriMeanDb: 7.277, severe: 1, recall: .7, effectiveRecords: 4 }, base), 'go');
  assert.equal(decision({ siSdriMeanDb: 4, severe: 0, recall: .7, effectiveRecords: 4 }, base), 'go');
  assert.equal(decision({ siSdriMeanDb: null, severe: 0, recall: 0, effectiveRecords: 0 }, base), 'no-go');
  assert.equal(decision({ siSdriMeanDb: 8, severe: 0, recall: .9, effectiveRecords: 3 }, base), 'no-go');
});

test('terminal migration binds consumed receipt before accepting recomputed metrics', async () => {
  const code = await readFile(resolve(root, 'tools/experiments/pit/check-pit-probe.mjs'), 'utf8');
  // The reviewed exception must certify only its exact terminal receipt, not any caller-rehashed receipt.
  assert.match(code, /derivation\.sourceReceiptSha256 !== report\.bindings\.receiptSha256/);
  // @ts-expect-error experimental module intentionally has no declaration
  const { check } = await import('../tools/experiments/pit/check-pit-probe.mjs');
  const report = JSON.parse(await readFile(resolve(root, 'evidence/pit/pit-probe.json'), 'utf8'));
  report.bindings.receiptSha256 = '0'.repeat(64);
  const privateRoot = process.env.WESEP_PIT_PRIVATE;
  if (privateRoot) await assert.rejects(() => check(report, privateRoot), /pit-terminal-source/);
});

test('absent/malformed CLI input fails closed without creating private outputs', async () => {
  const dir = await mkdtemp(resolve(tmpdir(), 'pit-absent-'));
  try {
    const output = resolve(dir, 'output');
    const r = spawnSync(process.execPath, [runner, '--inputs', resolve(dir, 'missing'), '--placement', resolve(dir, 'missing'),
      '--private-out', output, '--out', resolve(root, 'evidence/pit/pit-probe.json'), '--models', resolve(dir, 'missing')], { encoding: 'utf8', cwd: root });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /CAUSE=pit-/);
    const { access } = await import('node:fs/promises');
    await assert.rejects(() => access(output));
    await assert.rejects(() => run({ inputs: resolve(dir, 'missing'), placement: resolve(dir, 'missing'),
      privateOut: output, modelsPath: resolve(dir, 'missing') }), /ENOENT/);
    await assert.rejects(() => access(output));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('scope-and-privacy rejects every checkout, symlink aliases and private report fields', async () => {
  const checkouts = execFileSync('git', ['-C', root, 'worktree', 'list', '--porcelain', '-z'], { encoding: 'utf8' })
    .split('\0').filter(x => x.startsWith('worktree ')).map(x => x.slice(9));
  for (const checkout of checkouts) await assert.rejects(() => privatePath(resolve(checkout, 'evidence/pit-secret')), /private/);
  const temp = await mkdtemp(resolve(tmpdir(), 'pit-privacy-'));
  try {
    assert.equal(await privatePath(resolve(temp, 'new')), resolve(temp, 'new'));
    const { symlink } = await import('node:fs/promises');
    await symlink(root, resolve(temp, 'alias'));
    await assert.rejects(() => privatePath(resolve(temp, 'alias/pit-secret')), /private/);
    // Discriminating control: an untracked forbidden media file must be discoverable.
    const { writeFile } = await import('node:fs/promises');
    execFileSync('git', ['init', '--quiet', temp]);
    await writeFile(resolve(temp, 'forbidden.wav'), 'fixture-not-audio');
    const found = execFileSync('git', ['-C', temp, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\0');
    assert(found.includes('forbidden.wav'));
    assert(found.some(p => /\.(wav|f32|npy|npz|onnx|pt|bin)$/.test(p)));
  } finally { await rm(temp, { recursive: true, force: true }); }
  assert.throws(() => assertPublic({ schema: 'pit-probe@1', privatePath: '/home/private' }), /public/);
  const files = execFileSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'tools/experiments/pit', 'evidence/pit'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  assert(!files.some(p => /\.(wav|f32|npy|npz|onnx|pt|bin)$/.test(p)));
  for (const p of files.filter(p => p.endsWith('.json'))) {
    assert(!/\/home\/|\/data\/|embedding\"\s*:|frameScores\"\s*:/.test(await readFile(resolve(root, p), 'utf8')));
  }
});
