#!/usr/bin/env node
// Read-only verification: never calls calibration/evaluation writers or model APIs.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { privateDirectory } from '../continuous/run-activity-gates.mjs';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { digest } from '../continuous/activity-policy.mjs';
import { scoreDataset, selectConfig, makeReport, assertPublicReport, same, fail, verifyPrivateSources } from './score-clusters.mjs';

export function verifyScored(data, config, recorded) {
  const actual = scoreDataset(data, config.policy, config.baselineThreshold);
  // All raw/normalized/margin points, assignments, states, routes and aggregates,
  // not merely a stored pass flag or three conveniently chosen examples.
  same(recorded, actual, 'private-score-recompute');
  return actual;
}
export async function checkDecisionScoring({ reportPath, privateOut }) {
  const dest = await privateDirectory(privateOut, false);
  const read = async name => JSON.parse(await readFile(resolve(dest, name), 'utf8'));
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  assertPublicReport(report);
  const configBytes = await readFile(resolve(dest, 'config.json')), config = JSON.parse(configBytes);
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
  same(report, expected, 'public-recompute');
  const points = actual.records.reduce((n, r) => n + r.clusters.length, 0);
  if (points < 3) fail('score-point-support');
  return { ok: true, recomputedPoints: points, recomputedSelections: actual.records.length, decision: report.decision };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values: v } = parseArgs({ options: { report: { type: 'string' }, private: { type: 'string' } } });
    if (!v.report || !v.private) fail('arguments');
    console.log(JSON.stringify(await checkDecisionScoring({ reportPath: v.report, privateOut: v.private })));
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
