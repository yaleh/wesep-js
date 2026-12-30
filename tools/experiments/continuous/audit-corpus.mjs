#!/usr/bin/env node
// Offline identity/support audit. No decoder, candidate, tuning or scoring path.
import { readFile, writeFile, realpath, stat } from 'node:fs/promises';
import { resolve, dirname, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { execFileSync } from 'node:child_process';
import { validateManifest, validateShape, sha256, fail } from './validate-manifest.mjs';
import { canonicalJson, policyDigest, checkPolicyLock } from './check-policy-lock.mjs';
import { mergeIntervals } from './metrics.mjs';
import { assertPublicPilotReport } from './pilot-contract.mjs';

export const SCENES = ['silence', 'environment', 'P0', 'P1', 'P2', 'P3', 'P4', 'return'];
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const seconds = intervals => mergeIntervals(intervals).reduce((n, [a, b]) => n + b - a, 0);
const keys = (obj, expected, cause) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) ||
      Object.keys(obj).sort().join('|') !== [...expected].sort().join('|')) fail(cause);
};
export async function readJson(path, cause = 'corpus-input') {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { fail(cause); }
}
export async function resolvedPath(path) {
  try { return await realpath(path); }
  catch {
    const parent = dirname(resolve(path));
    if (parent === resolve(path)) return parent;
    return resolve(await resolvedPath(parent), relative(parent, resolve(path)));
  }
}
const inside = (path, root) => { const r = relative(root, path); return r === '' || (r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r)); };
export async function protectOutputs({ privateOut, out, inputs }) {
  const paths = await Promise.all(inputs.filter(Boolean).map(p => resolvedPath(p)));
  const privatePath = privateOut && await resolvedPath(privateOut);
  if (privatePath && inside(privatePath, await realpath(repo))) fail('corpus-private-output-in-repo');
  const outputs = [out, ...(privateOut ? ['manifest.json', 'labels.json', 'digest.sha256'].map(p => resolve(privateOut, p)) : [])].filter(Boolean);
  const identities = await Promise.all(inputs.filter(Boolean).map(p => stat(p).catch(() => null)));
  for (const path of outputs) {
    const dest = await resolvedPath(path), identity = await stat(path).catch(() => null);
    if (paths.includes(dest) || (privatePath && paths.some(p => inside(p, privatePath))) ||
        identities.some(s => s && identity && s.dev === identity.dev && s.ino === identity.ino)) fail('corpus-output-alias');
    if (out && privatePath && dest === await resolvedPath(out) && inside(dest, privatePath)) fail('corpus-output-alias');
  }
}
export async function inputPaths(manifestPath, input, policyPath, trustPath) {
  let approval;
  try { const p = await readJson(policyPath); if (p?.lock?.approval) approval = resolve(dirname(policyPath), p.lock.approval); } catch { /* policy check reports cause */ }
  return [manifestPath, policyPath, trustPath, approval,
    ...(input?.manifest?.records ?? input?.content?.manifest?.records ?? input?.records ?? [])
      .filter(r => typeof r?.path === 'string').map(r => resolve(dirname(manifestPath), r.path))];
}

