#!/usr/bin/env node
// Read-only checker: rederive exact truth, all four outputs, output-SV decisions and aggregates.
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { privateDirectory } from '../continuous/run-activity-gates.mjs';
import { digest, readWav, wavBytes } from './real-detectors.mjs';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { ROOT, PUBLIC, ARMS, POLICY, fail, same, json, safeFile, codeBindings, loadSources, placementTruth, executeV2, scoreAudio, baselineOutput, inputAudio, makeReport, publish } from './cascade-v2.mjs';

export function resolvePrivateRoot(explicit, env = process.env, home = homedir()) {
  const root = explicit ?? env.WESEP_CASCADE_V2_PRIVATE ?? resolve(home, '.local/share/wesep-cascade-private/cascade-v2-e2e-20270101-v2');
  if (typeof root !== 'string' || !root.trim()) fail('private-root');
  return resolve(root);
}
// A finite migration of the accepted final run, not an arbitrary old-code allowlist.
// Only this CLI/reader may differ; every inference-affecting source stays exact.
const SEALED = Object.freeze({
  cachedReportSha256: 'a08c25dd7700d7268d8feb264cefff59766351eed4bb1fef520ca70623ea9b06',
  invocationSha256: '671fa3d03722b5c9b550c0e3fe32b2bb035be8b81435b3ef6d5be0e924738ae1',
  outputsSha256: '041e7e81649f3cb9b4e03c30fc9645603767e0fdbef901222d195100bb351d4c',
});
const READER = 'tools/experiments/cascade/check-cascade-v2.mjs';
const readerRecord = implementation => ({ schema:'cascade-v2-read-derivation@1', inferenceAllowed:false, ...SEALED, implementation });
function verifyReader(record, producer, current) {
  same(record, readerRecord(current), 'reader-binding');
  same(Object.keys(producer).sort(), Object.keys(current).sort(), 'implementation-drift');
  same(Object.keys(current).filter(p => producer[p] !== current[p]), [READER], 'implementation-drift');
}
export { placementTruth, executeV2, scoreAudio, compareArms, validateRoutes } from './cascade-v2.mjs';
const exact = (v, keys) => { if (!v || typeof v !== 'object' || Array.isArray(v)) fail('public-shape'); same(Object.keys(v).sort(), [...keys].sort(), 'public-shape'); };
const nonnegative = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const hash = n => typeof n === 'string' && /^[a-f0-9]{64}$/.test(n);
export function assertPublicReport(r) {
  exact(r, ['schema', 'stable', 'stableSha256', ...(Object.hasOwn(r, 'reader') ? ['reader'] : [])]); if (r.schema !== 'cascade-v2@1') fail('public-shape');
  if (r.reader) {
    exact(r.reader, ['schema','inferenceAllowed','cachedReportSha256','invocationSha256','outputsSha256','implementation']);
    same({ ...r.reader, implementation: {} }, readerRecord({}), 'reader-binding');
    exact(r.reader.implementation, Object.keys(r.stable.bindings.implementation));
    if (!Object.values(r.reader.implementation).every(hash)) fail('public-shape');
  }
  const s = r.stable;
  exact(s, ['schema', 'scope', 'policy', 'arms', 'table', 'groups', 'severeWrongPersonCases', 'comparison', 'bindings', 'inference', 'limitations']);
  if (s.schema !== 'cascade-v2-stable@1' || s.scope !== 'heldout-primary-exposed-pilot-not-deployment') fail('public-shape');
  same(s.policy, POLICY, 'policy'); same(s.arms, ARMS, 'public-shape'); exact(s.table, ARMS);
  const metrics = ['records', 'listeningSeconds', 'targetSeconds', 'targetRecall', 'tolerantTargetRecall', 'nonTargetExclusiveSeconds', 'falseAcceptSeconds', 'falseAcceptEvents',
    'severeWrongPersonCases', 'unlabeledWithinClipSeconds', 'separationDuty', 'separationContextDuty', 'unknownSeconds', 'separationSeconds', 'reverifySeconds'];
  const metric = m => {
    for (const k of metrics) if (m[k] !== null && !nonnegative(m[k])) fail('public-metric');
    for (const k of ['targetRecall', 'tolerantTargetRecall', 'separationDuty']) if (m[k] !== null && m[k] > 1) fail('public-metric');
    for (const k of ['records', 'falseAcceptEvents', 'severeWrongPersonCases']) if (!Number.isSafeInteger(m[k])) fail('public-metric');
  };
  for (const m of Object.values(s.table)) { exact(m, metrics); metric(m); }
  if (!Array.isArray(s.groups) || s.groups.length !== 28) fail('public-shape');
  for (const g of s.groups) { exact(g, ['arm', 'scene', ...metrics]); if (!ARMS.includes(g.arm) || !['silence','P0','P1','P2','P3','P4','return'].includes(g.scene)) fail('public-shape'); metric(g); }
  if (!Array.isArray(s.severeWrongPersonCases)) fail('public-shape');
  for (const c of s.severeWrongPersonCases) {
    exact(c, ['arm','recordOrdinal','scene','eventOrdinal','startSeconds','endSeconds','basis']);
    if (!ARMS.includes(c.arm) || !['silence','P0','P1','P2','P3','P4','return'].includes(c.scene) || c.basis !== 'exclusive-nontarget-energy-proxy' ||
        ![c.recordOrdinal,c.eventOrdinal].every(n => Number.isSafeInteger(n) && n >= 0) || ![c.startSeconds,c.endSeconds].every(nonnegative) || c.endSeconds <= c.startSeconds) fail('public-shape');
  }
  exact(s.comparison, ['decision', 'delta', 'deploymentGo']); exact(s.comparison.delta, ['targetRecall','falseAcceptSeconds','severeWrongPersonCases','separationDuty']);
  if (!['go','no_go'].includes(s.comparison.decision) || s.comparison.deploymentGo !== false || !Object.values(s.comparison.delta).every(n => n === null || typeof n === 'number' && Number.isFinite(n))) fail('public-shape');
  exact(s.bindings, ['configSha256','evaluationSha256','scoredSha256','manifestSha256','specSha256','canonicalSha256','implementation','outputsSha256','model','enrollment','baselineInvocationSha256']);
  for (const [k,v] of Object.entries(s.bindings)) if (!['implementation','model','enrollment'].includes(k) && !hash(v)) fail('public-shape');
  exact(s.bindings.enrollment,['role','sourceSha256','usedSha256','usedSamples']);
  if (s.bindings.enrollment.role !== 'primary' || !hash(s.bindings.enrollment.sourceSha256) || !hash(s.bindings.enrollment.usedSha256) ||
      !Number.isSafeInteger(s.bindings.enrollment.usedSamples) || s.bindings.enrollment.usedSamples < 48000 || s.bindings.enrollment.usedSamples > 160000) fail('public-shape');
  exact(s.bindings.model,['onnxSha256','metadataSha256','sumsSha256','licenseSha256','noticesSha256','riskAcceptanceSha256','licenseStatus','sourceRevision','family','outputNormalization']);
  for (const [k,v] of Object.entries(s.bindings.model)) if (typeof v !== 'string' || (k.endsWith('Sha256') ? !hash(v) : !/^[a-zA-Z0-9; ._-]+$/.test(v))) fail('public-shape');
  exact(s.bindings.implementation, ['tools/experiments/cascade/run-real-cascade.mjs','tools/experiments/cascade/cascade-v2.mjs','tools/experiments/cascade/check-cascade-v2.mjs','tools/experiments/cascade/check-decision-scoring.mjs',
    'tools/experiments/cascade/score-clusters.mjs','tools/experiments/cascade/decision-stage.mjs','tools/experiments/cascade/real-detectors.mjs',
    'tools/experiments/continuous/run-oracle-routing.mjs','tools/experiments/continuous/pilot-contract.mjs','tools/experiments/continuous/run-activity-gates.mjs',
    'tools/experiments/continuous/activity-policy.mjs','tools/experiments/continuous/metrics.mjs',
    'src/extractor.ts','src/model.ts','src/runtime/node.ts','src/audio.ts','src/errors.ts','src/quality.ts']);
  if (!Object.values(s.bindings.implementation).every(hash)) fail('public-shape');
  exact(s.inference, ['newBaselineCalls','newOverlapCalls','newDecisionCalls','separationCalls','reverifyCalls','baselineWholeRunSeconds','separationRuntime','reverifyRuntime']);
  for (const [k,v] of Object.entries(s.inference)) if (!['separationRuntime','reverifyRuntime'].includes(k) && !nonnegative(v)) fail('public-shape');
  if (s.inference.newBaselineCalls || s.inference.newOverlapCalls || s.inference.newDecisionCalls || s.inference.separationCalls !== s.inference.reverifyCalls) fail('public-shape');
  if (s.inference.separationCalls) {
    exact(s.inference.separationRuntime,['name','version','threads']);
    if (s.inference.separationRuntime.name !== 'onnxruntime-node' || !/^[0-9.]+$/.test(s.inference.separationRuntime.version) || s.inference.separationRuntime.threads !== 1) fail('public-shape');
    exact(s.inference.reverifyRuntime,['name','version','provider','threads']);
    if (s.inference.reverifyRuntime.name !== 'sherpa-onnx' || !/^[0-9.]+$/.test(s.inference.reverifyRuntime.version) ||
        s.inference.reverifyRuntime.provider !== 'cpu' || s.inference.reverifyRuntime.threads !== 1) fail('public-shape');
  } else if (s.inference.separationRuntime !== null || s.inference.reverifyRuntime !== null) fail('public-shape');
  if (!Array.isArray(s.limitations) || !s.limitations.every(x => typeof x === 'string' && /^[a-z0-9-]+$/.test(x))) fail('public-shape');
  if (!hash(r.stableSha256) || digest(s) !== r.stableSha256) fail('public-digest');
}
export async function checkCascadeV2({ reportPath, privateOut = resolvePrivateRoot(), deriveReader = false }) {
  const dest = await privateDirectory(resolvePrivateRoot(privateOut), false);
  const invocationRaw = await safeFile(resolve(dest, 'invocation.json')), invocation = JSON.parse(invocationRaw);
  const current = await codeBindings();
  const report = deriveReader ? { ...await json(resolve(dest,'cached-report.json')), reader:readerRecord(current) } : await json(reportPath);
  assertPublicReport(report);
  same(invocation.policy, POLICY, 'policy');
  if (report.reader) verifyReader(report.reader, invocation.bindings.implementation, current);
  else same(invocation.bindings.implementation, current, 'implementation-drift');
  const ctx = await loadSources(invocation.options);
  const outputRaw = await safeFile(resolve(dest, 'outputs.json')), saved = JSON.parse(outputRaw);
  const bindings = { ...ctx.bindings, manifestSha256: ctx.manifestSha256, specSha256: ctx.specSha256, canonicalSha256: ctx.canonicalSha256,
    implementation: invocation.bindings.implementation, outputsSha256: sha256(outputRaw) };
  same(bindings, report.stable.bindings, 'bindings');
  const { outputsSha256, ...sourceBindings } = bindings; same(sourceBindings, invocation.bindings, 'invocation-binding');
  const rows = [], records = ctx.old.content.manifest.filter(r => r.split === 'heldout'); let calls = 0;
  if (saved.receipts?.length !== records.length || saved.rows?.length !== records.length * 4) fail('coverage');
  for (const [ordinal, record] of records.entries()) {
    const input = await inputAudio(ctx, record), truth = placementTruth(ctx.old.content.recipes.find(r => r.id === record.id), ctx.old.content.selection);
    for (const arm of ARMS) {
      let value;
      if (arm !== 'V2') value = await baselineOutput(ctx, record, ordinal, arm, input);
      else {
        const r = saved.receipts[ordinal], contract = ctx.scored.records.find(r => r.id === record.id).contract;
        if (r.recordOrdinal !== ordinal || r.inputSha256 !== record.sha256 || r.file !== `${ordinal}-V2.wav`) fail('output-binding');
        same(r.truth, truth, 'label-source'); same(r.contract, contract, 'decision-binding');
        const blocks = [];
        for (const [i,b] of r.blocks.entries()) {
          if (b.file !== `${ordinal}-context-${i}.wav`) fail('separation-name');
          const raw = await safeFile(resolve(dest,b.file)); if (sha256(raw) !== b.separatedSha256) fail('separation-bytes');
          if (![b.separationSeconds,b.elapsedSeconds].every(nonnegative)) fail('timing');
          blocks.push({ ...b, separated: readWav(raw) });
        }
        const result = await executeV2(input, contract, () => fail('inference-in-checker'), () => fail('inference-in-checker'), ctx.evaluation.references, ctx.evaluation.cohort, ctx.config.policy, { routes: r.routes, blocks });
        const actual = result.blocks.map(({separated, ...b}, i) => ({...b, file: `${ordinal}-context-${i}.wav`}));
        same(actual,r.blocks,'output-reverify-binding');
        const raw = await safeFile(resolve(dest,r.file));
        if (sha256(raw) !== r.outputSha256) fail('output-hash');
        same(raw, wavBytes(result.audio), 'output-route-reverify');
        if (r.maxBufferedSamples !== result.maxBufferedSamples || r.maxBufferedSamples > 24000) fail('unknown-buffer');
        calls += blocks.length;
        value = { audio: result.audio, routedSamples: result.routedSamples, unknownSamples: result.unknownSamples, contextSamples: blocks.length * 32000,
          separationSeconds: blocks.reduce((n,b) => n + b.separationSeconds,0), reverifySeconds: blocks.reduce((n,b) => n + b.elapsedSeconds,0), outputSha256: sha256(raw) };
      }
      const {audio, ...meta} = value;
      rows.push({recordOrdinal: ordinal, arm, scene: record.scene, ...meta, metrics: scoreAudio(audio,truth)});
    }
  }
  same(rows,saved.rows,'metrics');
  const baselineExecution = ctx.baselineExecution;
  const execution = {newBaselineCalls:0,newOverlapCalls:0,newDecisionCalls:0,separationCalls:calls,reverifyCalls:calls,
    separationRuntime:calls ? ctx.canonical.stable.runtime : null,
    reverifyRuntime:calls ? {name:'sherpa-onnx',version:ctx.inference.inference.runtimeVersion,provider:'cpu',threads:1} : null,
    baselineWholeRunSeconds: Number(BigInt(baselineExecution.finishedNs)-BigInt(ctx.baselineInvocation.startedNs))/1e9};
  same(execution,saved.execution,'inference-counts');
  const { reader, ...producerReport } = report;
  same(makeReport(rows,bindings,execution),producerReport,'report-rederivation');
  if (reader) {
    // Check the immutable anchors after semantic replay, so rebound negative
    // controls must still reach the actual label/route/calibration invariants.
    same(sha256(await safeFile(resolve(dest,'cached-report.json'))), SEALED.cachedReportSha256, 'reader-producer-report');
    same(sha256(invocationRaw), SEALED.invocationSha256, 'reader-producer-invocation');
    same(sha256(outputRaw), SEALED.outputsSha256, 'reader-producer-outputs');
    same(await json(resolve(dest,'cached-report.json')), producerReport, 'reader-producer-report');
    same(await codeBindings(), current, 'implementation-drift');
  }
  if (deriveReader) await publish(reportPath, report);
  return {ok:true, arms:ARMS, records:records.length, labelSource:POLICY.labelSource, decision:report.stable.comparison.decision,
    stableSha256:report.stableSha256, rederivedOutputReverifications:calls, newInferenceCalls:0};
}
const ALLOWED = ['tools/experiments/cascade/run-real-cascade.mjs','tools/experiments/cascade/cascade-v2.mjs','tools/experiments/cascade/check-cascade-v2.mjs',
  'test/cascade-v2.test.ts',PUBLIC,'docs/experiments/cascade-v2.md','tasks/gap-cascade-v2-e2e.md','evidence/cascade/activity-root-reader-derivation.json'];
