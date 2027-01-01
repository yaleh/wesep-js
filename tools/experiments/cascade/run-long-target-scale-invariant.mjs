#!/usr/bin/env node
import { writeFile, readFile, lstat, realpath, rename, unlink } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ROOT, PUBLIC, BASELINE_SHA, deriveReport, fail } from './long-target-scale-invariant.mjs';

export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { 'private-out': { type: 'string' },
      out: { type: 'string' }, refresh: { type: 'boolean', default: false } } });
    const out = resolve(v.out || resolve(ROOT, PUBLIC));
    if (out !== resolve(ROOT, PUBLIC) || await realpath(dirname(out)) !== dirname(out)) fail('public-location');
    const existing = await lstat(out).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
    if (existing && !existing.isFile()) fail('public-location');
    const report = await deriveReport(v['private-out'] ? resolve(v['private-out']) : undefined);
    const text = JSON.stringify(report, null, 2) + '\n';
    if (!existing) await writeFile(out, text, { mode: 0o600, flag: 'wx' });
    else if (await readFile(out, 'utf8') !== text) {
      if (!v.refresh) fail('report-exists-use-refresh');
      const old = JSON.parse(await readFile(out, 'utf8'));
      if (!['long-target-delivery-scale-derivation@1', 'long-target-delivery-scale-derivation@2'].includes(old.schema) ||
          old.bindings?.baselineSha256 !== BASELINE_SHA) fail('refresh-target');
      // Only this task's canonical report is refreshable; caches and protected reports stay read-only.
      const tmp = `${out}.${process.pid}.tmp`;
      await writeFile(tmp, text, { mode: 0o600, flag: 'wx' });
      try { await rename(tmp, out); } finally { await unlink(tmp).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
    }
    process.stdout.write(JSON.stringify({ ok: true, status: report.status, measurementVerified: true, newInferenceCalls: 0, files: 16 }) + '\n');
    return 0;
  } catch (e) {
    process.stderr.write((e.message?.startsWith('CAUSE=long-target-scale-') ? e.message : 'CAUSE=long-target-scale-input-or-output') + '\n');
    return 1;
  }
}
if (process.argv[1] && await realpath(resolve(process.argv[1])).catch(() => null) === fileURLToPath(import.meta.url)) process.exitCode = await main();