export function normalizeInput(input, baseDir) {
  // Plain protocol manifests remain useful drafts: do not fabricate label truth.
  if (input?.schema === 'wesep-continuous/manifest@1') input = {
    schema: 'wesep-continuous/corpus-input@1', manifest: input,
    labels: input.records.map(r => ({ recordId: r.id, language: 'unknown', reliable: false,
      provenance: 'protocol-metadata-only; no verified activity labels', uncertain: [], scenes: [] })),
    declaredSessionCount: new Set(input.records.flatMap(r => r.originalSessionIds)).size, oracleReferences: [],
  };
  keys(input, ['schema', 'manifest', 'labels', 'declaredSessionCount', 'oracleReferences'], 'corpus-input');
  if (input.schema !== 'wesep-continuous/corpus-input@1') fail('corpus-input');
  const result = structuredClone(input);
  if (!Array.isArray(result.manifest?.records)) fail('corpus-input');
  for (const row of result.manifest.records) {
    if (typeof row.path !== 'string') fail('corpus-input');
    row.path = resolve(baseDir, row.path);
  }
  delete result.schema;
  return result;
}
function checkLabels(content) {
  const { manifest, labels, oracleReferences, declaredSessionCount } = content;
  const sessions = new Set(manifest.records.flatMap(r => r.originalSessionIds));
  if (!Number.isSafeInteger(declaredSessionCount) || declaredSessionCount !== sessions.size) fail('corpus-session-count');
  const byId = new Map(manifest.records.map(r => [r.id, r]));
  // The protocol requires inclusion; corpus independence additionally requires exact
  // ancestry closure. A synthetic window cannot invent an extra original session.
  for (const row of manifest.records) if (row.role !== 'raw') {
    const pending = [...row.parents], visited = new Set();
    while (pending.length) {
      const parent = byId.get(pending.pop());
      if (visited.has(parent.id)) continue;
      visited.add(parent.id);
      if (row.scenario === 'natural' && parent.scenario === 'synthetic') fail('corpus-synthetic-lineage');
      pending.push(...parent.parents);
    }
    for (const field of ['originalSessionIds', 'ancestorRecordingIds']) {
      const inherited = [...new Set(row.parents.flatMap(id => byId.get(id)[field]))].sort();
      if (canonicalJson([...row[field]].sort()) !== canonicalJson(inherited)) fail('corpus-session-lineage');
    }
  }
  if (!Array.isArray(labels) || labels.length !== byId.size) fail('corpus-labels');
  const seen = new Set();
  for (const label of labels) {
    keys(label, ['recordId', 'language', 'reliable', 'provenance', 'uncertain', 'scenes'], 'corpus-labels');
    const row = byId.get(label.recordId);
    if (!row || seen.has(label.recordId) || typeof label.reliable !== 'boolean' ||
        !['zh', 'unknown'].includes(label.language) || typeof label.provenance !== 'string' || !label.provenance.trim()) fail('corpus-labels');
    seen.add(label.recordId);
    const duration = (row.range.end - row.range.start) / row.sampleRate;
    try {
      if (!Array.isArray(label.uncertain) || label.uncertain.some(r => !Array.isArray(r) || r.length !== 2) ||
          mergeIntervals(label.uncertain).some(([, end]) => end > duration)) fail('corpus-labels');
    } catch { fail('corpus-labels'); }
    if (!Array.isArray(label.scenes)) fail('corpus-labels');
    for (const scene of label.scenes) {
      keys(scene, ['kind', 'range'], 'corpus-labels');
      if (!SCENES.includes(scene.kind) || !Array.isArray(scene.range) || scene.range.length !== 2 ||
          !scene.range.every(Number.isFinite) || scene.range[0] < 0 || scene.range[0] >= scene.range[1] || scene.range[1] > duration) fail('corpus-labels');
    }
  }
  if (!Array.isArray(oracleReferences)) fail('corpus-oracle-reference');
  for (const oracle of oracleReferences) {
    keys(oracle, ['recordId', 'referenceId'], 'corpus-oracle-reference');
    const row = byId.get(oracle.recordId), reference = byId.get(oracle.referenceId);
    if (!row || !reference || row.id === reference.id || row.split === 'enrollment' ||
        reference.split !== row.split || row.targetId !== reference.targetId ||
        row.enrollmentSourceIds.includes(oracle.referenceId) || reference.role === 'processed') fail('corpus-oracle-reference');
  }
  return labels.every(l => l.reliable && l.language === 'zh' && l.uncertain.length === 0);
}
function clusterCount(rows) {
  // Co-occurring sessions in synthetic mixes form connected clusters, not independent trials.
  const groups = [];
  for (const row of rows) {
    const group = new Set([...row.originalSessionIds.map(s => 'session:' + s),
      ...row.ancestorRecordingIds.map(s => 'ancestor:' + s), 'sha:' + row.sha256]);
    for (let i = groups.length - 1; i >= 0; i--) if ([...groups[i]].some(s => group.has(s))) {
      for (const s of groups[i]) group.add(s); groups.splice(i, 1);
    }
    groups.push(group);
  }
  return groups.length;
}
function stratum(rows, labels, byId) {
  const reliable = r => { const l = labels.get(r.id); return l.reliable && l.language === 'zh' && !l.uncertain.length; };
  const eligible = rows.filter(reliable), originals = new Map(), seen = new Set();
  function collect(row) {
    if (seen.has(row.id)) return;
    seen.add(row.id);
    if (row.role === 'raw') { if (reliable(row)) originals.set(row.id, row); }
    else if (row.role === 'derived') for (const id of row.parents) collect(byId.get(id));
  }
  eligible.forEach(collect);
  // Support floors use the available verified ORIGINAL source windows, never
  // transformed playback duration. A gain/resample/repetition creates no evidence.
  // Exact transform-used subranges cannot be inferred from protocol@1; these are
  // source-pool support readings, not a claim of sample-accurate mix provenance.
  const windows = new Map(), sceneWindows = new Map();
  const matrix = Object.fromEntries(SCENES.map(s => [s, 0]));
  for (const row of originals.values()) {
    const start = row.range.start / row.sampleRate;
    const w = windows.get(row.sha256) ?? { listening: [], target: [], nonTarget: [] };
    w.listening.push([start, row.range.end / row.sampleRate]);
    for (const k of ['target', 'nonTarget']) w[k].push(...row.annotations[k].map(([a, b]) => [a + start, b + start]));
    windows.set(row.sha256, w);
  }
  // Scene labels describe the actual scenario family separately from its source
  // pool. They require owner verification and do not increase independent support.
  for (const row of eligible) {
    const start = row.range.start / row.sampleRate;
    const w = sceneWindows.get(row.sha256) ?? Object.fromEntries(SCENES.map(s => [s, []]));
    for (const s of labels.get(row.id).scenes) w[s.kind].push(s.range.map(t => t + start));
    sceneWindows.set(row.sha256, w);
  }
  let listeningSeconds = 0, targetSeconds = 0, nonTargetSeconds = 0, events = 0;
  for (const w of windows.values()) {
    listeningSeconds += seconds(w.listening); targetSeconds += seconds(w.target); nonTargetSeconds += seconds(w.nonTarget);
    events += mergeIntervals(w.target).length;
  }
  for (const w of sceneWindows.values()) for (const s of SCENES) matrix[s] += seconds(w[s]);
  // Mixtures connect their source sessions into one dependence component; counting
  // only raw rows would discard precisely those edges and inflate independence.
  const independent = clusterCount([...originals.values(), ...eligible]);
  return { records: rows.length, originalSessions: independent, clusters: independent,
    listeningSeconds, targetSeconds, nonTargetSeconds, events, scenes: matrix };
}
export async function evaluateContent(content, { baseDir, policyPath, trustPath }) {
  keys(content, ['manifest', 'labels', 'oracleReferences', 'declaredSessionCount', 'policySha256'], 'corpus-input');
  const metadata = await validateManifest(content.manifest, { baseDir });
  const reliable = checkLabels(content);
  const labels = new Map(content.labels.map(l => [l.recordId, l]));
  const support = { records: metadata.support.records, originalSessions: metadata.support.originalSessions,
    ancestorRecordings: metadata.support.ancestorRecordings, bySplit: {} };
  for (const split of ['enrollment', 'calibration', 'test']) {
    support.bySplit[split] = {};
    for (const family of ['natural', 'synthetic']) support.bySplit[split][family] = stratum(
      content.manifest.records.filter(r => r.split === split && r.scenario === family && r.role !== 'processed'), labels,
      new Map(content.manifest.records.map(r => [r.id, r])));
  }
  const policy = await readJson(policyPath, 'policy-unreadable');
  if (content.policySha256 !== policyDigest(policy.contract)) fail('corpus-policy-drift');
  let admitted = false, policyCause = null;
  try { await checkPolicyLock({ policyPath, trustPath }); admitted = true; }
  catch (e) { policyCause = e.causeCode ?? 'policy-unreadable'; }
  const gaps = [];
  if (!reliable) gaps.push('corpus-labels-unreliable');
  if (!admitted) gaps.push(policyCause);
  // Floors apply to each evaluation split and scenario family, never pooled with enrollment.
  for (const split of ['calibration', 'test']) {
    const strata = support.bySplit[split];
    for (const family of ['natural', 'synthetic']) {
      if (!strata[family].records) gaps.push('corpus-scenario-missing');
      if (SCENES.some(s => !(strata[family].scenes[s] > 0))) gaps.push('corpus-scene-missing');
    }
    if (admitted) for (const family of policy.contract.sufficiency.requiredScenarios) {
      const v = strata[family], p = policy.contract.sufficiency;
      if (v.originalSessions < p.minimumSessionCount || v.clusters < p.minimumClusters ||
          v.listeningSeconds / 3600 < p.minimumListeningHours || v.targetSeconds < p.minimumTargetSeconds ||
          v.nonTargetSeconds / 60 < p.minimumNonTargetMinutes || v.events < p.minimumEvents) gaps.push('corpus-support-insufficient');
    }
  }
  const unique = [...new Set(gaps)];
  return { schema: 'wesep-continuous/corpus-audit@1', status: unique.length ? (admitted ? 'insufficient_evidence' : 'draft') : 'frozen',
    metadataValid: true, labelsReliable: reliable, corpusSufficient: unique.length === 0, scoringStarted: false,
    testAudioRead: false, assetBytesHashed: true, policyStatus: admitted ? 'locked' : 'not_admitted',
    contentSha256: sha256(canonicalJson(content)), policySha256: content.policySha256, support, gaps: unique,
    cause: !reliable ? 'corpus-labels-unreliable' : policyCause ?? (unique.length ? 'corpus-insufficient-evidence' : null),
    exitCode: unique.length ? 1 : 0 };
}
const PUBLIC_CAUSES = ['corpus-synthetic-lineage', 'corpus-input', 'corpus-labels', 'corpus-labels-unreliable', 'corpus-session-count', 'corpus-session-lineage', 'corpus-oracle-reference',
  'corpus-content-drift', 'corpus-policy-drift', 'corpus-private-files', 'corpus-private-output-in-repo', 'corpus-output-alias',
  'corpus-output', 'corpus-private-output-exists', 'corpus-arguments', 'corpus-scene-missing', 'corpus-scenario-missing',
  'corpus-support-insufficient', 'corpus-insufficient-evidence', 'manifest-shape', 'manifest-range', 'manifest-role',
  'manifest-identity', 'manifest-ancestry', 'manifest-enrollment', 'manifest-independent-source', 'manifest-annotations',
  'manifest-split-leakage', 'manifest-asset-unreadable', 'manifest-sha-mismatch', 'manifest-unreadable',
  'policy-unreadable', 'policy-shape', 'policy-not-locked', 'policy-version-mismatch', 'policy-content-drift',
  'policy-budget-incomplete', 'policy-approval-invalid'];
