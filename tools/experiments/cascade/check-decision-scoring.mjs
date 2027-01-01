#!/usr/bin/env node
// Read-only by default; explicit --publish recovers aggregates atomically from
// verified sealed private artifacts, never calibration/evaluation or model APIs.
import { readFile, lstat, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { privateDirectory } from '../continuous/run-activity-gates.mjs';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { digest } from '../continuous/activity-policy.mjs';
import { ROOT, PUBLIC, scoreDataset, selectConfig, makeReport, assertPublicReport, same, fail, verifyPrivateSources, publishScoringReport } from './score-clusters.mjs';

export function verifyScored(data, config, recorded) {
  const actual = scoreDataset(data, config.policy, config.baselineThreshold);
  // All raw/normalized/margin points, assignments, states, routes and aggregates,
  // not merely a stored pass flag or three conveniently chosen examples.
  // The first sealed run summed hop seconds in floating point. Accept only that
  // exactly rederived legacy representation (or the sample-exact value), never
  // arbitrary rounding of scores/margins/states. A boundary decision change still
  // fails the full structural comparison below; this does not replay evaluation.
  const comparable = structuredClone(recorded);
  for (const [i, row] of actual.records.entries()) for (const [j, cluster] of row.clusters.entries()) {
    const legacy = data.records[i].windows.reduce((s, w, k) => s + (row.assignments[k] === j ? w.end - w.start : 0), 0);
    const stored = comparable.records?.[i]?.clusters?.[j];
    if (!stored || (stored.seconds !== cluster.seconds && stored.seconds !== legacy)) fail('private-score-recompute');
    stored.seconds = cluster.seconds;
  }
  same(comparable, actual, 'private-score-recompute');
  return actual;
}
export const defaultScoringPrivate = () => process.env.WESEP_SCORING_PRIVATE || resolve(homedir(), '.local/share/wesep-cascade-private/decision-scoring-v1');
export async function checkDecisionScoring({ reportPath, privateOut = defaultScoringPrivate(), publish = false }) {
  const dest = await privateDirectory(privateOut, false);
  const bytes = async name => {
    const path = resolve(dest, name), st = await lstat(path);
    if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || st.mode & 0o077) fail('private-permissions');
    return readFile(path);
  };
  const read = async name => JSON.parse(await bytes(name));
  let report;
  if (publish) {
    if (resolve(reportPath) !== resolve(ROOT, PUBLIC) || await realpath(dirname(resolve(reportPath))) !== dirname(resolve(reportPath))) fail('public-location');
    const st = await lstat(reportPath).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
    if (st && (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1)) fail('public-location');
  } else { report = JSON.parse(await readFile(reportPath, 'utf8')); assertPublicReport(report); }
  const configBytes = await bytes('config.json'), config = JSON.parse(configBytes);
  const calibration = await read('calibration.json'), data = await read('evaluation.json');
  const { source, ...selection } = config;
  same(selection, selectConfig(calibration), 'calibration-recompute');
  await verifyPrivateSources(dest, config, calibration, data);
  const actual = verifyScored(data, config, await read('scored.json'));
  const reservation = await read('evaluation-reservation.json'), receipt = await read('receipt.json');
  same(reservation, { configSha256: sha256(configBytes), evaluations: 1 }, 'reservation');
  same(receipt.events, ['calibration-only-selected', 'config-frozen', 'evaluation-reserved', 'heldout-scored-once'], 'order');
  if (receipt.configSha256 !== sha256(configBytes) || receipt.tunedOn !== 'calibration' || receipt.scoringEvaluations !== 1) fail('order');
  same(receipt.source, source, 'source-binding');
  const expected = makeReport(actual, { configSha256: sha256(configBytes), calibrationSha256: digest(calibration), evaluationSha256: digest(data) });
  const points = actual.records.reduce((n, r) => n + r.clusters.length, 0);
  if (points < 3) fail('score-point-support');
  if (publish) { await publishScoringReport(resolve(reportPath), expected); report = expected; }
  else same(report, expected, 'public-recompute');
  return { ok: true, recomputedPoints: points, recomputedSelections: actual.records.length, decision: report.decision };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values: v } = parseArgs({ options: { report: { type: 'string' }, private: { type: 'string' }, publish: { type: 'boolean' } } });
    if (!v.report) fail('arguments');
    console.log(JSON.stringify(await checkDecisionScoring({ reportPath: v.report, privateOut: v.private, publish: v.publish })));
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
