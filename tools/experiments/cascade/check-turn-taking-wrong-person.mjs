#!/usr/bin/env node
import { resolve } from 'node:path';
import { realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ROOT, PUBLIC, verifyReport } from './turn-taking-wrong-person.mjs';

export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { report: { type: 'string' }, 'private-out': { type: 'string' } } });
    const result = await verifyReport(resolve(v.report || resolve(ROOT, PUBLIC)), v['private-out']);
    process.stdout.write(JSON.stringify(result) + '\n'); return 0;
  } catch (e) {
    process.stderr.write((e.message?.startsWith('CAUSE=turn-taking-') ? e.message : 'CAUSE=turn-taking-input-or-runtime') + '\n');
    return 1;
  }
}
if (process.argv[1] && await realpath(resolve(process.argv[1])).catch(() => null) === fileURLToPath(import.meta.url)) process.exitCode = await main();