export function failureAudit(cause) {
  return { schema: 'wesep-continuous/corpus-audit@1', status: 'insufficient_evidence', metadataValid: false,
    labelsReliable: false, corpusSufficient: false, scoringStarted: false, testAudioRead: false, assetBytesHashed: false,
    policyStatus: 'not_admitted', contentSha256: null, policySha256: null, support: null,
    gaps: [PUBLIC_CAUSES.includes(cause) ? cause : 'corpus-input'], cause: PUBLIC_CAUSES.includes(cause) ? cause : 'corpus-input', exitCode: 1 };
}
export function assertPublicCorpusAudit(value) {
  if (value?.schema === 'wesep-continuous/pilot-audit@1') return assertPublicPilotReport(value);
  const n = { type: 'number', minimum: 0 }, bool = { type: 'boolean' };
  const object = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
  const stratumSchema = object({ records: n, originalSessions: n, clusters: n, listeningSeconds: n,
    targetSeconds: n, nonTargetSeconds: n, events: n, scenes: object(Object.fromEntries(SCENES.map(s => [s, n]))) });
  const support = object({ records: n, originalSessions: n, ancestorRecordings: n,
    bySplit: object(Object.fromEntries(['enrollment', 'calibration', 'test'].map(s => [s, object({ natural: stratumSchema, synthetic: stratumSchema })]))) });
  const digest = { type: ['string', 'null'], pattern: '^[0-9a-f]{64}$' };
  validateShape(value, object({ schema: { const: 'wesep-continuous/corpus-audit@1' },
    status: { enum: ['draft', 'insufficient_evidence', 'frozen'] }, metadataValid: bool, labelsReliable: bool, corpusSufficient: bool,
    scoringStarted: { const: false }, testAudioRead: { const: false }, assetBytesHashed: bool,
    policyStatus: { enum: ['locked', 'not_admitted'] }, contentSha256: digest, policySha256: digest,
    support: { ...support, type: ['object', 'null'] }, gaps: { type: 'array', items: { enum: PUBLIC_CAUSES } },
    cause: { enum: [null, ...PUBLIC_CAUSES] }, exitCode: { enum: [0, 1] } }), 'corpus-public-private-payload');
}
export async function emitAudit(result, out) {
  assertPublicCorpusAudit(result);
  const text = JSON.stringify(result, null, 2) + '\n';
  if (out) await writeFile(resolve(out), text, { mode: 0o600 });
  if (result.cause) process.stderr.write(`CAUSE=${result.cause}\n`);
  process.stdout.write(text); return result.exitCode;
}
export async function auditCorpus({ manifestPath, policyPath, trustPath }) {
  const frozen = await readJson(manifestPath);
  keys(frozen, ['schema', 'content', 'contentSha256'], 'corpus-input');
  if (frozen.schema !== 'wesep-continuous/frozen-corpus@1' || frozen.contentSha256 !== sha256(canonicalJson(frozen.content))) fail('corpus-content-drift');
  // All three durable files must agree, not just a self-reported digest in JSON.
  const labels = await readJson(resolve(dirname(manifestPath), 'labels.json'), 'corpus-private-files');
  let digest;
  try { digest = await readFile(resolve(dirname(manifestPath), 'digest.sha256'), 'utf8'); } catch { fail('corpus-private-files'); }
  if (canonicalJson(labels) !== canonicalJson(frozen.content.labels) || digest !== frozen.contentSha256 + '\n') fail('corpus-private-files');
  return evaluateContent(frozen.content, { baseDir: dirname(manifestPath), policyPath, trustPath });
}
export async function checkRepositoryDelta(root, injected) {
  const run = args => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const branch = run(['branch', '--show-current']).trim();
  if (!injected && branch !== 'task/gap-continuous-target-frozen-corpus') {
    return { ok: true, evaluated: false, checkedFiles: 0, reason: 'not-owner-task-branch' };
  }
  const base = run(['merge-base', 'HEAD', 'develop']).trim();
  const paths = [...new Set((run(['diff', '--name-only', '-z', base]) + run(['ls-files', '--others', '--exclude-standard', '-z'])).split('\0').filter(Boolean))];
  const files = injected ?? await Promise.all(paths.map(async path => ({ path, bytes: await readFile(resolve(root, path), 'utf8').catch(() => '') })));
  let ok = true;
  for (const { path, bytes } of files) {
    if (path.startsWith('tasks/')) continue; // Provider-owned task body is not a public evidence artifact.
    if (!['tools/experiments/continuous/build-corpus.mjs', 'tools/experiments/continuous/audit-corpus.mjs',
      'tools/experiments/continuous/pilot-contract.mjs', 'tools/experiments/continuous/pilot-metrics.mjs',
      'tools/experiments/continuous/prepare-pilot.mjs', 'docs/experiments/continuous-pilot.md',
      'test/continuous-pilot.test.ts', 'test/continuous-corpus.test.ts', 'evidence/continuous/corpus-audit.json'].includes(path)) ok = false;
    if (/\.(?:wav|mp3|m4a|aac|opus|aiff|flac|ogg|webm|mp4|npy|npz|onnx|bin)$/i.test(path)) ok = false;
    if (path.startsWith('evidence/')) { try { assertPublicCorpusAudit(JSON.parse(bytes)); } catch { ok = false; } }
  }
  return { ok, evaluated: true, checkedFiles: files.length };
}
export async function main(args = process.argv.slice(2)) {
  if (args.includes('--profile') || args.some(a => a.startsWith('--profile='))) {
    const { pilotMain } = await import('./pilot-contract.mjs');
    return pilotMain('audit', args, assertPublicCorpusAudit);
  }
  let out, result;
  try {
    let v;
    try { v = parseArgs({ args, strict: true, options: { manifest: { type: 'string' }, policy: { type: 'string' }, trust: { type: 'string' }, out: { type: 'string' } } }).values; }
    catch { fail('corpus-arguments'); }
    if (!v.manifest || !v.policy) fail('corpus-arguments');
    const input = await readJson(v.manifest);
    await protectOutputs({ out: v.out, inputs: [...await inputPaths(v.manifest, input, v.policy, v.trust),
      resolve(dirname(v.manifest), 'labels.json'), resolve(dirname(v.manifest), 'digest.sha256')] });
    out = v.out;
    result = await auditCorpus({ manifestPath: resolve(v.manifest), policyPath: resolve(v.policy), trustPath: v.trust });
  } catch (e) { result = failureAudit(e.causeCode); }
  try { return await emitAudit(result, out); }
  catch { return emitAudit(failureAudit('corpus-output')); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
