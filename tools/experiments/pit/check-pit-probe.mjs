#!/usr/bin/env node
// Recompute from raw private tracks, original mixtures and placement. Never trusts public scores.
import { resolve } from 'node:path';
import { readFile, lstat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { ROOT, POLICY, json, same, digest, fail, pinned, privatePath, admit, baseline, assemble, assertPublic, codeBindings } from './run-pit-probe.mjs';

export async function check(report, privateRoot) {
  assertPublic(report);
  const dir = await privatePath(privateRoot), st = await lstat(dir);
  if (!st.isDirectory() || st.isSymbolicLink() || (st.mode & 0o077)) fail('private-permissions');
  const lock = await json(resolve(dir, 'pre-run-lock.json'));
  same(lock.policy, POLICY, 'policy');
  if (report.bindings.lockSha256 !== digest(lock)) fail('lock-hash');
  const current = await codeBindings();
  if (JSON.stringify(current) !== JSON.stringify(lock.implementation)) {
    const derivation = await json(resolve(ROOT, 'evidence/pit/read-derivation.json'));
    if (derivation.schema !== 'pit-terminal-read-derivation@1' || derivation.inferenceAllowed !== false ||
        derivation.sourceLockSha256 !== digest(lock)) fail('read-derivation');
    same(derivation.producer, lock.implementation, 'producer-identity');
    same(derivation.reader, current, 'reader-identity');
    const tracked = JSON.parse(await readFile(resolve(ROOT, 'evidence/pit/pit-probe.json'), 'utf8'));
    if (derivation.sourceReceiptSha256 !== tracked.bindings.receiptSha256 ||
        derivation.sourceReceiptSha256 !== report.bindings.receiptSha256 ||
        derivation.sourceLockSha256 !== tracked.bindings.lockSha256) fail('terminal-source');
  }
  const acquisition = JSON.parse(await pinned(lock.acquisition, lock.acquisitionSha256));
  same(acquisition.model, lock.model, 'model-binding');
  for (const file of acquisition.files) await pinned(resolve(acquisition.root, file.name), file.sha256);
  const data = await admit(lock.inputs, lock.placement);
  const { checkModels } = await import('../continuous/run-activity-gates.mjs');
  const speaker = await checkModels(lock.registry.activityModels);
  same(await json(resolve(dir, 'request.json')), { policy: POLICY, privateOut: dir, model: lock.registry,
    referencePath: data.referencePath, referenceSha256: data.referenceSha256, sv: speaker.sv,
    records: data.rows.map(r => ({ id: r.id, path: r.inputPath, sha256: r.sha256, frames: 80000 })) }, 'request-lock-binding');
  const prior = await baseline(data.rows, lock.registry.baselineRoot, data.referenceSha256);
  same(prior.bindings, lock.baseline, 'baseline-drift');
  const receiptBytes = await pinned(resolve(dir, 'receipt.json'), report.bindings.receiptSha256), receipt = JSON.parse(receiptBytes);
  if (BigInt(receipt.startedNs) <= BigInt(lock.lockedNs)) fail('lock-order');
  {
    // No separation repeat: only verify that stored embeddings actually derive from the sealed raw tracks and ref3.
    const r = spawnSync(lock.registry.python, ['-I', resolve(ROOT, 'tools/experiments/pit/adapters/mossformer.py'),
      '--verify-embeddings', resolve(dir, 'request.json')], { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 1048576,
      env: { ...process.env, OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1', MKL_NUM_THREADS: '1' } });
    if (r.status !== 0 || r.error) fail('embedding-recompute');
  }
  const recomputed = await assemble(dir, lock, data, prior, receipt);
  same(report, recomputed, 'report-recompute');
  return { ok: true, records: 4, source: 'private-raw-tracks+recomputed-CAM++-embeddings+frozen-placement', separationReruns: 0 };
}
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, options: { report: { type: 'string' }, private: { type: 'string' }, 'tamper-selected': { type: 'boolean' } } });
    if (!v.report || !v.private) fail('arguments');
    const report = JSON.parse(await readFile(v.report, 'utf8'));
    if (v['tamper-selected']) report.rows[0].selections[0] = report.rows[0].selections[0] === 0 ? 1 : 0;
    const result = await check(report, v.private); process.stdout.write(JSON.stringify(result) + '\n'); return 0;
  } catch (e) { process.stderr.write(`CAUSE=${e.message?.startsWith('pit-') ? e.message : 'pit-check-input'}\n`); return 1; }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
