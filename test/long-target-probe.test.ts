import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
// @ts-ignore Existing offline inference/routing primitives have runtime contracts.
import { SEGMENTATION, routeAudio, wavBytes } from '../tools/experiments/cascade/real-detectors.mjs';

const RATE = 16000;
const audio = (...parts: [number, number][]) => {
  const x = new Float32Array(Math.round(parts.reduce((n, [seconds]) => n + seconds, 0) * RATE));
  let start = 0;
  for (const [seconds, value] of parts) { const end = start + Math.round(seconds * RATE); x.fill(value, start, end); start = end; }
  return x;
};
// @ts-ignore Offline module supplies runtime guards rather than a public TS API.
const probe = () => import('../tools/experiments/cascade/long-target-probe.mjs');

test('0.5 s gap merges at the exact boundary', async () => {
  const { targetSupport } = await probe();
  const r = targetSupport(audio([10, .25], [.5, 0], [10, .25]));
  assert.equal(r.longestTargetRunSeconds, 20.5);
  assert.equal(r.targetSeconds, 20);
});
test('0.6 s gap splits a continuous run', async () => {
  const { targetSupport } = await probe();
  assert.equal(targetSupport(audio([10, .25], [.6, 0], [10, .25])).longestTargetRunSeconds, 10);
});
test('all-silence contributes no target support', async () => {
  const { targetSupport, deliveryMetrics } = await probe();
  const x = audio([30, 0]);
  assert.equal(targetSupport(x).longestTargetRunSeconds, 0);
  assert.equal(targetSupport(x).targetSeconds, 0);
  assert.equal(deliveryMetrics(x, x, 0).deliveryRate, null);
});
test('maximum continuous run is per-file, not the sum of runs', async () => {
  const { targetSupport } = await probe();
  const r = targetSupport(audio([5, .25], [1, 0], [20, .25], [.5, 0], [1, .25]));
  assert.equal(r.longestTargetRunSeconds, 21.5);
  assert.equal(r.targetSeconds, 26);
});
test('delivery requires output 20 ms RMS >= 0.01 on energy-supported target frames', async () => {
  const { deliveryMetrics } = await probe();
  const input = audio([1, .25], [.5, 0], [1, .25]);
  const output = audio([1, .02], [.5, .25], [1, .001]);
  const r = deliveryMetrics(input, output, RATE);
  assert.equal(r.targetSeconds, 2); assert.equal(r.deliveredSeconds, 1);
  assert.equal(r.droppedSeconds, 1); assert.equal(r.deliveryRate, .5);
  assert.equal(r.tseDuty, 1 / 2.5);
});

const ROOT = new URL('../', import.meta.url).pathname;
const hash = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');
async function workspace() {
  const parent = resolve(ROOT, '.quay/long-target-test'); await mkdir(parent, { recursive: true });
  return mkdtemp(resolve(parent, 'case-'));
}
function pcm(x: Float32Array) {
  const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(x[i]! * 32768), 44 + i * 2);
  return b;
}

