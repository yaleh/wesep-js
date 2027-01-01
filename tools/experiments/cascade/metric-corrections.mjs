// Offline derivation only: reads frozen canonical outputs, never loads a model session.
import { readFile, writeFile, mkdir, lstat, realpath, rename, unlink } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { windowedSourceMetrics } from '../continuous/windowed-source-metrics.mjs';
import { readWav, fail, digest } from './real-detectors.mjs';
import { ROOT, PUBLIC, ARMS, defaultPrivateOut, json, admit, inputRecord } from './run-real-cascade.mjs';
import { checkRealCascade } from './check-real-cascade.mjs';

export const CORRECTIONS = 'evidence/cascade/metric-corrections.json';
export const METRIC_CONVENTIONS = Object.freeze({
  sampleRate: 16000, intervals: 'half-open; round to integer samples; merge union before counting',
  siSdri: 'concatenate only GT target AND nonTarget samples; uncentered least-squares SI-SDR difference; no mean over records',
  retention: 'squared cosine(output,target) on GT target support; global gain/polarity invariant; zero output=0; no clean target=null',
  mute: 'exact-zero canonical output samples inside GT target support; nonzero is kept, not proof of audibility or correct speaker',
  unavailable: 'no interferer / no GT overlap / absent target / missing clean stems / degenerate projection => SI-SDRi=null with reason',
  truth: 'frozen 20ms energy-ownership proxy labels; not human frame truth; exposed pilot, not generalization evidence',
});
const SOURCES = ['tools/experiments/cascade/metric-corrections.mjs', 'tools/experiments/cascade/check-metric-corrections.mjs',
  'tools/experiments/continuous/windowed-source-metrics.mjs',
  'tools/experiments/continuous/metrics.mjs', 'tools/experiments/cascade/run-real-cascade.mjs',
  'tools/experiments/cascade/check-real-cascade.mjs', 'evidence/cascade/activity-root-reader-derivation.json'];
async function implementation() {
  return Object.fromEntries(await Promise.all(SOURCES.map(async p => [p, sha256(await readFile(resolve(ROOT, p)))])));
}
function cleanTarget(recipe, source, headroom) {
  if (recipe.family !== 'synthetic' || recipe.cleanStemAvailable === false) return null;
  const out = new Float32Array(recipe.durationSamples);
  for (const part of recipe.parts) {
    const selected = source.frozen.content.selection.find(s => s.id === part.sourceId);
    if (selected.identity !== 'A') continue;
    const x = source.sources.get(selected.id);
    for (let i = part.range[0]; i < part.range[1]; i++) out[part.offsetSamples + i - part.range[0]] += x[i] * part.gain * headroom;
  }
  return out;
}
export async function deriveMetricCorrections({ privateOut = defaultPrivateOut() } = {}) {
  const baselinePath = resolve(ROOT, PUBLIC), before = sha256(await readFile(baselinePath));
  const baseline = await json(baselinePath);
  if (baseline?.schema !== 'real-cascade-evaluation@1') fail('metric-approved-schema');
  // Verifies cache SHAs, input admission, route reconstruction, old scores and
  // immutable producer/lock bindings. A cache failure never falls back to inference.
  await checkRealCascade({ reportPath: baselinePath, privateOut });
  const invocation = await json(resolve(privateOut, 'invocation.json'));
  const ctx = await admit({ ...invocation.options, activityReport: resolve(ROOT, invocation.options.activityReport) });
  const records = [];
  for (const split of ['calibration', 'heldout']) {
    const cached = await json(resolve(privateOut, `${split}-outputs.json`));
    const manifest = ctx.source.frozen.content.manifest.filter(r => r.split === split);
    for (const [ordinal, record] of manifest.entries()) {
      const mixture = await inputRecord(ctx.source, record), content = ctx.source.frozen.content;
      const label = content.labels.find(l => l.recordId === record.id), recipe = content.recipes.find(r => r.id === record.id);
      const target = cleanTarget(recipe, ctx.source, record.headroom);
      for (const referenceRole of ['primary', 'sensitivity']) for (const arm of ARMS) {
        const receipt = cached.receipts.find(r => r.recordOrdinal === ordinal && r.referenceRole === referenceRole && r.arm === arm);
        const canonical = await readFile(resolve(privateOut, receipt.file));
        if (sha256(canonical) !== receipt.canonicalWavSha256) fail('metric-canonical-hash');
        const corrected = windowedSourceMetrics({ output: readWav(canonical), mixture, target,
          targetIntervals: label.target, nonTargetIntervals: label.nonTarget });
        records.push({ recordId: record.id, split, arm, referenceRole, canonicalWavSha256: receipt.canonicalWavSha256,
          legacy: { siSdriDb: receipt.source.siSdriDb, retention: receipt.source.retention,
            siSdriInterpretation: corrected.exclusionReason === 'no-interferer' ? 'artifact-no-interferer-not-quality-loss' : 'historical-whole-record' },
          corrected });
      }
    }
  }
  const after = sha256(await readFile(baselinePath));
  if (before !== after) fail('metric-approved-report-mutated');
  const report = { schema: 'cascade-metric-corrections@1', execution: { mode: 'offline-canonical-recompute', newInferenceCalls: 0 },
    conventions: METRIC_CONVENTIONS, bindings: { approvedReportSha256Before: before, approvedReportSha256After: after,
      cacheSha256: digest(baseline.cacheHashes), corpusSha256: digest(ctx.source.frozen.content), implementation: await implementation() }, records };
  assertMetricCorrections(report); return report;
}
const exact = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) &&
  isDeepStrictEqual(Object.keys(v).sort(), [...keys].sort());
