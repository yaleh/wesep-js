import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
// @ts-ignore Existing detector receipt contracts are runtime-validated.
import { INFERENCE_PROGRAM, MODEL_IDENTITIES } from '../tools/experiments/continuous/run-activity-gates.mjs';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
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

test('amended selection deduplicates content, ranks longest runs, mandates long support within <=600s', async () => {
  const { selectFiles, validateSelection } = await probe(), dir = await workspace();
  try {
    await writeFile(resolve(dir, 'short.wav'), pcm(audio([19.98, .25])));
    // 31 eligible files with short runs; one genuinely continuous long file must rank first.
    for (let i = 0; i < 31; i++) await writeFile(resolve(dir, `clip-${i}.wav`), pcm(audio([5, (i + 1) / 100], [1, 0], [5, .25], [1, 0], [5, .25], [3, 0])));
    await writeFile(resolve(dir, 'long.wav'), pcm(audio([26, .25])));
    await writeFile(resolve(dir, 'transcript.json'), 'PRIVATE_SENTINEL');
    const a = await selectFiles(dir), b = await selectFiles(dir); validateSelection(a);
    assert.deepEqual(a, b); assert.equal(a.records.length, 29); assert.equal(a.totalSeconds, 586);
    assert.equal(a.records[0].longestTargetRunSeconds, 26);
    const shas = a.records.slice(1).map((r: { sha256: string }) => r.sha256); assert.deepEqual(shas, [...shas].sort()); assert.equal(new Set(shas).size, 28);
    for (const r of a.records) { const bytes = await readFile(r.path); assert.equal(r.sha256, hash(bytes)); assert.equal(r.seconds, (bytes.length - 44) / 32000); }
    // Amended contract: deduplicate complete content before ordering/accumulation.
    await writeFile(resolve(dir, 'duplicate.wav'), await readFile(a.records[0].path));
    const d = await selectFiles(dir); validateSelection(d);
    assert.equal(d.records.filter((r: { sha256: string }) => r.sha256 === a.records[0].sha256).length, 1);
    // Mandatory support must never be silently truncated to satisfy the listening budget.
    const oversized = resolve(dir, 'mandatory-over-budget.wav');
    await writeFile(oversized, pcm(audio([601, .25])));
    await assert.rejects(selectFiles(dir), /mandatory-budget/);
    await rm(oversized);
    await symlink(resolve(dir, 'clip-1.wav'), resolve(dir, 'alias.wav'));
    await assert.rejects(selectFiles(dir), /pool-file/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('review: continuous runs between 12 and 20 seconds retain their actual bucket', async () => {
  const { bucket, assembleReport } = await probe();
  assert.equal(bucket(15), '12-20s');
  const r = assembleReport([{ bucket: bucket(15), arm: 'B0', ...Object.fromEntries(['fileSamples', 'targetSamples', 'deliveredSamples', 'droppedSamples', 'routedSamples', 'contextSamples', 'modelCalls', 'wallSeconds'].map(k => [k, 0])) }], { records: [], totalSeconds: 0 }, {}, {});
  assert.equal(r.groups.find((g: { bucket: string; arm: string }) => g.bucket === '12-20s' && g.arm === 'B0')?.n, 1);
});

test('review: duplicate WAV data chunks are rejected before selection or inference', async () => {
  const p = await probe(), dir = await workspace();
  try {
    const raw = pcm(audio([20, .25])), extra = raw.subarray(36);
    const ambiguous = Buffer.concat([raw, extra]); ambiguous.writeUInt32LE(ambiguous.length - 8, 4);
    assert.throws(() => p.decodeInput(ambiguous), /audio-chunks/);
    await writeFile(resolve(dir, 'ambiguous.wav'), ambiguous);
    await assert.rejects(p.selectFiles(dir), /audio-chunks/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('review: self-consistent selection subset cannot omit a mandatory long file', async () => {
  const p = await probe(), dir = await workspace();
  try {
    await writeFile(resolve(dir, 'a.wav'), pcm(audio([25, .25])));
    await writeFile(resolve(dir, 'b.wav'), pcm(audio([22, .2])));
    const selected = await p.selectFiles(dir); await p.verifySelection(selected);
    const subset = structuredClone(selected); subset.records.splice(1); subset.totalSamples = subset.records[0].frames; subset.totalSeconds = subset.totalSamples / RATE;
    p.validateSelection(subset);
    await assert.rejects(p.verifySelection(subset), /selection-completeness/);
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
  assert.deepEqual([0, 7.99, 8, 12, 20, 30].map(bucket), ['<8s', '<8s', '8-12s', '8-12s', '>=20s', '>=20s']);
  assert.equal(bucket(19.99), '12-20s');
  assert.equal(summarize([]).deliveryRate, null); assert.equal(summarize([]).tseDuty, null);
});

// Isolate canonical provenance as well as PCM. The real checker has NO test-mode or baseline override.
async function verifierFixture(dir: string, baselineReferenceRaw: string, policy: object) {
  const original = await probe(), root = resolve(dir, 'fixture-root');
  const pins = await original.sealedBindings();
  for (const path of Object.keys(pins)) {
    await mkdir(dirname(resolve(root, path)), { recursive: true });
    await symlink(resolve(ROOT, path), resolve(root, path));
  }
  for (const path of original.IMPLEMENTATION) {
    await mkdir(dirname(resolve(root, path)), { recursive: true });
    await writeFile(resolve(root, path), await readFile(resolve(ROOT, path)));
  }
  for (const path of original.PRESERVED) {
    await mkdir(dirname(resolve(root, path)), { recursive: true });
    await writeFile(resolve(root, path), await readFile(resolve(ROOT, path)));
  }
  const activityPath = resolve(root, 'evidence/continuous/activity-gate-evaluation.json');
  await mkdir(dirname(activityPath), { recursive: true });
  const activityRaw = JSON.stringify({ artifactHashes: { 'heldout-inference.json': hash(baselineReferenceRaw) } });
  await writeFile(activityPath, activityRaw);
  const baselinePath = resolve(root, original.PRESERVED[0]), baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
  baseline.stable.activityReportSha256 = hash(activityRaw); baseline.stable.activityPolicy = policy;
  await writeFile(baselinePath, JSON.stringify(baseline));
  return { api: await import(pathToFileURL(resolve(root, original.IMPLEMENTATION[0])).href),
    cli: resolve(root, 'tools/experiments/cascade/check-long-target-probe.mjs') };
}

// Synthetic transport fixture only: NEVER published as a real probe report.
async function cacheFixture(dir: string) {
  const original = await probe();
  const pool = resolve(dir, 'pool'); await mkdir(pool, { mode: 0o700 });
  const raw = pcm(audio([20, .25])), path = resolve(pool, 'input.wav'); await writeFile(path, raw);
  const input = audio([20, .25]);
  const selection = await original.selectFiles(pool);
  await original.put(resolve(dir, 'selection.json'), selection);
  const vec = Array(192).fill(0); vec[0] = 1;
  const references = { primaryId: 'source-3', sensitivityId: 'source-4', primary: vec, sensitivity: vec };
  const baselineReferenceRaw = JSON.stringify({ references });
  const stage = { split: 'long-target', references, records: [{ id: 'file-001', vadRegions: [[0, 20]],
    windows: Array.from({ length: 200 }, (_, i) => ({ start: i / 10, end: (i + 1) / 10, windowSeconds: .5, vad: true, embedding: vec })) }],
    inference: { runtime: 'sherpa-onnx', provider: 'cpu', threads: 1, programSha256: hash(INFERENCE_PROGRAM), vadCalls: 625, svCalls: 200,
      cacheLimit: 128, modelSha256: Object.fromEntries(Object.entries(MODEL_IDENTITIES as Record<string, { sha256: string }>).map(([k, v]) => [k, v.sha256])),
      inputs: [{ id: 'file-001', sha256: hash(raw), durationSamples: input.length }] } };
  const segmentation = { split: 'long-target', execution: { provider: 'CPUExecutionProvider', threads: 1 },
    records: [{ id: 'file-001', frames: input.length, inputSha256: hash(raw), detector: SEGMENTATION.id, modelSha256: SEGMENTATION.sha256,
      chunks: [0, 160000].map(start => ({ start, validSamples: 160000, logits: Array.from({ length: 589 }, () => [-100, 0, -100, -100, -100, -100, -100]) })) }] };
  const policy = { windowSeconds: .5, threshold: .5, hysteresis: .05, hangoverSeconds: 0 };
  const { api: p, cli } = await verifierFixture(dir, baselineReferenceRaw, policy);
  const receipts = [], rows = [];
  for (const arm of ['B0', 'B2']) {
    const routes = p.routesFor(selection.records[0], stage, segmentation, policy, input.length, arm);
    const v = await routeAudio(input, routes, async (x: Float32Array) => { const y = x.slice(); y.fill(0, 0, RATE); return y; });
    const blocks = [];
    for (const [i, b] of v.blocks.entries()) { const file = `${arm.toLowerCase()}-${i}.wav`, bytes = wavBytes(b.samples); await writeFile(resolve(dir, file), bytes); blocks.push({ file, sha256: hash(bytes) }); }
    const file = `${arm.toLowerCase()}.wav`, bytes = wavBytes(v.audio); await writeFile(resolve(dir, file), bytes);
    receipts.push({ id: 'file-001', arm, file, blocks, wallSeconds: 1 });
    rows.push({ id: 'file-001', arm, bucket: '>=20s', inputSha256: hash(raw), outputSha256: hash(bytes),
      ...p.deliveryMetrics(input, v.audio, v.routedSamples, v.contextSamples, v.modelCalls, 1) });
  }
  const execution = { mode: 'local-inference', provider: 'cpu', threads: 1, files: 1, detectorWallSeconds: 1, totalWallSeconds: 3 };
  const selectionSha256 = hash(await readFile(resolve(dir, 'selection.json')));
  await p.put(resolve(dir, 'receipt.json'), { schema: 'long-target-receipt@1', selectionSha256, baselineReferenceRaw, stage, segmentation, policy, records: receipts, execution });
  const preserved = await p.hashes(p.PRESERVED);
  const bindings = { selectionSha256, receiptSha256: hash(await readFile(resolve(dir, 'receipt.json'))), implementation: await p.hashes(p.IMPLEMENTATION),
    sealedImplementation: await p.sealedBindings(), preservedBefore: preserved, preservedAfter: preserved };
  const report = p.assembleReport(rows, selection, bindings, execution); p.assertReport(report);
  const reportPath = resolve(dir, 'report.json'); await p.put(reportPath, report);
  return { report, reportPath, selection, p, cli, stage, segmentation, policy, baselineReferenceRaw };
}

test('read-only checker accepts recorded PCM and CLI rejects both optimistic metric mutations', async () => {
  const dir = await workspace();
  try {
    const { report, reportPath, p, cli } = await cacheFixture(dir), before = hash(await readFile(resolve(dir, 'receipt.json')));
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

test('amended runner has no approval gate; malformed/startup input fails before inference or publication', async () => {
  const dir = await workspace();
  try {
    const { selection } = await cacheFixture(dir), p = await probe();
    const runner = resolve(ROOT, 'tools/experiments/cascade/run-long-target-probe.mjs');
    const run = (...args: string[]) => spawnSync(process.execPath, [runner, ...args], { encoding: 'utf8', timeout: 30000 });
    // No reviewed-selection argument: valid long support reaches the public destination guard.
    let r = run('--selection', resolve(dir, 'selection.json'), '--private-out', resolve(dir, 'must-not-exist'), '--out', resolve(dir, 'not-canonical.json'));
    assert.equal(r.status, 1); assert.match(r.stderr, /public-location/);
    r = run('--selection', resolve(dir, 'selection.json')); assert.equal(r.status, 1); assert.match(r.stderr, /arguments/);
    const shortInput = pcm(audio([10, .25], [1, 0], [9, .25])); await writeFile(selection.records[0]!.path, shortInput);
    selection.records[0]!.sha256 = hash(shortInput); selection.records[0]!.longestTargetRunSeconds = 10;
    const shortPath = resolve(dir, 'short-selection.json'); await p.put(shortPath, await p.selectFiles(selection.pool));
    r = run('--selection', shortPath, '--private-out', resolve(dir, 'must-not-exist'));
    assert.equal(r.status, 1); assert.match(r.stderr, /no-long-run-support/);
    selection.records[0]!.frames = 0; assert.throws(() => p.validateSelection(selection), /selection/);
    await writeFile(resolve(dir, 'broken.json'), 'null');
    r = run('--selection', resolve(dir, 'broken.json'), '--private-out', resolve(dir, 'must-not-exist'));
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

test('detector provenance rejects wrong policy, enrollment, runtime and input identity', async () => {
  const dir = await workspace();
  try {
    const { p, selection, stage, segmentation, policy, baselineReferenceRaw } = await cacheFixture(dir);
    const validate = (s = stage, seg = segmentation, pol = policy, raw = baselineReferenceRaw) =>
      p.validateDetectorInputs(selection, s, seg, pol, raw);
    await validate();
    await assert.rejects(validate(stage, segmentation, { ...policy, threshold: .1 }), /baseline-policy/);
    await assert.rejects(validate(stage, segmentation, policy, baselineReferenceRaw + ' '), /baseline-reference-source/);
    const wrongRef = structuredClone(stage); wrongRef.references.primary = [...wrongRef.references.primary].reverse();
    await assert.rejects(validate(wrongRef), /baseline-references/);
    const wrongStage = structuredClone(stage); wrongStage.inference.inputs[0]!.sha256 = '0'.repeat(64);
    await assert.rejects(validate(wrongStage), /activity-inference-receipt/);
    const wrongRuntime = structuredClone(segmentation); wrongRuntime.execution.threads = 2;
    await assert.rejects(validate(stage, wrongRuntime), /detector-runtime/);
    const wrongInput = structuredClone(segmentation); wrongInput.records[0]!.inputSha256 = '0'.repeat(64);
    await assert.rejects(validate(stage, wrongInput), /detector-input-bindings/);
    const manifest = p.detectorManifest(selection, { content: { manifest: [3, 4].map(n => ({ id: `source-window-source-${n}`, split: 'enrollment', asset: `ref-${n}.wav` })) }, locations: { assetRoot: dir } });
    assert.deepEqual(manifest.content.manifest.slice(0, 2).map((r: { asset: string }) => r.asset), [resolve(dir, 'ref-3.wav'), resolve(dir, 'ref-4.wav')]);
    assert.equal(manifest.content.manifest[2].asset, selection.records[0]!.path);
    assert.throws(() => p.detectorManifest(selection, { content: { manifest: [] } }), /enrollment-manifest/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('review: all-VAD-miss stage with cached enrollment accepts zero SV calls and records zero delivery', async () => {
  const dir = await workspace();
  try {
    const { p, selection, stage, segmentation, policy, baselineReferenceRaw } = await cacheFixture(dir);
    const miss: any = structuredClone(stage); miss.inference.svCalls = 0; miss.records[0].vadRegions = [];
    for (const w of miss.records[0].windows) { w.vad = false; w.embedding = null; }
    await p.validateDetectorInputs(selection, miss, segmentation, policy, baselineReferenceRaw);
    for (const arm of ['B0', 'B2']) {
      const input = audio([20, .25]), routes = p.routesFor(selection.records[0], miss, segmentation, policy, input.length, arm);
      const v = await routeAudio(input, routes, async () => { throw new Error('must-not-infer'); });
      assert.equal(v.modelCalls, 0); assert.equal(p.deliveryMetrics(input, v.audio, 0).deliveryRate, 0);
    }
    const fake = structuredClone(miss); fake.records[0].windows[0].vad = true;
    await assert.rejects(p.validateDetectorInputs(selection, fake, segmentation, policy, baselineReferenceRaw));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('exclusive publication does not replace an output created during publication', async () => {
  const dir = await workspace();
  try {
    // @ts-ignore Offline runner's filesystem helper has a runtime contract.
    const { publishExclusive } = await import('../tools/experiments/cascade/run-long-target-probe.mjs');
    const out = resolve(dir, 'result.json');
    await writeFile(out, 'original');
    await assert.rejects(publishExclusive(out, 'replacement'), /EEXIST/);
    assert.equal(await readFile(out, 'utf8'), 'original');
    const fresh = resolve(dir, 'fresh.json'); await publishExclusive(fresh, 'complete');
    assert.equal(await readFile(fresh, 'utf8'), 'complete');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('local private output reserves only a fresh task-local mode0700 run', async () => {
  // @ts-ignore Task-local offline filesystem boundary.
  const { localPrivateDirectory } = await import('../tools/experiments/cascade/run-long-target-probe.mjs');
  const path = resolve(ROOT, `.quay/long-target-run-test-${randomUUID()}`);
  try {
    assert.equal(await localPrivateDirectory(path), path);
    assert.equal((await (await import('node:fs/promises')).stat(path)).mode & 0o777, 0o700);
    await assert.rejects(localPrivateDirectory(path), /EEXIST/);
    await assert.rejects(localPrivateDirectory(resolve(ROOT, '.quay/not-a-run')), /private-location/);
    await assert.rejects(localPrivateDirectory(resolve(ROOT, 'long-target-run-outside')), /private-location/);
  } finally { await rm(path, { recursive: true, force: true }); }
});

test('post-fan-in hash seal is explicit, detects tampering, and cannot hide a corrupt requested cache', async () => {
  const dir = await workspace();
  try {
    const { p, reportPath, report, cli } = await cacheFixture(dir);
    await assert.rejects(p.checkReport({ reportPath, privateOut: dir, expectedReportSha256: '0'.repeat(64) }), /report-snapshot-drift/);
    const seal = await p.verifiedSeal({ reportPath, privateOut: dir });
    assert.equal(seal.reportSha256, hash(await readFile(reportPath)));
    const canonical = resolve(p.ROOT, p.PUBLIC), doc = resolve(p.ROOT, 'docs/experiments/long-target-probe.md');
    await mkdir(dirname(doc), { recursive: true }); await writeFile(canonical, await readFile(reportPath));
    await writeFile(doc, `# Verified fixture\n<!-- long-target-verified-seal:${JSON.stringify(seal)} -->\n`);
    const run = (...args: string[]) => spawnSync(process.execPath, [cli, '--report', canonical, ...args], { encoding: 'utf8', timeout: 120000, env: { ...process.env, WESEP_LONG_TARGET_PRIVATE: '' } });
    const green = run(); assert.equal(green.status, 0, green.stderr);
    assert.equal(JSON.parse(green.stdout).mode, 'sealed-report-hashes'); assert.equal(JSON.parse(green.stdout).rawReplay, false);
    const fake = structuredClone(report); fake.execution.totalWallSeconds += 1; await writeFile(canonical, JSON.stringify(fake));
    const red = run(); assert.equal(red.status, 1); assert.match(red.stderr, /seal-hash/);
    await writeFile(canonical, await readFile(reportPath));
    await writeFile(resolve(dir, 'receipt.json'), '{}');
    assert.equal(run('--private-out', dir).status, 1);
    await writeFile(doc, '# No seal\n'); assert.equal(run().status, 1);
  } finally { await rm(dir, { recursive: true, force: true }); }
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