test('selection is SHA-sorted, reproducible, >=20s and a <=600s prefix; silence is not long support', async () => {
  const { selectFiles, validateSelection } = await probe(), dir = await workspace();
  try {
    await writeFile(resolve(dir, 'short.wav'), pcm(audio([19.98, .25])));
    // 31 unique 20-second inputs: the last SHA cannot fit; no per-file-duration shortcut for buckets.
    for (let i = 0; i < 31; i++) await writeFile(resolve(dir, `clip-${i}.wav`), pcm(audio([20, i / 100])));
    await writeFile(resolve(dir, 'transcript.json'), 'PRIVATE_SENTINEL');
    const a = await selectFiles(dir), b = await selectFiles(dir); validateSelection(a);
    assert.deepEqual(a, b); assert.equal(a.records.length, 30); assert.equal(a.totalSeconds, 600);
    const shas = a.records.map((r: { sha256: string }) => r.sha256); assert.deepEqual(shas, [...shas].sort()); assert.equal(new Set(shas).size, 30);
    for (const r of a.records) { const bytes = await readFile(r.path); assert.equal(r.sha256, hash(bytes)); assert.equal(r.seconds, (bytes.length - 44) / 32000); }
    // The task selects FILES, not unique identities: keep duplicate bytes, with path tie-breaking.
    await writeFile(resolve(dir, 'duplicate.wav'), await readFile(a.records[0].path));
    const d = await selectFiles(dir); validateSelection(d);
    assert.equal(d.records.filter((r: { sha256: string }) => r.sha256 === a.records[0].sha256).length, 2);
    await symlink(resolve(dir, 'clip-1.wav'), resolve(dir, 'alias.wav'));
    await assert.rejects(selectFiles(dir), /pool-file/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('invalid audio, partial last frames and bucket boundaries are explicit', async () => {
  const { targetSupport, deliveryMetrics, bucket, summarize } = await probe();
  assert.throws(() => targetSupport(new Float32Array()), /samples/);
  assert.throws(() => targetSupport(new Float32Array([NaN])), /samples/);
  assert.throws(() => deliveryMetrics(audio([1, .25]), audio([2, .25]), 0), /measurement/);
  assert.throws(() => deliveryMetrics(audio([1, .25]), audio([1, .25]), -1), /measurement/);
  assert.equal(targetSupport(new Float32Array(321).fill(.25)).targetSamples, 321);
  assert.equal(deliveryMetrics(new Float32Array([1]), new Float32Array([1]), 0).deliveredSeconds, 1 / RATE);
  assert.deepEqual([19.99, 20, 29.99, 30, 44.99, 45].map(bucket), ['<20s', '20-30s', '20-30s', '30-45s', '30-45s', '>=45s']);
  assert.equal(summarize([]).deliveryRate, null); assert.equal(summarize([]).tseDuty, null);
});

// Synthetic transport fixture only: NEVER published as a real probe report.
async function cacheFixture(dir: string) {
  const p = await probe(), raw = pcm(audio([20, .25])), path = resolve(dir, 'input.wav'); await writeFile(path, raw);
  const input = audio([20, .25]);
  const selection = { schema: 'long-target-selection@1', status: 'awaiting-owner-review', conventions: p.CONVENTIONS, totalSamples: input.length, totalSeconds: 20,
    records: [{ id: 'file-001', path, sha256: hash(raw), frames: input.length, seconds: 20, longestTargetRunSeconds: 20 }] };
  await p.put(resolve(dir, 'selection.json'), selection);
  const vec = Array(192).fill(0); vec[0] = 1;
  const stage = { references: { primaryId: 'source-3', sensitivityId: 'source-4', primary: vec, sensitivity: vec }, records: [{ id: 'file-001',
    windows: Array.from({ length: 200 }, (_, i) => ({ start: i / 10, end: (i + 1) / 10, windowSeconds: .5, vad: true, embedding: vec })) }] };
  const segmentation = { records: [{ id: 'file-001', frames: input.length, inputSha256: hash(raw), detector: SEGMENTATION.id, modelSha256: SEGMENTATION.sha256,
    chunks: [0, 160000].map(start => ({ start, validSamples: 160000, logits: Array.from({ length: 589 }, () => [-100, 0, -100, -100, -100, -100, -100]) })) }] };
  const policy = { windowSeconds: .5, threshold: .5, hysteresis: .05, hangoverSeconds: 0 };
  const receipts = [], rows = [];
  for (const arm of ['B0', 'B2']) {
    const routes = p.routesFor(selection.records[0], stage, segmentation, policy, input.length, arm);
    const v = await routeAudio(input, routes, async (x: Float32Array) => { const y = x.slice(); y.fill(0, 0, RATE); return y; });
    const blocks = [];
    for (const [i, b] of v.blocks.entries()) { const file = `${arm.toLowerCase()}-${i}.wav`, bytes = wavBytes(b.samples); await writeFile(resolve(dir, file), bytes); blocks.push({ file, sha256: hash(bytes) }); }
    const file = `${arm.toLowerCase()}.wav`, bytes = wavBytes(v.audio); await writeFile(resolve(dir, file), bytes);
    receipts.push({ id: 'file-001', arm, file, blocks, wallSeconds: 1 });
    rows.push({ id: 'file-001', arm, bucket: '20-30s', inputSha256: hash(raw), outputSha256: hash(bytes),
      ...p.deliveryMetrics(input, v.audio, v.routedSamples, v.contextSamples, v.modelCalls, 1) });
  }
  const execution = { mode: 'local-inference', provider: 'cpu', threads: 1, files: 1, detectorWallSeconds: 1, totalWallSeconds: 3 };
  const selectionSha256 = hash(await readFile(resolve(dir, 'selection.json')));
  await p.put(resolve(dir, 'receipt.json'), { schema: 'long-target-receipt@1', reviewedSelectionSha256: selectionSha256, stage, segmentation, policy, records: receipts, execution });
  const preserved = await p.hashes(p.PRESERVED);
  const bindings = { selectionSha256, receiptSha256: hash(await readFile(resolve(dir, 'receipt.json'))), implementation: await p.hashes(p.IMPLEMENTATION),
    sealedImplementation: await p.sealedBindings(), preservedBefore: preserved, preservedAfter: preserved };
  const report = p.assembleReport(rows, selection, bindings, execution); p.assertReport(report);
  const reportPath = resolve(dir, 'report.json'); await p.put(reportPath, report);
  return { report, reportPath, selection };
}

test('read-only checker accepts recorded PCM and CLI rejects both optimistic metric mutations', async () => {
  const p = await probe(), dir = await workspace();
  try {
    const { report, reportPath } = await cacheFixture(dir), before = hash(await readFile(resolve(dir, 'receipt.json')));
    const cli = resolve(ROOT, 'tools/experiments/cascade/check-long-target-probe.mjs');
    const run = (path: string) => spawnSync(process.execPath, [cli, '--report', path, '--private-out', dir], { encoding: 'utf8', timeout: 120000 });
    assert.deepEqual(await p.checkReport({ reportPath, privateOut: dir }), { ok: true, files: 1, newInferenceCalls: 0 });
    const green = run(reportPath); assert.equal(green.status, 0, green.stderr); assert.equal(before, hash(await readFile(resolve(dir, 'receipt.json'))));
    for (const mode of ['dropped', 'perfect']) {
      const fake = structuredClone(report), row = fake.records[0]; assert.ok(row.deliveryRate > 0 && row.deliveryRate < 1);
      row.deliveredSamples = mode === 'perfect' ? row.targetSamples : row.deliveredSamples + 320;
      row.droppedSamples = row.targetSamples - row.deliveredSamples; row.deliveredSeconds = row.deliveredSamples / RATE;
      row.droppedSeconds = row.droppedSamples / RATE; row.deliveryRate = row.deliveredSamples / row.targetSamples;
      // Mutate every public dependent aggregate coherently, so only raw PCM can refute it.
      fake.groups = p.assembleReport(fake.records, { records: fake.selection.records, totalSeconds: fake.selection.totalSeconds }, fake.bindings, fake.execution).groups;
      p.assertReport(fake); const out = resolve(dir, `${mode}.json`); await p.put(out, fake);
      const red = run(out); assert.equal(red.signal, null); assert.equal(red.status, 1); assert.match(red.stderr, /long-target-rederivation/);
    }
    await writeFile(resolve(dir, 'b0.wav'), wavBytes(audio([20, 0])));
    await assert.rejects(p.checkReport({ reportPath, privateOut: dir }), /output-route-replay/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('owner review guard and malformed/startup input fail before inference or publication', async () => {
  const dir = await workspace();
  try {
    const { selection } = await cacheFixture(dir), p = await probe();
    const runner = resolve(ROOT, 'tools/experiments/cascade/run-long-target-probe.mjs');
    const run = (...args: string[]) => spawnSync(process.execPath, [runner, ...args], { encoding: 'utf8', timeout: 30000 });
    let r = run('--selection', resolve(dir, 'selection.json'), '--private-out', resolve(dir, 'must-not-exist'), '--reviewed-selection-sha256', '0'.repeat(64));
    assert.equal(r.status, 1); assert.match(r.stderr, /owner-review-required/);
    r = run('--selection', resolve(dir, 'selection.json')); assert.equal(r.status, 1); assert.match(r.stderr, /owner-review-required/);
    const shortInput = pcm(audio([10, .25], [1, 0], [9, .25])); await writeFile(selection.records[0]!.path, shortInput);
    selection.records[0]!.sha256 = hash(shortInput); selection.records[0]!.longestTargetRunSeconds = 10;
    const shortPath = resolve(dir, 'short-selection.json'); await p.put(shortPath, selection);
    r = run('--selection', shortPath, '--private-out', resolve(dir, 'must-not-exist'), '--reviewed-selection-sha256', hash(await readFile(shortPath)));
    assert.equal(r.status, 1); assert.match(r.stderr, /no-long-run-support/);
    selection.records[0]!.frames = 0; assert.throws(() => p.validateSelection(selection), /selection/);
    await writeFile(resolve(dir, 'broken.json'), 'null');
    r = run('--selection', resolve(dir, 'broken.json'), '--private-out', resolve(dir, 'must-not-exist'), '--reviewed-selection-sha256', '0'.repeat(64));
    assert.equal(r.status, 1); assert.match(r.stderr, /long-target-selection/);
    r = run('--select', '--pool', resolve(dir, 'missing')); assert.equal(r.status, 1); assert.match(r.stderr, /long-target-input-or-runtime/);
    await assert.rejects(readFile(resolve(dir, 'must-not-exist/receipt.json')), /ENOENT/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('existing router propagates live mid-session and malformed model-output failures', async () => {
  const input = audio([4, .25]), routes = { codes: new Uint8Array(input.length).fill(2), maxBufferedSamples: 0, unknownRejectedSamples: 0 };
  let calls = 0;
  await assert.rejects(routeAudio(input, routes, async (x: Float32Array) => {
    if (++calls === 2) throw new Error('synthetic-runtime-disconnect'); return x;
  }), /tse-inference/);
  assert.equal(calls, 2);
  await assert.rejects(routeAudio(input, routes, async () => new Float32Array(3)), /tse-output/);
});

test('scope-and-privacy', async () => {
  const p = await probe(), dir = await workspace();
  try {
    const { report } = await cacheFixture(dir); p.assertReport(report);
    for (const key of ['overlapSeconds', 'nestedOverlap', 'separableTarget', 'separationQuality', '分离指标']) {
      const fake = structuredClone(report); fake.records[0][key] = 0; assert.throws(() => p.assertReport(fake), /long-target-scope/);
    }
    for (const key of ['embedding', 'audio', 'frameScores', 'privatePath']) {
      const fake = structuredClone(report); fake.records[0][key] = [1]; assert.throws(() => p.assertReport(fake), /public-schema/);
    }
    const fake = structuredClone(report); fake.selection.records[0].id = '/home/PRIVATE_SENTINEL'; assert.throws(() => p.assertReport(fake), /privacy/);
    const child = spawnSync('git', ['-C', ROOT, 'ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' }); assert.equal(child.status, 0);
    const own = child.stdout.split('\0').filter(path => /long-target-probe/.test(path));
    assert.ok(own.includes('test/long-target-probe.test.ts'));
    for (const path of own) {
      assert.doesNotMatch(path, /\.(wav|mp3|m4a|flac|npy|npz|f32|onnx)$/i);
      // Implementation/test strings contain generic sentinel controls; public doc/report must not contain private locators.
      if (path.startsWith('docs/') || path === p.PUBLIC) {
        const text = await readFile(resolve(ROOT, path), 'utf8'); assert.doesNotMatch(text, /(?:\/home\/|\/data\/|PRIVATE_SENTINEL)/);
        if (path === p.PUBLIC) p.assertReport(JSON.parse(text));
      }
    }
    const entry = new URL('../tools/experiments/cascade/long-target-probe.mjs', import.meta.url);
    assert.ok((await readFile(entry, 'utf8')).includes('await sealedBindings()'));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
