#!/usr/bin/env node
// Selection is model-free. The amended task authorizes inference without a list approval gate.
import { readFile, writeFile, readdir, realpath, lstat, link, unlink, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { INFERENCE_PROGRAM } from '../continuous/run-activity-gates.mjs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { ROOT, PUBLIC, PRESERVED, IMPLEMENTATION, fail, same, json, hashes, put, selectFiles, selectedInput,
  validateSelection, verifySelection, validateProbeInference, targetSupport, deliveryMetrics, bucket, assembleReport, assertReport, routesFor, checkReport, sealedBindings, detectorManifest, validateDetectorInputs } from './long-target-probe.mjs';
import { wavBytes, routeAudio, inferOverlap } from './real-detectors.mjs';

async function publicDestination(out) {
  if (resolve(out) !== resolve(ROOT, PUBLIC) || await realpath(dirname(out)) !== dirname(resolve(out))) fail('public-location');
  const st = await lstat(out).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
  // Single fresh inference; never overwrite a previous measurement (or follow links).
  if (st) fail('public-output-exists');
}
export async function publishExclusive(out, bytes) {
  const temp = `${out}.${randomUUID()}.tmp`;
  try { await writeFile(temp, bytes, { mode: 0o600, flag: 'wx' }); await link(temp, out); }
  finally { await unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
}
async function publish(out, report) {
  await publicDestination(out); assertReport(report);
  await publishExclusive(out, JSON.stringify(report, null, 2) + '\n');
}
export async function localPrivateDirectory(dest) {
  const absolute = resolve(dest), parent = resolve(ROOT, '.quay');
  if (dirname(absolute) !== parent || !/^long-target-run-[a-z0-9-]+$/.test(absolute.slice(parent.length + 1)) || await realpath(parent) !== parent) fail('private-location');
  await mkdir(absolute, { mode: 0o700 }); // Exclusive reservation: no repeated inference in a used run.
  const info = await lstat(absolute);
  if (!info.isDirectory() || info.isSymbolicLink() || (info.mode & 0o077)) fail('private-permissions');
  return absolute;
}
export function inferProbeStage({ frozen, models, widths, references }) {
  // Reuse the exact inherited inference PROGRAM; only validation of a legitimate zero-call
  // outcome differs. The pinned runner/validator files remain byte-identical.
  const records = frozen.content.manifest.filter(r => r.split === 'long-target').map(r => ({ ...r, path: resolve(frozen.locations.assetRoot, r.asset) }));
  const child = spawnSync(models.python, ['-I', '-c', INFERENCE_PROGRAM], {
    cwd: ROOT, input: JSON.stringify({ models, records, enrollment: {}, split: 'long-target', widths, references, withSv: true, program: INFERENCE_PROGRAM }),
    encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 1800000,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1', MKL_NUM_THREADS: '1' },
  });
  if (child.error || child.status !== 0) fail('detector-runtime');
  const stage = JSON.parse(child.stdout); validateProbeInference(stage, frozen, widths); return stage;
}
export async function runProbe(o) {
  // Fail before loading models, reading baseline caches, creating outputs or invoking anything.
  const selectionRaw = await readFile(o.selection), selection = JSON.parse(selectionRaw);
  await verifySelection(selection);
  const selectionSha256 = sha256(selectionRaw);
  for (const r of selection.records) await selectedInput(r);
  if (!selection.records.some(r => r.longestTargetRunSeconds >= 20)) fail('no-long-run-support');
  await publicDestination(o.out);
  const dest = await localPrivateDirectory(o.privateOut);
  if ((await readdir(dest)).length) fail('output-exists');
  const { admit, defaultPrivateOut } = await import('./run-real-cascade.mjs');
  const baseline = await json(resolve(o.baselinePrivate || defaultPrivateOut(), 'invocation.json'));
  const ctx = await admit({ ...baseline.options, activityReport: resolve(ROOT, baseline.options.activityReport) });
  const implementation = await hashes(IMPLEMENTATION), sealedImplementation = await sealedBindings(), preservedBefore = await hashes(PRESERVED);
  await writeFile(resolve(dest, 'selection.json'), selectionRaw, { mode: 0o600, flag: 'wx' });
  await put(resolve(dest, 'invocation.json'), { schema: 'long-target-invocation@1', selectionSha256,
    implementation, preservedBefore, baselinePrivate: o.baselinePrivate || defaultPrivateOut(), startedAt: new Date().toISOString() });
  const policy = ctx.activityLock.payload.policy, started = performance.now();
  const frozen = detectorManifest(selection, ctx.source.frozen);
  const baselineReferenceRaw = await readFile(resolve(ctx.o.activityPrivate, 'heldout-inference.json'), 'utf8');
  const detectorStart = performance.now();
  const stage = inferProbeStage({ frozen, models: ctx.registry, widths: [policy.windowSeconds], references: ctx.inferences.heldout.references });
  const segmentation = inferOverlap({ python: ctx.registry.python, model: ctx.model, split: 'long-target',
    records: selection.records.map(r => ({ id: r.id, sha256: r.sha256, frames: r.frames, path: r.path })) });
  const detectorWallSeconds = (performance.now() - detectorStart) / 1000;
  await validateDetectorInputs(selection, stage, segmentation, policy, baselineReferenceRaw);
  // Private checkpoint survives a later runtime/shape failure. Never publish partial results as success.
  await put(resolve(dest, 'detectors.json'), { stage, segmentation, policy, detectorWallSeconds });
  const { WeSepExtractor } = await import('../../../src/extractor.ts');
  const reference = ctx.source.references.find(r => r.role === 'primary');
  if (!reference) fail('reference');
  let extractor;
  const rows = [], receipts = [];
  for (const selected of selection.records) {
    const input = await selectedInput(selected);
    for (const arm of ['B0', 'B2']) {
      const armStart = performance.now(), routes = routesFor(selected, stage, segmentation, policy, input.length, arm);
      const value = await routeAudio(input, routes, async mixture => {
        if (!extractor) {
          try { extractor = await WeSepExtractor.load({ modelDir: ctx.o.modelDir, threads: 1 }); } catch { fail('tse-startup'); }
          const info = extractor.info();
          if (info.threads !== 1 || info.modelSha256 !== ctx.source.model.onnxSha256) fail('model-identity');
        }
        return (await extractor.extract({ mixture, reference: reference.samples })).audio;
      });
      const wallSeconds = (performance.now() - armStart) / 1000, stem = `${selected.id}-${arm.toLowerCase()}`;
      const blocks = [];
      for (const [i, b] of value.blocks.entries()) {
        const file = `${stem}-block-${i}.wav`, raw = wavBytes(b.samples);
        await writeFile(resolve(dest, file), raw, { mode: 0o600, flag: 'wx' }); blocks.push({ file, sha256: sha256(raw) });
      }
      const file = `${stem}.wav`, raw = wavBytes(value.audio);
      await writeFile(resolve(dest, file), raw, { mode: 0o600, flag: 'wx' });
      receipts.push({ id: selected.id, arm, file, blocks, wallSeconds });
      rows.push({ id: selected.id, arm, bucket: bucket(targetSupport(input).longestTargetRunSeconds), inputSha256: selected.sha256,
        outputSha256: sha256(raw), ...deliveryMetrics(input, value.audio, value.routedSamples, value.contextSamples, value.modelCalls, wallSeconds) });
    }
    process.stderr.write(`long-target file=${rows.length / 2}/${selection.records.length}\n`);
  }
  for (const r of selection.records) await selectedInput(r);
  same(await hashes(IMPLEMENTATION), implementation, 'implementation-drift');
  same(await sealedBindings(), sealedImplementation, 'sealed-implementation-drift');
  const preservedAfter = await hashes(PRESERVED); same(preservedBefore, preservedAfter, 'preserved');
  const execution = { mode: 'local-inference', provider: 'cpu', threads: 1, files: selection.records.length,
    detectorWallSeconds, totalWallSeconds: (performance.now() - started) / 1000 };
  const receipt = { schema: 'long-target-receipt@1', selectionSha256, baselineReferenceRaw, stage, segmentation, policy, records: receipts, execution };
  await put(resolve(dest, 'receipt.json'), receipt);
  const bindings = { selectionSha256, receiptSha256: sha256(await readFile(resolve(dest, 'receipt.json'))), implementation, sealedImplementation, preservedBefore, preservedAfter };
  const report = assembleReport(rows, selection, bindings, execution); assertReport(report);
  const cached = resolve(dest, 'cached-report.json'); await put(cached, report);
  await checkReport({ reportPath: cached, privateOut: dest });
  await publish(o.out, report); return report;
}
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { select: { type: 'boolean' }, pool: { type: 'string' },
      selection: { type: 'string' }, 'private-out': { type: 'string' },
      'baseline-private': { type: 'string' }, out: { type: 'string' } } });
    if (v.select) {
      if (!v.pool || v['private-out'] || v.out || v['baseline-private']) fail('arguments');
      const list = await selectFiles(v.pool); validateSelection(list);
      if (v.selection) await put(resolve(v.selection), list);
      process.stdout.write(JSON.stringify(list, null, 2) + '\n'); return 0;
    }
    if (!v.selection || !v['private-out'] || v.pool) fail('arguments');
    const report = await runProbe({ selection: resolve(v.selection),
      privateOut: resolve(v['private-out']), baselinePrivate: v['baseline-private'], out: resolve(v.out || resolve(ROOT, PUBLIC)) });
    process.stdout.write(JSON.stringify({ ok: true, files: report.selection.files, scope: report.scope }) + '\n'); return 0;
  } catch (e) {
    process.stderr.write((e.message?.startsWith('CAUSE=long-target-') ? e.message : 'CAUSE=long-target-input-or-runtime') + '\n'); return 1;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
