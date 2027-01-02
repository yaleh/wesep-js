#!/usr/bin/env node
// A successful default audit is not acceptance of the unimplemented scan.
import { resolve } from 'node:path';
import { realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { check, mutations, safeError } from './miss-first-operating-point.mjs';
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { report: { type: 'string' }, 'long-private': { type: 'string' }, mutate: { type: 'boolean' } } });
    if (v.mutate && (v.report || v['long-private'])) throw new Error('CAUSE=miss-first-incompatible-options');
    const result = v.mutate ? await mutations() : await check({ reportPath: v.report ? resolve(v.report) : undefined,
      longPrivate: v['long-private'] ? resolve(v['long-private']) : undefined });
    console.log(JSON.stringify(result)); return 0;
  } catch (e) { console.error(safeError(e)); return 1; }
}
if (process.argv[1] && await realpath(resolve(process.argv[1])).catch(() => null) === fileURLToPath(import.meta.url)) process.exitCode = await main();
