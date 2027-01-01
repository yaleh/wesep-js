// Four-state routing contract, not a quality model. All coordinates are half-open 16kHz samples.
import { readFile, writeFile, readdir, lstat, realpath, mkdir, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import { digest, decodeOverlap, activityGates, CONVENTIONS } from './real-detectors.mjs';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { privateDirectory } from '../continuous/run-activity-gates.mjs';
export { digest };
export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/decision-contract.json';
export const STATES = Object.freeze(['target', 'other', 'overlap', 'unknown']);
export const BUFFER_SAMPLES = 24000;
export const defaultPrivateOut = () => process.env.WESEP_DECISION_PRIVATE || resolve(homedir(), '.local/share/wesep-cascade-private/decision-contract-v3');
export const fail = cause => { const e = new Error(`CAUSE=decision-${cause}`); e.causeCode = `decision-${cause}`; throw e; };
export const same = (a, b, cause) => { if (!isDeepStrictEqual(a, b)) fail(cause); };
export const json = async path => JSON.parse(await readFile(path, 'utf8'));
const exact = (v, keys, cause) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(cause);
  same(Object.keys(v).sort(), [...keys].sort(), cause);
};
const integer = v => Number.isSafeInteger(v) && v >= 0;
function intervals(ranges, frames) {
  if (!integer(frames) || frames < 1 || !Array.isArray(ranges)) fail('timeline');
  let previous = 0;
  for (const r of ranges) {
    if (!Array.isArray(r) || r.length !== 2 || !r.every(integer) || r[0] < previous || r[0] >= r[1] || r[1] > frames) fail('timeline');
    previous = r[1];
  }
}
function support(segments) {
  const result = [];
  for (const { start, end } of segments) {
    if (result.length && result.at(-1)[1] === start) result.at(-1)[1] = end;
    else result.push([start, end]);
  }
  return result;
}
export function decideSegments({ frames, activity, judgments }) {
  intervals(activity, frames);
  if (!Array.isArray(judgments)) fail('state');
  for (const j of judgments) { exact(j, ['start', 'end', 'state'], 'state'); if (!STATES.includes(j.state)) fail('state'); }
  intervals(judgments.map(j => [j.start, j.end]), frames);
  const result = []; let cursor = 0;
  for (const [a, b] of activity) {
    let start = a;
    while (start < b) {
      while (cursor < judgments.length && judgments[cursor].end <= start) cursor++;
      const j = judgments[cursor], covers = j && j.start <= start;
      const end = Math.min(b, covers ? j.end : j ? j.start : b);
      const state = covers ? j.state : 'unknown';
      const last = result.at(-1);
      if (last && last.end === start && last.state === state) last.end = end;
      else result.push({ start, end, state });
      start = end;
    }
  }
  return result;
}
export function routesFor(segments) {
  // An explicit bounded-buffer instruction is consumed per unknown run. Overflow is
  // discarded; end/boundary flush is discard-only. No audio or replay action exists here.
  return segments.map(({ start, end, state }) => ({ start, end,
    code: STATES.indexOf(state) + 1, output: state === 'target' ? 'input' : state === 'overlap' ? 'separated' : 'zero',
    separation: state === 'overlap', replay: false,
    bufferedSamples: state === 'unknown' ? Math.min(end - start, BUFFER_SAMPLES) : 0,
    discardedSamples: state === 'unknown' ? end - start : 0 }));
}
export function contractRecord({ frames, activity, segments }) {
  const value = { frames, sampleRate: 16000, unknownBufferSamples: BUFFER_SAMPLES, activity, segments, routes: routesFor(segments) };
  verifyRecord(value); return value;
}
export function verifyRecord(row) {
  exact(row, ['frames', 'sampleRate', 'unknownBufferSamples', 'activity', 'segments', 'routes'], 'record');
  if (row.sampleRate !== 16000 || row.unknownBufferSamples !== BUFFER_SAMPLES || !Array.isArray(row.segments) || !Array.isArray(row.routes)) fail('record');
  intervals(row.activity, row.frames);
  for (const s of row.segments) { exact(s, ['start', 'end', 'state'], 'state'); if (!STATES.includes(s.state)) fail('state'); }
  intervals(row.segments.map(s => [s.start, s.end]), row.frames);
  same(support(row.segments), support(row.activity.map(([start, end]) => ({ start, end }))), 'coverage');
  same(row.routes, routesFor(row.segments), 'route');
  // Adjacent unknown segments share one run, not one capacity each.
  let run = 0, previous = -1, maxBufferedSamples = 0;
  const samples = Object.fromEntries(STATES.map(s => [s, 0]));
  for (const s of row.segments) {
    samples[s.state] += s.end - s.start;
    run = s.state === 'unknown' ? (s.start === previous ? run : 0) + s.end - s.start : 0;
    maxBufferedSamples = Math.max(maxBufferedSamples, Math.min(run, BUFFER_SAMPLES)); previous = s.end;
  }
  return { activeSamples: Object.values(samples).reduce((a, b) => a + b, 0), samples, maxBufferedSamples };
}
export function publicReport(records, bindings) {
  const samples = Object.fromEntries(STATES.map(s => [s, 0])); let activeSamples = 0, segments = 0, maxBufferedSamples = 0;
  for (const r of records) {
    const reading = verifyRecord(r); activeSamples += reading.activeSamples; segments += r.segments.length;
    maxBufferedSamples = Math.max(maxBufferedSamples, reading.maxBufferedSamples);
    for (const s of STATES) samples[s] += reading.samples[s];
  }
  const report = { schema: 'decision-contract@1', mode: 'contract', scope: 'interface-and-routing-only-not-quality',
    sampleRate: 16000, unknownBufferSamples: BUFFER_SAMPLES, states: STATES,
    records: records.length, segments, activeSamples, samples, maxBufferedSamples,
    invariantViolations: { coverage: 0, exclusivity: 0, monotonicity: 0, targetToSeparation: 0, otherOutput: 0, unknownReplay: 0, unknownUnbounded: 0, overlapBypass: 0 },
    modelInvocations: 0, ...bindings };
  report.reportSha256 = digest(report); assertPublicReport(report); return report;
}
export function assertPublicReport(r) {
  exact(r, ['schema', 'mode', 'scope', 'sampleRate', 'unknownBufferSamples', 'states', 'records', 'segments', 'activeSamples', 'samples', 'maxBufferedSamples', 'invariantViolations', 'modelInvocations', 'inputsSha256', 'segmentsSha256', 'reportSha256'], 'public-payload');
  if (r.schema !== 'decision-contract@1' || r.mode !== 'contract' || r.scope !== 'interface-and-routing-only-not-quality' || r.sampleRate !== 16000 || r.unknownBufferSamples !== BUFFER_SAMPLES || r.modelInvocations !== 0) fail('public-payload');
  same(r.states, STATES, 'public-payload'); exact(r.samples, STATES, 'public-payload');
  exact(r.invariantViolations, ['coverage', 'exclusivity', 'monotonicity', 'targetToSeparation', 'otherOutput', 'unknownReplay', 'unknownUnbounded', 'overlapBypass'], 'public-payload');
  for (const n of [r.records, r.segments, r.activeSamples, r.maxBufferedSamples, ...Object.values(r.samples)]) if (!integer(n)) fail('public-payload');
  if (Object.values(r.samples).reduce((a, b) => a + b, 0) !== r.activeSamples || r.maxBufferedSamples > BUFFER_SAMPLES || Object.values(r.invariantViolations).some(v => v !== 0)) fail('public-payload');
  for (const h of [r.inputsSha256, r.segmentsSha256, r.reportSha256]) if (typeof h !== 'string' || !/^[a-f0-9]{64}$/.test(h)) fail('public-payload');
  const { reportSha256, ...body } = r; if (digest(body) !== reportSha256) fail('public-digest');
}
export const privateDestination = (path, create = false) => privateDirectory(path, create);
function sampleRanges(ranges, frames) {
  return ranges.map(([a, b]) => [Math.round(a * 16000), Math.min(frames, Math.round(b * 16000))]).filter(([a, b]) => a < b);
}
function fromGates(frames, gates, decoded) {
  const activity = sampleRanges(gates.vad.kept, frames), keep = new Uint8Array(frames), unknown = new Uint8Array(frames);
  for (const [a, b] of sampleRanges(gates.diarization.kept, frames)) keep.fill(1, a, b);
  for (const [a, b] of sampleRanges(gates.diarization.unknown, frames)) unknown.fill(1, a, b);
  const judgments = [];
  for (const [a, b] of activity) for (let i = a; i < b; i++) {
    const state = unknown[i] ? 'unknown' : !keep[i] ? 'other' : decoded.states[i] === 1 ? 'target' : decoded.states[i] === 2 ? 'overlap' : 'unknown';
    const last = judgments.at(-1);
    if (last && last.end === i && last.state === state) last.end++;
    else judgments.push({ start: i, end: i + 1, state });
  }
  return contractRecord({ frames, activity, segments: decideSegments({ frames, activity, judgments }) });
}
export async function effectiveOptions(options) {
  const { defaults, defaultPrivateOut: baselineDefault } = await import('./run-real-cascade.mjs');
  const result = defaults(options);
  result.baselinePrivate = options.baselinePrivate || baselineDefault();
  for (const key of ['manifestPath', 'specPath', 'activityReport', 'activityPrivate', 'modelDir', 'segmentationDir', 'baselinePrivate', 'privateOut', 'out']) {
    if (typeof result[key] !== 'string' || !result[key]) fail('arguments');
    result[key] = resolve(result[key]);
  }
  return result;
}
export function verifySourceLock({ invocation, lock, baselineReport, ctx, calibrationHash }) {
  same(lock.implementation, invocation.implementation, 'source-lock');
  same(lock.conventions, CONVENTIONS, 'source-lock');
  same(digest(lock), baselineReport.stable.routeLockSha256, 'source-lock');
  same(lock.corpusBindings, ctx.source.audit.bindings, 'source-corpus');
  same(lock.activityLockSha256, digest(ctx.activityLock), 'source-activity');
  same(lock.activityReportSha256, ctx.activityReportSha256, 'source-activity');
  same(invocation.activityReportSha256, ctx.activityReportSha256, 'source-activity');
  same(lock.model, ctx.source.model, 'source-model');
  same(lock.referencePolicy, CONVENTIONS.references, 'source-reference');
  same(lock.selection, CONVENTIONS.selection, 'source-selection');
  same(lock.calibrationPredictionSha256, calibrationHash, 'source-calibration-lock');
  if (invocation.candidatePhase2 !== 'not_run') fail('source-selection');
}
export async function deriveSource(options) {
  // Validate the immutable cache/reader receipt and lock before consuming any
  // prediction. No inference, route execution or rescoring is performed here.
  const { admit, inferenceInputs, validateCache, assertPublicReport } = await import('./run-real-cascade.mjs');
  const { validatePrediction } = await import('./check-real-cascade.mjs');
  const effective = await effectiveOptions(options);
  const baseline = await privateDestination(effective.baselinePrivate);
  const baselineReportPath = resolve(ROOT, 'evidence/cascade/real-cascade-evaluation.json');
  const baselineBytes = await readFile(baselineReportPath), baselineReport = JSON.parse(baselineBytes);
  assertPublicReport(baselineReport);
  const { invocation, lock } = await validateCache(baseline, baselineReport);
  const ctx = await admit({ ...effective, phase: 'wesep-baseline' });
  verifySourceLock({ invocation, lock, baselineReport, ctx, calibrationHash: sha256(await readFile(resolve(baseline, 'calibration-overlap.json'))) });
  const bindings = { baselineReportSha256: sha256(baselineBytes), activityReportSha256: ctx.activityReportSha256,
    corpusSha256: digest(ctx.source.frozen.content), activityLockSha256: digest(ctx.activityLock), predictions: {} };
  const records = [];
  for (const split of ['calibration', 'heldout']) {
    const name = `${split}-overlap.json`, raw = await readFile(resolve(baseline, name));
    if (sha256(raw) !== baselineReport.cacheHashes[name]) fail('source-hash');
    bindings.predictions[name] = sha256(raw);
    const prediction = JSON.parse(raw); validatePrediction(prediction, inferenceInputs(ctx.source, split), split);
    const inference = ctx.inferences[split];
    for (const record of ctx.source.frozen.content.manifest.filter(r => r.split === split)) {
      const decoded = decodeOverlap(prediction.records.find(p => p.id === record.id));
      for (const role of ['primary', 'sensitivity']) {
        const gates = activityGates(inference.records.find(p => p.id === record.id), inference.references, ctx.activityLock.payload.policy, record.durationSamples / 16000, role);
        records.push(fromGates(record.durationSamples, gates, decoded));
      }
    }
  }
  if (!records.length) fail('source-empty');
  return { records, bindings, options: effective };
}
export async function privateJson(path) {
  const st = await lstat(path);
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || (st.mode & 0o077)) fail('private-permissions');
  return readFile(path);
}
export async function publishReport(out, report, publish = rename) {
  assertPublicReport(report);
  const temp = `${out}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await publish(temp, out);
  } finally { await unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
}
export async function runContract(options) {
  const out = resolve(options.out);
  if (out !== resolve(ROOT, PUBLIC)) fail('public-location');
  await mkdir(dirname(out), { recursive: true });
  if (await realpath(dirname(out)) !== dirname(out)) fail('public-location');
  const old = await lstat(out).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
  if (old) { if (!old.isFile() || old.isSymbolicLink() || old.nlink !== 1) fail('public-location'); assertPublicReport(await json(out)); }
  const dest = await privateDestination(options.privateOut, true);
  if ((await readdir(dest)).length) fail('output-exists');
  // Keep the admitted public activity bytes beside the private run, not at a
  // disposable worker-checkout path. Its exact hash is revalidated by admission.
  const activityReport = resolve(dest, 'activity-report.json');
  await writeFile(activityReport, await readFile(resolve(options.activityReport)), { flag: 'wx', mode: 0o600 });
  const { records, bindings, options: effective } = await deriveSource({ ...options, activityReport });
  const inputs = JSON.stringify({ schema: 'decision-inputs@1', options: effective, bindings }) + '\n';
  const segments = JSON.stringify({ schema: 'decision-segments@1', records }) + '\n';
  const report = publicReport(records, { inputsSha256: sha256(inputs), segmentsSha256: sha256(segments) });
  await writeFile(resolve(dest, 'inputs.json'), inputs, { flag: 'wx', mode: 0o600 });
  await writeFile(resolve(dest, 'segments.json'), segments, { flag: 'wx', mode: 0o600 });
  // No canonical cascade writer is reachable in contract mode.
  await publishReport(out, report);
  return report;
}