export async function checkScope(injected) {
  let entries = injected;
  if (!entries) {
    const git = (...args) => execFileSync('git',['-C',ROOT,...args],{encoding:'utf8',maxBuffer:16*1024*1024});
    if (git('branch','--show-current').trim() !== 'task/gap-cascade-v2-e2e') return {ok:true,evaluated:false};
    const base = git('merge-base','develop','HEAD').trim();
    const paths = [...new Set([...git('diff','--name-only','-z',base).split('\0'),...git('ls-files','--others','--exclude-standard','-z').split('\0')].filter(Boolean))];
    entries = await Promise.all(paths.map(async path => ({path,bytes:await readFile(resolve(ROOT,path),'utf8').catch(()=> '')})));
  }
  const violations = [];
  for (const {path,bytes} of entries) {
    if (!ALLOWED.includes(path)) violations.push('scope');
    if (/\.(wav|f32|onnx|npz|mp3|m4a|jsonl)$/i.test(path)) violations.push('private-media');
    if (path === PUBLIC) try { assertPublicReport(JSON.parse(bytes)); } catch { violations.push('public-payload'); }
  }
  return {ok:violations.length===0,evaluated:true,violations};
}
export async function main(args = process.argv.slice(2)) {
  try {
    const {values:v} = parseArgs({args,strict:true,options:{report:{type:'string'},private:{type:'string'},'derive-reader':{type:'boolean'}}});
    if (!v.report) fail('arguments');
    console.log(JSON.stringify(await checkCascadeV2({reportPath:resolve(v.report),privateOut:resolvePrivateRoot(v.private),deriveReader:v['derive-reader']}))); return 0;
  } catch(e) { console.error(/^CAUSE=/.test(e.message) ? e.message : 'CAUSE=cascade-v2-check-input'); return 1; }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
