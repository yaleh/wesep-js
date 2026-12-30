#!/usr/bin/env node
// Offline admission boundary. Required model license facts are currently unavailable.
// No inference is performed on refusal. This is NOT a completed scoring experiment.
import { readFile, writeFile, lstat, realpath, rename, unlink } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import { auditPilot, checkPilotApproval, PROFILE } from './pilot-contract.mjs';
import { checkPolicyLock } from './check-policy-lock.mjs';
import { fail, sha256 } from './validate-manifest.mjs';
import { digest, ARMS, CONVENTIONS, assertLock } from './activity-policy.mjs';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
export const MODEL_IDENTITIES = Object.freeze({
  vad: { id: 'silero-vad-local-onnx', version: 'sha256:1a153a22f4509e292a94e67d6f9b85e8deb25b4988682b7e174c65279d8788e3', sha256: '1a153a22f4509e292a94e67d6f9b85e8deb25b4988682b7e174c65279d8788e3', languages: ['language-independent-vad'], licenseStatus: 'missing-local-weight-license-evidence' },
  sv: { id: '3dspeaker-campplus-zh-en-16k-common-advanced', version: 'sha256:53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b', sha256: '53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b', languages: ['zh', 'en'], licenseStatus: 'missing-local-weight-license-evidence' },
});
const json = async (p, cause = 'activity-input') => {
  try { return JSON.parse(await readFile(p, 'utf8')); } catch { fail(cause); }
};
const raw = async (p, cause) => { try { return await readFile(p); } catch { fail(cause); } };
export async function admitPilotInputs({ specPath, manifestPath, strategyPath }) {
  // Consume, do not copy or reinterpret, the upstream authority and split/label checks.
  const approval = await checkPilotApproval(specPath);
  const audit = await auditPilot({ specPath, manifestPath });
  const frozen = await json(manifestPath);
  const bindings = { ...audit.bindings, conventions: digest(CONVENTIONS), models: digest(MODEL_IDENTITIES) };
  if (strategyPath) assertLock(await json(strategyPath, 'activity-lock-drift'), bindings);
  return { approval, audit, frozen, bindings };
}
export async function checkModels(modelsPath) {
  const models = await json(modelsPath, 'activity-model');
  if (models?.schema !== 'activity-models@1' || !models.vad || !models.sv || models.diarization !== 'sv-window-clustering') fail('activity-model');
  for (const key of ['vad', 'sv']) {
    const actual = models[key], expected = MODEL_IDENTITIES[key];
    if (actual.id !== expected.id || actual.version !== expected.version || actual.sha256 !== expected.sha256 || digest(actual.languages) !== digest(expected.languages) ||
        sha256(await raw(actual.path, 'activity-model')) !== expected.sha256) fail('activity-model');
    // An operator-supplied registry, a runtime license, or a plausible license name
    // cannot establish the missing association between weight bytes and a grant.
    if (actual.license?.status !== 'missing') fail('activity-model-license-unverified');
  }
  fail('activity-model-license-missing');
}
export async function validateStoredRun(options) {
  await admitPilotInputs(options);
  // Rebuild must never fall back to inference or manufacture an evaluation receipt.
  await json(resolve(options.privateOut, 'policy-lock.json'), 'activity-rebuild-missing');
  await json(resolve(options.privateOut, 'heldout-scores.json'), 'activity-rebuild-missing');
  fail('activity-rebuild-unavailable');
}
export async function rebuild(options) { return validateStoredRun(options); }
export function refusalReport(cause, corpusAdmitted = false) {
  return { schema: 'wesep-continuous/activity-gate-evaluation@1', profile: PROFILE,
    experimentStatus: 'not_evaluable', pilotDecision: 'not_evaluated', inferentialStatus: 'not_evaluated', deploymentGo: false,
    admitted: false, corpusAdmitted, scoringStarted: false, finalHeldoutEvaluations: 0,
    requiredArms: ARMS, executedArms: [], cause,
    assets: MODEL_IDENTITIES,
    limitations: ['model-weight-license-evidence-missing', 'no-inference-no-calibration-no-heldout-evaluation',
      'runtime-license-is-not-model-license', 'not-a-quality-result-or-completed-experiment'], exitCode: 1 };
}
export function assertPublicReport(value) {
  if (!value || !/^activity-[a-z-]+$|^pilot-[a-z-]+$|^policy-[a-z-]+$/.test(value.cause) ||
      digest(value) !== digest(refusalReport(value.cause, value.corpusAdmitted)) || typeof value.corpusAdmitted !== 'boolean') fail('activity-public-payload');
}
async function publicDestination(out) {
  const expected = resolve(repo, 'evidence/continuous/activity-gate-evaluation.json');
  if (resolve(out) !== expected || resolve(await realpath(dirname(out)), 'activity-gate-evaluation.json') !== expected) fail('activity-public-output-location');
  const info = await lstat(out).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
  if (info && (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1)) fail('activity-output-alias');
  if (info) assertPublicReport(await json(out, 'activity-output-alias'));
}
export async function main(args = process.argv.slice(2)) {
  let values, corpusAdmitted = false;
  try {
    try { values = parseArgs({ args, strict: true, options: { profile: { type: 'string', default: 'legacy-strict' },
      'pilot-contract': { type: 'string' }, manifest: { type: 'string' }, models: { type: 'string' },
      policy: { type: 'string' }, trust: { type: 'string' }, strategy: { type: 'string' },
      'private-out': { type: 'string' }, out: { type: 'string' }, rebuild: { type: 'boolean' },
      'admission-only': { type: 'boolean' } } }).values; } catch { fail('activity-arguments'); }
    if (values.profile === 'legacy-strict') {
      if (!values.policy) fail('policy-unreadable');
      await checkPolicyLock({ policyPath: resolve(values.policy), trustPath: values.trust });
      // A signed policy is necessary, not sufficient. No strict execution is claimed.
      fail('activity-legacy-scoring-unimplemented');
    }
    if (values.profile !== PROFILE || !values['pilot-contract'] || !values.manifest || !values.models || !values['private-out']) fail('activity-arguments');
    if (values.out) await publicDestination(values.out);
    const options = { specPath: resolve(values['pilot-contract']), manifestPath: resolve(values.manifest),
      modelsPath: resolve(values.models), privateOut: resolve(values['private-out']), strategyPath: values.strategy && resolve(values.strategy) };
    await admitPilotInputs(options); corpusAdmitted = true;
    if (values.rebuild) await rebuild(options);
    await checkModels(options.modelsPath);
    // Fail closed even if model admission is extended without an implementation.
    fail('activity-scoring-unimplemented');
  } catch (error) {
    const candidate = error.causeCode;
    const cause = typeof candidate === 'string' && /^(activity|pilot|policy)-[a-z-]+$/.test(candidate) ? candidate : 'activity-input';
    const report = refusalReport(cause, corpusAdmitted); assertPublicReport(report);
    // Refusal artifacts contain no private paths, labels, timestamps or scored data.
    if (values?.out) {
      try {
        await publicDestination(values.out);
        const temporary = resolve(dirname(values.out), `.activity-${randomUUID()}.tmp`);
        try { await writeFile(temporary, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 }); await rename(temporary, values.out); }
        finally { await unlink(temporary).catch(() => {}); }
      } catch { /* Never overwrite an unsafe destination while reporting a refusal. */ }
    }
    process.stderr.write(`CAUSE=${cause}\n`); process.stdout.write(JSON.stringify(report, null, 2) + '\n'); return 1;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
