#!/usr/bin/env node
import { writeFile, realpath } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ROOT, PUBLIC, deriveReport, fail } from './long-target-scale-invariant.mjs';

export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { 'private-out': { type: 'string' }, out: { type: 'string' } } });
    const out = resolve(v.out || resolve(ROOT, PUBLIC));
    if (out !== resolve(ROOT, PUBLIC) || await realpath(dirname(out)) !== dirname(out)) fail('public-location');
    const report = await deriveReport(v['private-out'] ? resolve(v['private-out']) : undefined);
    // Exclusive new report only. Never write the input cache, media, or prior reports.
    await writeFile(out, JSON.stringify(report, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    process.stdout.write(JSON.stringify({ ok: true, status: report.status, taskAcceptance: false, newInferenceCalls: 0, files: 16 }) + '\n');
    return 0;
  } catch (e) {
    process.stderr.write((e.message?.startsWith('CAUSE=long-target-scale-') ? e.message : 'CAUSE=long-target-scale-input-or-output') + '\n');
    return 1;
  }
}
if (process.argv[1] && await realpath(resolve(process.argv[1])).catch(() => null) === fileURLToPath(import.meta.url)) process.exitCode = await main();
