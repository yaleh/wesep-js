#!/usr/bin/env node
// Re-derive every public reading from the read-only caches; a self-hash is not evidence.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { assertReport, fail } from './target-decision-offline.mjs';
import { deriveReport, ROOT, PUBLIC } from './run-target-decision-offline.mjs';
export async function checkReport({ reportPath = resolve(ROOT, PUBLIC), cacheRoot } = {}) {
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  assertReport(report);
  const expected = await deriveReport({ cacheRoot });
  if (!isDeepStrictEqual(report, expected)) fail('report-rederivation');
  return { ok: true, newInferenceCalls: 0, records: report.records.length,
    baselineHistoricalComplete: report.baselineParity.complete, decision: report.decision.status };
}
export async function main(args = process.argv.slice(2)) {
  try {
    const { values } = parseArgs({ args, strict: true, options: { report: { type: 'string' }, 'cache-root': { type: 'string' } } });
    process.stdout.write(JSON.stringify(await checkReport({ reportPath: values.report, cacheRoot: values['cache-root'] })) + '\n'); return 0;
  } catch (e) {
    process.stderr.write((e.message?.startsWith('CAUSE=target-decision-offline-') ? e.message : 'CAUSE=target-decision-offline-check-input-or-runtime') + '\n'); return 1;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