const finite = v => typeof v === 'number' && Number.isFinite(v);
const nullable = v => v === null || finite(v);
const hash = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const COUNTS = 'overlapSamples targetSamples keptTargetSamples mutedWithinTargetSamples'.split(' ');
const SECONDS = 'overlapSeconds targetSeconds keptTargetSeconds mutedWithinTargetSeconds'.split(' ');
const NULLABLE = 'siSdriDb overlapInputSiSdrDb overlapOutputSiSdrDb retentionScaleInvariant outputInputRmsRatio outputMixtureSiSdrDb'.split(' ');
export function assertMetricCorrections(r) {
  const bad = () => fail('metric-public-schema');
  if (!exact(r, ['schema', 'execution', 'conventions', 'bindings', 'records']) || r.schema !== 'cascade-metric-corrections@1' ||
      !isDeepStrictEqual(r.execution, { mode: 'offline-canonical-recompute', newInferenceCalls: 0 }) ||
      !isDeepStrictEqual(r.conventions, METRIC_CONVENTIONS)) bad();
  const b = r.bindings;
  if (!exact(b, ['approvedReportSha256Before', 'approvedReportSha256After', 'cacheSha256', 'corpusSha256', 'implementation']) ||
      !['approvedReportSha256Before', 'approvedReportSha256After', 'cacheSha256', 'corpusSha256'].every(k => hash(b[k])) ||
      b.approvedReportSha256Before !== b.approvedReportSha256After || !exact(b.implementation, SOURCES) ||
      !Object.values(b.implementation).every(hash) || !Array.isArray(r.records) || !r.records.length || r.records.length > 1000) bad();
  const seen = new Set();
  for (const row of r.records) {
    if (!exact(row, ['recordId', 'split', 'arm', 'referenceRole', 'canonicalWavSha256', 'legacy', 'corrected']) ||
        typeof row.recordId !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(row.recordId) || !['calibration', 'heldout'].includes(row.split) ||
        !ARMS.includes(row.arm) || !['primary', 'sensitivity'].includes(row.referenceRole) || !hash(row.canonicalWavSha256)) bad();
    const key = [row.recordId, row.arm, row.referenceRole].join(':'); if (seen.has(key)) bad(); seen.add(key);
    if (!exact(row.legacy, ['siSdriDb', 'retention', 'siSdriInterpretation']) || !nullable(row.legacy.siSdriDb) || !nullable(row.legacy.retention) ||
        !['artifact-no-interferer-not-quality-loss', 'historical-whole-record'].includes(row.legacy.siSdriInterpretation)) bad();
    const c = row.corrected;
    if (!exact(c, [...COUNTS, ...SECONDS, ...NULLABLE, 'exclusionReason']) ||
        !COUNTS.every(k => Number.isSafeInteger(c[k]) && c[k] >= 0) || !SECONDS.every(k => finite(c[k]) && c[k] >= 0) ||
        !NULLABLE.every(k => nullable(c[k])) || ![null, 'target-absent', 'no-interferer', 'no-GT-overlap', 'no-independent-clean-stems', 'degenerate-overlap-projection'].includes(c.exclusionReason) ||
        (c.exclusionReason === null ? c.siSdriDb === null : c.siSdriDb !== null) ||
        c.keptTargetSamples + c.mutedWithinTargetSamples !== c.targetSamples || c.overlapSamples > c.targetSamples) bad();
    for (let i = 0; i < COUNTS.length; i++) if (c[COUNTS[i]] / 16000 !== c[SECONDS[i]]) bad();
    if (row.recordId.startsWith('return-source-') && (c.siSdriDb !== null || c.exclusionReason !== 'no-interferer' ||
        row.legacy.siSdriInterpretation !== 'artifact-no-interferer-not-quality-loss')) bad();
    if (row.recordId.startsWith('overlap-snr-') && (c.overlapSamples !== 15680 || c.siSdriDb === null || c.exclusionReason !== null)) bad();
  }
  for (const id of ['return-source-1', 'return-source-2', 'overlap-snr--5', 'overlap-snr-0', 'overlap-snr-5', 'overlap-snr-10']) {
    for (const role of ['primary', 'sensitivity']) for (const arm of ARMS) if (!seen.has(`${id}:${arm}:${role}`)) bad();
  }
}
export async function checkMetricCorrections({ reportPath, privateOut = defaultPrivateOut() }) {
  const report = await json(reportPath); assertMetricCorrections(report);
  const actual = await deriveMetricCorrections({ privateOut });
  if (!isDeepStrictEqual(report, actual)) fail('metric-rederivation-drift');
  return { ok: true, schema: report.schema, records: report.records.length, newInferenceCalls: 0,
    approvedReportSha256: report.bindings.approvedReportSha256After };
}
export async function writeMetricCorrections({ privateOut = defaultPrivateOut(), out = resolve(ROOT, CORRECTIONS) } = {}) {
  const path = resolve(out);
  if (path !== resolve(ROOT, CORRECTIONS)) fail('metric-destination');
  await mkdir(dirname(path), { recursive: true });
  if (await realpath(dirname(path)) !== dirname(path)) fail('metric-destination');
  const st = await lstat(path).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
  if (st && (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1)) fail('metric-alias');
  const report = await deriveMetricCorrections({ privateOut });
  const tmp = `${path}.${randomUUID()}.tmp`;
  try { await writeFile(tmp, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 }); await rename(tmp, path); }
  finally { await unlink(tmp).catch(() => {}); }
  return report;
}

export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: {
      all: { type: 'boolean' }, 'private-out': { type: 'string' }, out: { type: 'string' },
    } });
    if (!v.all) fail('metric-arguments');
    const report = await writeMetricCorrections({ privateOut: v['private-out'] || defaultPrivateOut(), ...(v.out ? { out: v.out } : {}) });
    process.stdout.write(JSON.stringify({ schema: report.schema, records: report.records.length, ...report.execution,
      approvedReportUnchanged: report.bindings.approvedReportSha256Before === report.bindings.approvedReportSha256After }) + '\n');
    return 0;
  } catch (e) { process.stderr.write(`CAUSE=${e.causeCode || 'cascade-metric-input'}\n`); return 1; }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().then(code => { process.exitCode = code; });
