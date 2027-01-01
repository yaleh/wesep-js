#!/usr/bin/env node
// Read-only: replay recorded routes/PCM, never load a model or repair a result.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { checkReport } from './long-target-probe.mjs';
export { assertReport, checkReport } from './long-target-probe.mjs';
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { report: { type: 'string' }, 'private-out': { type: 'string' } } });
    if (!v.report) throw new Error('CAUSE=long-target-arguments');
    const result = await checkReport({ reportPath: resolve(v.report), privateOut: v['private-out'] || process.env.WESEP_LONG_TARGET_PRIVATE });
    process.stdout.write(JSON.stringify(result) + '\n'); return 0;
  } catch (e) {
    process.stderr.write((e.message?.startsWith('CAUSE=long-target-') ? e.message : 'CAUSE=long-target-input') + '\n'); return 1;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
