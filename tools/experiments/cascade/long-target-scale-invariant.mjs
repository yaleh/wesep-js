// Read-only derivation under the 2027-01-02 author ruling: normalized primary, descriptive ratio.
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { checkReport as checkBaseline, decodeInput } from './long-target-probe.mjs';
import { readWav } from './real-detectors.mjs';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/long-target-delivery-scale-invariant.json';
export const BASELINE = 'evidence/cascade/long-target-probe.json';
export const BASELINE_SHA = '6bae6d687856eeb2ff338b47b66ab4bbe04cec33728bff7b82e8300cd6824908';
export const PRIOR_TASK = 'tasks/gap-long-continuous-target-delivery-probe.md';
export const PRIOR_TASK_SHA = '44ee290958ecbbe4cc195bf6bb0d48eb9a5fa8f22dd523914b163e5089417d02';
export const IMPLEMENTATION = ['tools/experiments/cascade/long-target-scale-invariant.mjs',
  'tools/experiments/cascade/run-long-target-scale-invariant.mjs',
  'tools/experiments/cascade/check-long-target-scale-invariant.mjs'];
export const fail = cause => { throw new Error(`CAUSE=long-target-scale-${cause}`); };
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const equal = (a, b, cause) => { if (!isDeepStrictEqual(a, b)) fail(cause); };
export const PRIVACY_BASE = 'c5ada664ef976857688d9c035bef036029e6668a';
export const BASELINE_FIXTURES = Object.freeze({
  'test/fixtures/audio/mixture-1s.wav': '0d68c44b31f9b1f6ff444b9dc583084ae2c06205e682590d5f38eaf537760d8d',
  'test/fixtures/audio/reference-3s.wav': '12183b1b4b16e7e9365f594a1f4aa47146ab4e2fcf8ecfa73d54a0747ecf57f9',
});
export const CONVENTIONS = Object.freeze({ frameSamples: 320, sampleRate: 16000, inputRmsFloor: .01,
  descriptiveRatioFloor: .5, oldOutputRmsFloor: .01,
  primaryMetric: 'gainNormalizedDelivery',
  primary: 'outputRms/g_arm>=0.01 over inputRms>=0.01; invariant to uniform positive whole-arm output gain',
  secondaryMetric: 'inputReferencedSurvival',
  secondary: 'literal outputRms/inputRms>=0.5; descriptive and scale-sensitive, NOT an acceptance metric',
  medianPopulation: 'all input-active 20ms frames pooled per arm, including zero output; even median averages middle pair',
  aggregation: 'input-active samples pooled, never mean of per-file rates; partial final frame weighted by its sample count',
  normalization: 'one median gain per arm across all files; uniform whole-arm scaling only',
  invalidGain: 'empty support or non-finite/non-positive g_arm gives gainNormalizedDelivery=null with reason, never 0',
  emptySupport: 'rates and median=null; gainNormalizedDeliveryReason=empty-target-support',
});
export const LIMITATIONS = Object.freeze([
  'Author ruling 2027-01-02: gainNormalizedDelivery is primary; inputReferencedSurvival is descriptive, not scale-invariant.',
  'Energy support is inherited owner-assumed target speech, not identity, intelligibility or human frame truth.',
  'Old fixed-threshold readings are gain-confounded; normalization alone does not establish that every loss is a gain artifact.',
  'Only two files have >=20s continuous runs. Every result is descriptive; n<3 cannot support population inference.',
  'One arm-global median cannot remove time-varying gain or undo routing losses. No overlap/separation conclusion.',
]);
export function median(values) {
  if (!values.length) return null;
  const a = [...values].sort((x, y) => x - y), k = Math.floor(a.length / 2);
  return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2;
}
export function frameMeasurements(input, output) {
  if (!(input instanceof Float32Array) || !(output instanceof Float32Array) || !input.length ||
      input.length !== output.length || !input.every(Number.isFinite) || !output.every(Number.isFinite)) fail('samples');
  const frames = [];
  for (let a = 0; a < input.length; a += 320) {
    const b = Math.min(a + 320, input.length); let ix = 0, oy = 0;
    for (let i = a; i < b; i++) { ix += input[i] ** 2; oy += output[i] ** 2; }
    const inputRms = Math.sqrt(ix / (b - a));
    if (inputRms >= .01) frames.push({ samples: b - a, inputRms, outputRms: Math.sqrt(oy / (b - a)) });
  }
  return frames;
}
export const measuredGain = frames => median(frames.map(f => f.outputRms / f.inputRms));
export function metrics(frames, gain = measuredGain(frames)) {
  const validGain = Number.isFinite(gain) && gain > 0;
  const count = predicate => frames.reduce((n, f) => n + (predicate(f) ? f.samples : 0), 0);
  const targetSamples = count(() => true), oldDeliveredSamples = count(f => f.outputRms >= .01);
  const inputReferencedSurvivingSamples = count(f => f.outputRms / f.inputRms >= .5);
  const normalizedDeliveredSamples = targetSamples && validGain ? count(f => f.outputRms / gain >= .01) : null;
  const gainNormalizedDeliveryReason = !targetSamples ? 'empty-target-support' : validGain ? null : 'invalid-arm-gain';
  const rate = n => targetSamples && n !== null ? n / targetSamples : null;
  return { targetSamples, oldDeliveredSamples, oldFixedThresholdDelivery: rate(oldDeliveredSamples),
    inputReferencedSurvivingSamples, inputReferencedSurvival: rate(inputReferencedSurvivingSamples),
    normalizedDeliveredSamples, gainNormalizedDelivery: rate(normalizedDeliveredSamples), gainNormalizedDeliveryReason,
    exactZeroOutputSamples: count(f => f.outputRms === 0) };
}
export function contractCounterexample() {
  const input = new Float32Array(320).fill(.125), output = new Float32Array(320).fill(.125);
  const scaled = Float32Array.from(output, x => x * .25);
  const before = metrics(frameMeasurements(input, output)), after = metrics(frameMeasurements(input, scaled));
  return { inputRms: .125, outputRmsBefore: .125, outputOnlyScalar: .25, outputRmsAfter: .03125,
    inputReferencedSurvivalBefore: before.inputReferencedSurvival, inputReferencedSurvivalAfter: after.inputReferencedSurvival,
    gainNormalizedDeliveryBefore: before.gainNormalizedDelivery, gainNormalizedDeliveryAfter: after.gainNormalizedDelivery,
    inputReferencedInvariantSatisfied: before.inputReferencedSurvival === after.inputReferencedSurvival,
    gainNormalizedInvariantSatisfied: before.gainNormalizedDelivery === after.gainNormalizedDelivery };
}
export function defaultCache() {
  const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8' }).trim();
  return resolve(dirname(resolve(ROOT, common)), '.quay/long-target-outputs');
}
export async function fileHashes(paths) {
  return Object.fromEntries(await Promise.all(paths.map(async p => [p, sha(await readFile(resolve(ROOT, p)))])));
}
export function assertAddedPaths(paths, baselinePaths) {
  const baseline = new Set(baselinePaths);
  for (const p of paths) if (!baseline.has(p) &&
    (/\.(?:wav|flac|mp3|ogg|m4a|mp4|webm|npy|npz|bin)$/i.test(p) ||
     /(?:^|\/)(?:long-target-outputs|long-target-pool)(?:\/|$)|(?:embedding|frame[-_]?scores?)[^/]*\.(?:json|jsonl)$/i.test(p))) fail('privacy-added-path');
}
export async function verifyPrivacy() {
  const git = args => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const baseline = git(['ls-tree', '-rz', '--name-only', PRIVACY_BASE]).split('\0').filter(Boolean);
  const current = git(['ls-files', '--cached', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean);
  assertAddedPaths(current, baseline);
  const baselineFixtures = await fileHashes(Object.keys(BASELINE_FIXTURES));
  equal(baselineFixtures, BASELINE_FIXTURES, 'privacy-baseline-fixtures');
  for (const [p, digest] of Object.entries(BASELINE_FIXTURES)) {
    if (sha(execFileSync('git', ['show', `${PRIVACY_BASE}:${p}`], { cwd: ROOT })) !== digest) fail('privacy-baseline-ref');
  }
  return { policy: 'no newly tracked private media, embeddings, frame scores or private absolute paths',
    baselineRef: PRIVACY_BASE, baselineFixtures, addedSensitiveFiles: 0 };
}
export async function deriveReport(privateOut = defaultCache()) {
  const baselinePath = resolve(ROOT, BASELINE), raw = await readFile(baselinePath);
  if (sha(raw) !== BASELINE_SHA || sha(await readFile(resolve(ROOT, PRIOR_TASK))) !== PRIOR_TASK_SHA) fail('protected-baseline');
  const old = JSON.parse(raw);
  // Replays placement/routing with the recorded blocks; this path never calls a model.
  await checkBaseline({ reportPath: baselinePath, privateOut, expectedReportSha256: BASELINE_SHA });
  const selectionRaw = await readFile(resolve(privateOut, 'selection.json')), selection = JSON.parse(selectionRaw);
  const receiptRaw = await readFile(resolve(privateOut, 'receipt.json')), receipt = JSON.parse(receiptRaw);
  if (sha(selectionRaw) !== old.bindings.selectionSha256 || sha(receiptRaw) !== old.bindings.receiptSha256) fail('cache-drift');
  const privateRows = [];
  for (const selected of selection.records) {
    const inputRaw = await readFile(selected.path), input = decodeInput(inputRaw);
    if (sha(inputRaw) !== selected.sha256) fail('input-drift');
    for (const arm of ['B0', 'B2']) {
      const r = receipt.records.find(r => r.id === selected.id && r.arm === arm);
      const baselineRow = old.records.find(r => r.id === selected.id && r.arm === arm);
      const outputRaw = await readFile(resolve(privateOut, r.file));
      if (sha(outputRaw) !== baselineRow.outputSha256) fail('output-drift');
      const frames = frameMeasurements(input, readWav(outputRaw));
      privateRows.push({ id: selected.id, arm, bucket: baselineRow.bucket, inputSha256: selected.sha256,
        outputSha256: baselineRow.outputSha256, frames, baselineRow });
    }
  }
  const gains = Object.fromEntries(['B0', 'B2'].map(arm => [arm,
    measuredGain(privateRows.filter(r => r.arm === arm).flatMap(r => r.frames))]));
  const records = privateRows.map(({ frames, baselineRow, ...row }) => {
    const m = metrics(frames, gains[row.arm]);
    equal(m.targetSamples, baselineRow.targetSamples, 'old-target');
    equal(m.oldDeliveredSamples, baselineRow.deliveredSamples, 'old-delivery');
    return { ...row, ...m };
  });
  const groups = ['>=20s', '8-12s', '<8s'].flatMap(bucket => ['B0', 'B2'].map(arm => {
    const rows = privateRows.filter(r => r.arm === arm && r.bucket === bucket);
    return { bucket, arm, n: rows.length, populationInferenceAllowed: false,
      ...metrics(rows.flatMap(r => r.frames), gains[arm]) };
  }));
  const protectedPaths = [...new Set([BASELINE, PRIOR_TASK, ...Object.keys(old.bindings.implementation),
    ...Object.keys(old.bindings.sealedImplementation), ...Object.keys(old.bindings.preservedAfter)])].sort();
  const report = { schema: 'long-target-delivery-scale-derivation@2', status: 'complete',
    newInferenceCalls: 0, populationInferenceAllowed: false, conventions: CONVENTIONS, limitations: LIMITATIONS,
    privacy: await verifyPrivacy(),
    counterexample: contractCounterexample(),
    bindings: { baselineSha256: BASELINE_SHA, selectionSha256: sha(selectionRaw), receiptSha256: sha(receiptRaw),
      implementation: await fileHashes(IMPLEMENTATION), protected: await fileHashes(protectedPaths) },
    arms: ['B0', 'B2'].map(arm => ({ arm, medianGain: gains[arm], targetFrames: privateRows.filter(r => r.arm === arm).reduce((n, r) => n + r.frames.length, 0),
      gainWithinExpectedBand: gains[arm] >= (arm === 'B0' ? .15 : .95) && gains[arm] <= (arm === 'B0' ? .22 : 1.05) })),
    records, groups };
  assertReport(report);
  return report;
}
export function assertReport(report) {
  if (report?.schema !== 'long-target-delivery-scale-derivation@2' || report.status !== 'complete' ||
      report.newInferenceCalls !== 0 || report.populationInferenceAllowed !== false) fail('schema');
  equal(report.conventions, CONVENTIONS, 'conventions'); equal(report.limitations, LIMITATIONS, 'limitations');
  equal(report.counterexample, contractCounterexample(), 'counterexample');
  equal(report.privacy, { policy: 'no newly tracked private media, embeddings, frame scores or private absolute paths',
    baselineRef: PRIVACY_BASE, baselineFixtures: BASELINE_FIXTURES, addedSensitiveFiles: 0 }, 'privacy');
  if (!Array.isArray(report.arms) || report.arms.length !== 2 || !Array.isArray(report.records) || report.records.length !== 32 ||
      !Array.isArray(report.groups) || report.groups.length !== 6) fail('coverage');
  for (const [i, arm] of report.arms.entries()) {
    if (arm.arm !== ['B0', 'B2'][i] || !Number.isFinite(arm.medianGain) || !arm.gainWithinExpectedBand ||
        arm.medianGain < (i ? .95 : .15) || arm.medianGain > (i ? 1.05 : .22)) fail('gain');
  }
  for (const row of [...report.records, ...report.groups]) {
    for (const k of ['oldFixedThresholdDelivery', 'inputReferencedSurvival', 'gainNormalizedDelivery']) {
      if (!Object.hasOwn(row, k) || row[k] !== null && (!Number.isFinite(row[k]) || row[k] < 0 || row[k] > 1)) fail('metric-columns');
    }
    const reason = row.gainNormalizedDeliveryReason;
    if (row.gainNormalizedDelivery === null ? !['empty-target-support', 'invalid-arm-gain'].includes(reason) : reason !== null) fail('metric-reason');
  }
  const expected = { '>=20s': [2, .164524, .856041], '8-12s': [4, .132863, .833591], '<8s': [10, .270177, .854635] };
  for (const [i, row] of report.groups.entries()) {
    const bucket = ['>=20s', '8-12s', '<8s'][Math.floor(i / 2)], e = expected[bucket];
    if (row.bucket !== bucket || row.arm !== ['B0', 'B2'][i % 2] || row.n !== e[0] || row.populationInferenceAllowed !== false ||
        Math.abs(row.oldFixedThresholdDelivery - e[1 + i % 2]) > .005) fail('old-groups');
  }
  const walk = value => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (value && typeof value === 'object') return Object.entries(value).forEach(([k, v]) => {
      if (/^(frames|frame[-_]?scores?|embeddings?|speakerEmbedding|path|pool|references|stage|segmentation)$/i.test(k)) fail('privacy'); walk(v);
    });
    if (typeof value === 'string' && /(?:\/home\/|\/data\/|file:\/|PRIVATE_SENTINEL)/.test(value)) fail('privacy');
    if (typeof value === 'number' && !Number.isFinite(value)) fail('schema');
  };
  walk(report);
}
export const compareDerivedReport = (actual, expected) => equal(actual, expected, 'rederivation');
export async function verifyReport(reportPath, privateOut = defaultCache()) {
  const actual = JSON.parse(await readFile(reportPath, 'utf8')); assertReport(actual);
  compareDerivedReport(actual, await deriveReport(privateOut));
  return { ok: true, status: actual.status, measurementVerified: true, files: 16, newInferenceCalls: 0, mode: 'raw-cache-rederivation' };
}
