import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
// @ts-ignore Offline research module validates inputs at runtime.
import { physicalDelivery, checkReport, checkScope } from '../tools/experiments/cascade/recall-physical.mjs';

const rate = 16000;
const base = () => ({ input: new Float32Array(rate).fill(.25), output: new Float32Array(rate).fill(.001),
  targetIntervals: [[0, 1]], nonTargetIntervals: [[0, 1]], targetRoutedSeconds: .5 });

test('物理口径：非零即交付', () => {
  const r = physicalDelivery(base());
  assert.equal(r.targetDeliveredSeconds, 1); assert.equal(r.targetDeliveredRecall, 1);
  assert.equal(r.targetRoutedSeconds, .5); assert.equal(r.scoringGapSeconds, .5);
  const negative = base(); negative.output.fill(-1e-30);
  assert.equal(physicalDelivery(negative).targetDeliveredSeconds, 1);
});

test('物理口径：精确零即丢失', () => {
  const b = base(); b.output.fill(0, 0, rate / 2);
  const r = physicalDelivery(b);
  assert.equal(r.targetDeliveredSeconds, .5); assert.equal(r.targetDroppedSeconds, .5);
  assert.equal(r.overlapTargetDeliveredRecall, .5);
  b.output.fill(-0); assert.equal(physicalDelivery(b).targetDeliveredSeconds, 0);
});

test('记录自带数字静音：1 s 前导零不算丢失', () => {
  const input = new Float32Array(2 * rate); input.fill(.25, rate);
  const r = physicalDelivery({ input, output: input.slice(), targetIntervals: [[0, 2]], nonTargetIntervals: [], targetRoutedSeconds: 1 });
  assert.equal(r.referenceTargetSamples, 2 * rate); assert.equal(r.inputSilentTargetSamples, rate);
  assert.equal(r.targetSamples, rate); assert.equal(r.targetDroppedSeconds, 0); assert.equal(r.targetDeliveredRecall, 1);
  assert.equal(r.overlapTargetDeliveredRecall, null); assert.equal(r.overlapExclusionReason, 'no-interferer');
});

test('半开区间与 1 样本边界', () => {
  const r = physicalDelivery({ input: new Float32Array([1, 1, 1]), output: new Float32Array([0, 1, 0]),
    targetIntervals: [[1 / rate, 2 / rate], [1 / rate, 2 / rate]], nonTargetIntervals: [[0, 1 / rate]], targetRoutedSeconds: 0 });
  assert.equal(r.targetSamples, 1); assert.equal(r.targetDeliveredSeconds, 1 / rate);
  assert.equal(r.scoringGapSeconds, 1 / rate); assert.equal(r.overlapTargetDeliveredRecall, null);
  assert.equal(r.overlapExclusionReason, 'no-GT-overlap');
  assert.throws(() => physicalDelivery({ ...base(), targetIntervals: [[-1, 1]] }), /interval/);
  assert.throws(() => physicalDelivery({ ...base(), output: new Float32Array(1) }), /samples/);
  const b = base(); b.output[0] = NaN; assert.throws(() => physicalDelivery(b), /samples/);
  const absent = physicalDelivery({ ...base(), targetIntervals: [] });
  assert.equal(absent.targetDeliveredRecall, null); assert.equal(absent.overlapExclusionReason, 'target-absent');
});

const reportPath = new URL('../evidence/cascade/recall-physical-delivery.json', import.meta.url).pathname;
test('real canonical report rederives and gap-erasing fixture fails closed', async () => {
  const result = await checkReport({ reportPath });
  assert.equal(result.ok, true); assert.ok(result.records > 0); assert.equal(result.newInferenceCalls, 0);
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  const r = report.records.find((r: { recordId: string; arm: string; referenceRole: string }) =>
    r.recordId === 'overlap-snr--5' && r.arm === 'B0' && r.referenceRole === 'primary');
  assert.ok(r); assert.ok(r.scoringGapSeconds > 1);
  r.targetDeliveredSeconds = r.targetRoutedSeconds;
  r.targetDeliveredSamples = Math.round(r.targetDeliveredSeconds * rate);
  r.targetDroppedSamples = r.targetSamples - r.targetDeliveredSamples;
  r.targetDroppedSeconds = r.targetDroppedSamples / rate;
  r.targetDeliveredRecall = r.targetDeliveredSamples / r.targetSamples;
  r.scoringGapSeconds = 0;
  const reading = report.acceptanceReadings.rows.find((v: { recordId: string }) => v.recordId === r.recordId);
  reading.b0PhysicalRecall = r.targetDeliveredRecall; reading.b0ScoringGapSeconds = 0;
  // Rebind all derived fields of this arm: the verifier must consult actual PCM.
  const dir = await mkdtemp(resolve(tmpdir(), 'recall-physical-tamper-'));
  try {
    const fake = resolve(dir, 'report.json'); await writeFile(fake, JSON.stringify(report));
    const cli = new URL('../tools/experiments/cascade/check-recall-physical-delivery.mjs', import.meta.url).pathname;
    const p = spawnSync(process.execPath, [cli, '--report', fake], { encoding: 'utf8', timeout: 120000 });
    assert.equal(p.signal, null); assert.equal(p.status, 1); assert.match(p.stderr, /recall-physical-rederivation/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('scope-and-privacy', async () => {
  assert.equal((await checkScope()).ok, true);
  assert.equal((await checkScope([{ path: 'recording.wav', bytes: '' }])).ok, false);
  assert.equal((await checkScope([{ path: 'src/extractor.ts', bytes: '' }])).ok, false);
  assert.equal((await checkScope([{ path: 'evidence/cascade/recall-physical-delivery.json', bytes: '{"embedding":[1,2]}' }])).ok, false);
});
