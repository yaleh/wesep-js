#!/usr/bin/env node
// Admission only. No candidate implementation, test manifest, audio reader or scorer.
import { readFile } from 'node:fs/promises';
import { verify, createPublicKey } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { fail, sha256, validateShape } from './validate-manifest.mjs';

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
}
export const policyDigest = contract => sha256(canonicalJson(contract));
async function readJson(path, cause) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { fail(cause); }
}
function budgetComplete(contract) {
  if (Object.values(contract.budgets).some(value => value === null)) fail('policy-budget-incomplete');
  const support = contract.sufficiency;
  for (const key of ['minimumSessionCount', 'minimumListeningHours', 'minimumNonTargetMinutes', 'minimumTargetSeconds', 'minimumEvents', 'minimumClusters']) {
    if (!(support[key] > 0) || (['minimumSessionCount', 'minimumEvents', 'minimumClusters'].includes(key) && !Number.isSafeInteger(support[key]))) fail('policy-budget-incomplete');
  }
  if (!(support.confidenceLevel > 0 && support.confidenceLevel < 1) || support.intervalMethod !== 'session-cluster-bootstrap' ||
    !['natural', 'synthetic'].every(kind => support.requiredScenarios.includes(kind))) fail('policy-budget-incomplete');
}
async function checkApproval(policy, policyPath, trustPath) {
  try {
    if (!trustPath) fail('policy-approval-invalid');
    // Trust registry is separately provisioned by the authorized review owner.
    // This tool never generates keys/receipts, fetches a key, or trusts one from the policy.
    const trust = await readJson(trustPath, 'policy-approval-invalid');
    if (trust?.schema !== 'wesep-continuous/reviewers@1' || !Array.isArray(trust.reviewers)) fail('policy-approval-invalid');
    const approval = await readJson(resolve(dirname(policyPath), policy.lock.approval), 'policy-approval-invalid');
    const allowed = ['schema', 'reviewerId', 'scope', 'decision', 'approvedAt', 'version', 'policySha256', 'signature'];
    if (!approval || Object.keys(approval).length !== allowed.length || allowed.some(key => !Object.hasOwn(approval, key))) fail('policy-approval-invalid');
    const matching = trust.reviewers.filter(reviewer => reviewer?.id === approval.reviewerId &&
      Array.isArray(reviewer.scopes) && reviewer.scopes.includes('continuous-quality-policy'));
    if (matching.length !== 1 || approval.schema !== 'wesep-continuous/approval@1' ||
      approval.scope !== 'continuous-quality-policy' || approval.decision !== 'approved' ||
      typeof approval.approvedAt !== 'string' || !Number.isFinite(Date.parse(approval.approvedAt)) ||
      approval.version !== policy.contract.version || approval.policySha256 !== policy.lock.policySha256 ||
      typeof approval.signature !== 'string') fail('policy-approval-invalid');
    const publicKey = createPublicKey(matching[0].publicKey);
    const { signature, ...receipt } = approval;
    if (publicKey.asymmetricKeyType !== 'ed25519' || !verify(null, Buffer.from(canonicalJson(receipt)), publicKey, Buffer.from(signature, 'base64'))) fail('policy-approval-invalid');
  } catch { fail('policy-approval-invalid'); }
}
export async function checkPolicyLock({ policyPath, trustPath, operation = 'check', split = 'calibration', testAccessRecord }) {
  if (!['check', 'score', 'tune'].includes(operation) || !['enrollment', 'calibration', 'test'].includes(split)) fail('policy-operation');
  if (operation === 'tune' && (split !== 'calibration' || testAccessRecord !== undefined)) fail('policy-test-tuning');
  const policy = await readJson(policyPath, 'policy-unreadable');
  const schema = await readJson(new URL('./quality-policy.schema.json', import.meta.url), 'policy-unreadable');
  validateShape(policy, schema, 'policy-shape');
  if (policy.status !== 'locked' || policy.lock === null) fail('policy-not-locked');
  if (policy.lock.version !== policy.contract.version) fail('policy-version-mismatch');
  if (policy.lock.policySha256 !== policyDigest(policy.contract)) fail('policy-content-drift');
  budgetComplete(policy.contract);
  await checkApproval(policy, policyPath, trustPath);
  if (operation === 'tune') fail('policy-locked-tuning');
  // A valid policy is necessary, not sufficient: corpus adequacy and interval
  // support must independently pass in a future scorer. This is not that scorer.
  return { schema: 'wesep-continuous/policy-admission@1', admitted: true, policyStatus: 'locked',
    policySha256: policy.lock.policySha256, version: policy.contract.version,
    corpusAdmission: 'not_evaluated', scoringStarted: false, testAudioRead: false };
}
export async function main(args = process.argv.slice(2)) {
  try {
    let values;
    try { values = parseArgs({ args, strict: true, options: { policy: { type: 'string' }, trust: { type: 'string' },
      operation: { type: 'string' }, split: { type: 'string' }, 'test-access-record': { type: 'string' } } }).values; }
    catch { fail('policy-arguments'); }
    if (!values.policy) fail('policy-unreadable');
    const result = await checkPolicyLock({ policyPath: resolve(values.policy), trustPath: values.trust,
      operation: values.operation, split: values.split, testAccessRecord: values['test-access-record'] });
    process.stdout.write(JSON.stringify(result, null, 2) + '\n'); return 0;
  } catch (error) {
    const cause = error.causeCode ?? 'policy-unreadable';
    process.stderr.write(`CAUSE=${cause}\n`);
    process.stdout.write(JSON.stringify({ admitted: false, cause, scoringStarted: false, testAudioRead: false }) + '\n');
    return 1;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
