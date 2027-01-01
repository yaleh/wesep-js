#!/usr/bin/env node
// Read-only verifier: derive from authorized canonical PCM, not report arithmetic.
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkReport } from './recall-physical.mjs';
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { report: { type: 'string' }, 'private-out': { type: 'string' } } });
    if (!v.report || (Object.hasOwn(v, 'private-out') && !v['private-out'])) throw new Error('CAUSE=recall-physical-arguments');
    const result = await checkReport({ reportPath: resolve(v.report), ...(v['private-out'] ? { privateOut: v['private-out'] } : {}) });
    process.stdout.write(JSON.stringify(result) + '\n'); return 0;
  } catch (e) { process.stderr.write(`${e.message?.startsWith('CAUSE=') ? e.message : 'CAUSE=recall-physical-check-input'}\n`); return 1; }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
