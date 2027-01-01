#!/usr/bin/env node
// Separate verifier entrypoint: the approved real-cascade checker is unchanged.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { checkMetricCorrections } from './metric-corrections.mjs';
import { defaultPrivateOut } from './run-real-cascade.mjs';

export { checkMetricCorrections };
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: {
      report: { type: 'string' }, 'private-out': { type: 'string' },
    } });
    if (!v.report) throw new TypeError('report required');
    const result = await checkMetricCorrections({ reportPath: resolve(v.report), privateOut: v['private-out'] || defaultPrivateOut() });
    process.stdout.write(JSON.stringify(result) + '\n'); return 0;
  } catch (e) { process.stderr.write(`CAUSE=${e.causeCode || 'cascade-metric-check-input'}\n`); return 1; }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().then(code => { process.exitCode = code; });
