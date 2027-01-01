#!/usr/bin/env node
import { resolve } from 'node:path';
import { realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ROOT, PUBLIC, verifyReport } from './long-target-scale-invariant.mjs';

export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { report: { type: 'string' }, 'private-out': { type: 'string' } } });
    const result = await verifyReport(resolve(v.report || resolve(ROOT, PUBLIC)), v['private-out'] ? resolve(v['private-out']) : undefined);
    // Verifies offline measurements under the author ruling, not integration or task lifecycle.
    process.stdout.write(JSON.stringify(result) + '\n'); return 0;
  } catch (e) {
    process.stderr.write((e.message?.startsWith('CAUSE=long-target-scale-') ? e.message : 'CAUSE=long-target-scale-input-or-runtime') + '\n');
    return 1;
  }
}
if (process.argv[1] && await realpath(resolve(process.argv[1])).catch(() => null) === fileURLToPath(import.meta.url)) process.exitCode = await main();
