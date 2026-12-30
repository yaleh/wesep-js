#!/usr/bin/env node
// Metadata freeze only. Existing media are hashed, never copied, decoded or scored.
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { canonicalJson, policyDigest } from './check-policy-lock.mjs';
import { sha256, fail } from './validate-manifest.mjs';
import { readJson, normalizeInput, protectOutputs, inputPaths, evaluateContent, failureAudit, emitAudit, assertPublicCorpusAudit } from './audit-corpus.mjs';

/**
 * --manifest: private corpus-input@1 {manifest: protocol manifest@1, labels,
 * declaredSessionCount, oracleReferences:[{recordId,referenceId}]}. Each label has
 * recordId, language (zh|unknown), reliable, nonempty owner provenance, uncertain
 * intervals and scenes:[{kind: silence|environment|P0..P4|return, range:[a,b]}].
 * Ranges are seconds relative to the protocol record. Scene/identity assertions
 * require authorized human/source provenance; this metadata tool cannot hear or
 * authenticate them. Coarse placement labels must remain unreliable.
 * Plain protocol manifests become drafts with explicitly unknown labels.
 * --private-out: NEW directory outside the repository, mode 0700; no media copied.
 * --policy/--trust: existing contract and independently provisioned trust registry.
 * --out: closed public aggregate only. Exit 1 includes drafts: NOT completion.
 * The stable digest binds manifest, labels, oracle declarations and policy content;
 * timestamps and output directories never enter it. Approval is always rechecked.
 */
export async function buildCorpus({ manifestPath, policyPath, trustPath, privateOut, out }) {
  const input = await readJson(manifestPath);
  await protectOutputs({ privateOut, out, inputs: await inputPaths(manifestPath, input, policyPath, trustPath) });
  const content = normalizeInput(input, dirname(manifestPath));
  const policy = await readJson(policyPath, 'policy-unreadable');
  content.policySha256 = policyDigest(policy.contract);
  // Invalid identities, lineage, assets or structurally malformed labels never produce a draft.
  // A valid-but-inadequate corpus/pending budget may produce a clearly non-admitted draft.
  const result = await evaluateContent(content, { baseDir: dirname(manifestPath), policyPath, trustPath });
  if (!privateOut) fail('corpus-arguments');
  // Exclusive output directory: never overwrite prior freeze/input material.
  try { await mkdir(privateOut, { mode: 0o700 }); }
  catch (e) { fail(e.code === 'EEXIST' ? 'corpus-private-output-exists' : 'corpus-output'); }
  const frozen = { schema: 'wesep-continuous/frozen-corpus@1', content, contentSha256: sha256(canonicalJson(content)) };
  try {
    await writeFile(resolve(privateOut, 'manifest.json'), canonicalJson(frozen) + '\n', { flag: 'wx', mode: 0o600 });
    await writeFile(resolve(privateOut, 'labels.json'), canonicalJson(content.labels) + '\n', { flag: 'wx', mode: 0o600 });
    await writeFile(resolve(privateOut, 'digest.sha256'), frozen.contentSha256 + '\n', { flag: 'wx', mode: 0o600 });
  } catch {
    // Only this call's newly created directory is owned here; never remove an existing destination.
    await rm(privateOut, { recursive: true, force: true }); fail('corpus-output');
  }
  return result;
}
export async function main(args = process.argv.slice(2)) {
  if (args.includes('--profile') || args.some(a => a.startsWith('--profile='))) {
    const { pilotMain } = await import('./pilot-contract.mjs');
    return pilotMain('build', args, assertPublicCorpusAudit);
  }
  let out, result;
  try {
    let v;
    try { v = parseArgs({ args, strict: true, options: { manifest: { type: 'string' }, policy: { type: 'string' },
      trust: { type: 'string' }, 'private-out': { type: 'string' }, out: { type: 'string' } } }).values; }
    catch { fail('corpus-arguments'); }
    if (!v.manifest || !v.policy || !v['private-out']) fail('corpus-arguments');
    // Guard even malformed inputs before assigning the public output destination.
    let input;
    try { input = await readJson(v.manifest); } catch { /* guard aliases before reporting malformed input */ }
    await protectOutputs({ privateOut: v['private-out'], out: v.out,
      inputs: await inputPaths(v.manifest, input, v.policy, v.trust) });
    out = v.out;
    result = await buildCorpus({ manifestPath: resolve(v.manifest), policyPath: resolve(v.policy), trustPath: v.trust,
      privateOut: resolve(v['private-out']), out });
  } catch (e) { result = failureAudit(e.causeCode); }
  try { return await emitAudit(result, out); }
  catch { return emitAudit(failureAudit('corpus-output')); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
