#!/usr/bin/env node
import { readFile, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ROOT, PUBLIC, deriveReport, deriveFixtureReport, compareReport, assertPublicPayload, safeError, fail } from './miss-forgiveness-caliber.mjs';

export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { report: { type: 'string' }, 'long-private': { type: 'string' }, fixture: { type: 'string' } } });
    if (v.fixture && (!v.report || v['long-private'])) fail('fixture-report-or-source-conflict');
    const report = JSON.parse(await readFile(resolve(v.report || resolve(ROOT, PUBLIC)), 'utf8'));
    const expectedSchema = v.fixture ? 'miss-forgiveness-caliber-fixture@1' : 'miss-forgiveness-caliber@1';
    if (report.schema !== expectedSchema) fail('report-schema');
    assertPublicPayload(report);
    const expected = v.fixture ? await deriveFixtureReport(resolve(v.fixture)) : await deriveReport(v['long-private']);
    compareReport(report, expected);
    console.log(JSON.stringify({ ok: true, mode: v.fixture ? 'synthetic-wav-rederivation' : 'canonical-cache-rederivation',
      newInferenceCalls: 0, segmentAgreement: report.segmentAgreement, reconstruction: v.fixture ? null : {
        blocksVerified: report.bindings.reconstruction.blocksVerified, outputsVerified: report.bindings.reconstruction.outputsVerified }, comparison: report.comparison }));
    return 0;
  } catch (e) { console.error(safeError(e)); return 1; }
}
if (process.argv[1] && await realpath(resolve(process.argv[1])).catch(() => null) === fileURLToPath(import.meta.url)) process.exitCode = await main();
