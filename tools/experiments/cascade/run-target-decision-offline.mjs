#!/usr/bin/env node
// Offline JSON-only reader. Paths stay local; only aggregate metrics and hashes are published.
import { readFile, writeFile, rename, unlink, readdir, realpath } from 'node:fs/promises';
import { resolve, dirname, relative } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { applyPolicy } from '../continuous/activity-policy.mjs';
import { IDS, POLICY, digest, fail, evaluateRecord, makeReport, assertReport } from './target-decision-offline.mjs';
export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/target-decision-offline.json';
export const IMPLEMENTATION = ['target-decision-offline.mjs', 'run-target-decision-offline.mjs', 'check-target-decision-offline.mjs'].map(n => `tools/experiments/cascade/${n}`);
export const defaultCacheRoot = () => resolve(homedir(), '.local/share/wesep-continuous-private');
const RUNS = { calibration: 'activity-gate-rejection-20270101-run1', heldout: 'activity-gate-three-arm-20261231-44f4d19' };
async function load(path, key, hashes) {
  let raw;
  try { raw = await readFile(path); } catch { fail(`missing-input:${key}`); }
  hashes[key] = sha256(raw);
  try { return JSON.parse(raw); } catch { fail(`malformed-input:${key}`); }
}
export async function preservedBindings(root = ROOT) {
  const hashes = {};
  const excluded = new Set([...IMPLEMENTATION, PUBLIC, 'test/target-decision-offline.test.ts', 'docs/experiments/target-decision-offline.md']);
  async function walk(dir) {
    for (const ent of (await readdir(resolve(root, dir), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
      const name = `${dir}/${ent.name}`;
      if (excluded.has(name)) continue;
      if (ent.isDirectory()) await walk(name);
      else if (ent.isFile() && /\.(?:mjs|ts|json|md)$/.test(ent.name)) hashes[name] = sha256(await readFile(resolve(root, name)));
    }
  }
  for (const dir of ['src', 'tools', 'test', 'evidence', 'docs']) await walk(dir);
  return { files: Object.keys(hashes).length, sha256: digest(hashes) };
}
export async function deriveReport({ cacheRoot = defaultCacheRoot(), root = ROOT } = {}) {
  const preservedBefore = await preservedBindings(root), hashes = {}, rows = [];
  const referenceImplementationSha256 = sha256(await readFile(resolve(root, 'tools/experiments/continuous/activity-policy.mjs')));
  for (const split of ['calibration', 'heldout']) {
    const dir = resolve(cacheRoot, RUNS[split]);
    const stage = await load(resolve(dir, `${split}-inference.json`), `${split}Inference`, hashes);
    const invocation = await load(resolve(dir, 'invocation.json'), `${split}Invocation`, hashes);
    if (typeof invocation.options?.manifestPath !== 'string') fail(`manifest-location:${split}`);
    const frozen = await load(invocation.options.manifestPath, `${split}Manifest`, hashes);
    if (frozen.contentSha256 !== digest(frozen.content) || invocation.bindings.content !== frozen.contentSha256 ||
        invocation.bindings.labels !== digest(frozen.content.labels) || invocation.bindings.manifest !== digest(frozen.content.manifest)) fail(`frozen-bindings:${split}`);
    if (stage.split !== split || stage.references?.primaryId !== 'source-3' || stage.references?.sensitivityId !== 'source-4') fail(`cache-shape:${split}`);
    let historical;
    if (split === 'heldout') {
      historical = await load(resolve(dir, 'heldout-scores.json'), 'historicalHeldoutScores', hashes);
      const lock = await load(resolve(dir, 'policy-lock.json'), 'historicalPolicyLock', hashes);
      if (!isDeepStrictEqual(lock.payload.policy, POLICY) || historical.lockSha256 !== digest(lock) || lock.bindings.content !== frozen.contentSha256) fail('historical-lock');
    }
    // Frozen legacy implementation is a reference control, NOT invented historical evidence.
    for (const id of IDS[split]) {
      const matches = stage.records.filter(r => r.id === id), records = frozen.content.manifest.filter(r => r.id === id && r.split === split);
      const labels = frozen.content.labels.filter(l => l.recordId === id);
      if (matches.length !== 1 || records.length !== 1 || labels.length !== 1) fail(`record-scope:${split}:${id}`);
      const expectedRows = historical?.primary?.filter(r => r.id === id);
      if (historical && expectedRows?.length !== 1) fail(`historical-record:${id}`);
      const expected = expectedRows?.[0].arms?.diarization;
      if (historical && (!expected || !Array.isArray(expected.kept) || !Array.isArray(expected.unknown) || !expected.clustering)) fail(`historical-record:${id}`);
      const referenceExpected = () => applyPolicy({ ...stage, records: [matches[0]] }, frozen, POLICY)[0].arms.diarization;
      const row = evaluateRecord({ id, frames: records[0].durationSamples, windows: matches[0].windows.filter(w => w.windowSeconds === POLICY.windowSeconds),
        reference: stage.references.primary, label: labels[0], expected, referenceExpected });
      rows.push({ split, ...row,
        baselineSource: { mode: historical ? 'historical' : 'frozen-recompute', isHistoricalEvidence: !!historical,
          implementationSha256: referenceImplementationSha256, invocationSha256: hashes[`${split}Invocation`],
          artifactSha256: historical ? hashes.historicalHeldoutScores : null,
          policyLockSha256: historical ? hashes.historicalPolicyLock : null,
          clusteringSha256: historical ? digest(expected.clustering) : null },
        referenceParity: { comparedSamples: records[0].durationSamples, mismatchSamples: 0 } });
    }
  }
  const implementation = Object.fromEntries(await Promise.all(IMPLEMENTATION.map(async p => [p, sha256(await readFile(resolve(root, p)))])));
  const preservedAfter = await preservedBindings(root);
  if (!isDeepStrictEqual(preservedBefore, preservedAfter)) fail('preserved-byte-drift');
  return makeReport(rows, { inputs: hashes, implementation, referenceImplementationSha256, preservedBefore, preservedAfter });
}
export async function publishReport(report, out = resolve(ROOT, PUBLIC)) {
  const dest = resolve(out), allowed = resolve(ROOT, PUBLIC);
  if (dest !== allowed || await realpath(dirname(dest)) !== dirname(allowed)) fail('public-destination');
  assertReport(report);
  const existing = await readFile(dest, 'utf8').catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
  if (existing !== null) assertReport(JSON.parse(existing));
  const temp = `${dest}.${randomUUID()}.tmp`;
  try { await writeFile(temp, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o644 }); await rename(temp, dest); }
  finally { await unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
}
export async function main(args = process.argv.slice(2)) {
  try {
    const { values } = parseArgs({ args, strict: true, options: { 'cache-root': { type: 'string' }, out: { type: 'string' } } });
    const report = await deriveReport({ cacheRoot: values['cache-root'] });
    await publishReport(report, values.out);
    process.stdout.write(JSON.stringify({ ok: true, records: report.records.length, newInferenceCalls: report.newInferenceCalls,
      baselineParity: report.baselineParity, decision: report.decision }) + '\n'); return 0;
  } catch (e) {
    process.stderr.write((e.message?.startsWith('CAUSE=target-decision-offline-') ? e.message : 'CAUSE=target-decision-offline-input-or-runtime') + '\n'); return 1;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
