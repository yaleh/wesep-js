#!/usr/bin/env node
// Read-only verification against both private kept/state timelines and frozen truth.
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { assertToleranceReport, computeTolerance, makeToleranceReport, loadInputs, same, fail } from './score-decision-tolerance.mjs';

export function verifyToleranceReport(report, scored, frozen, bindings) {
  assertToleranceReport(report);
  const actual = computeTolerance(scored, frozen);
  // Recompute every record's overall/P0 support, raw/tolerant recall, false
  // seconds/events, unknown and severe cases for BOTH methods, not stored scores.
  for (const points of Object.values(actual.points)) if (points.length < 3) fail('three-score-points-per-method-required');
  same(report, makeToleranceReport(scored, frozen, bindings), 'private-recompute');
  return { ok: true, decision: report.decision, recomputedRecordsPerMethod: Object.fromEntries(
    Object.entries(actual.points).map(([method, points]) => [method, points.length])), newInferenceCalls: 0 };
}
export async function checkTolerance({ reportPath, privateRoot, labelsPath }) {
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  assertToleranceReport(report);
  const source = JSON.parse(await readFile(resolve(privateRoot, 'source.json'), 'utf8'));
  if (!labelsPath) {
    const invocation = JSON.parse(await readFile(resolve(source.source, 'invocation.json'), 'utf8'));
    labelsPath = invocation.options?.manifestPath;
  }
  if (typeof labelsPath !== 'string' || !labelsPath) fail('frozen-labels-required');
  const data = await loadInputs(resolve(privateRoot, 'scored.json'), resolve(labelsPath));
  return verifyToleranceReport(report, data.scored, data.frozen, data.bindings);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values: v } = parseArgs({ options: { report: { type: 'string' }, private: { type: 'string' }, labels: { type: 'string' } } });
    if (!v.report) fail('arguments');
    console.log(JSON.stringify(await checkTolerance({ reportPath: resolve(v.report),
      privateRoot: resolve(v.private || process.env.WESEP_SCORING_PRIVATE || resolve(homedir(), '.local/share/wesep-cascade-private/decision-scoring-v1')),
      labelsPath: v.labels || process.env.WESEP_FROZEN_LABELS })));
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
