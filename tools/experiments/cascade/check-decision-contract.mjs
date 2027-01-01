#!/usr/bin/env node
// Semantic recomputation from private segment/route artifacts, not public counts.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { sha256 } from '../continuous/validate-manifest.mjs';
import { ROOT, PUBLIC, json, same, fail, defaultPrivateOut, privateDestination, privateJson,
  verifyRecord, publicReport, assertPublicReport, deriveSource } from './decision-stage.mjs';
export { defaultPrivateOut };
export async function checkDecisionContract({ reportPath = resolve(ROOT, PUBLIC), privateOut = defaultPrivateOut() } = {}) {
  const report = await json(reportPath); assertPublicReport(report);
  const dest = await privateDestination(privateOut);
  const inputsBytes = await privateJson(resolve(dest, 'inputs.json'));
  const segmentsBytes = await privateJson(resolve(dest, 'segments.json'));
  const inputs = JSON.parse(inputsBytes), data = JSON.parse(segmentsBytes);
  if (inputs?.schema !== 'decision-inputs@1' || data?.schema !== 'decision-segments@1' || !Array.isArray(data.records) || !data.records.length) fail('private-schema');
  // Validate actual routing semantics before checking/rebinding any hashes.
  for (const record of data.records) verifyRecord(record);
  same(sha256(inputsBytes), report.inputsSha256, 'inputs-hash');
  same(sha256(segmentsBytes), report.segmentsSha256, 'segments-hash');
  const source = await deriveSource(inputs.options);
  same(inputs.bindings, source.bindings, 'source-drift');
  same(data.records, source.records, 'source-segments');
  const recomputed = publicReport(data.records, { inputsSha256: sha256(inputsBytes), segmentsSha256: sha256(segmentsBytes) });
  same(report, recomputed, 'report-drift');
  return { ok: true, report: recomputed };
}
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { report: { type: 'string' }, private: { type: 'string' }, segments: { type: 'string' } } });
    if (v.segments !== undefined) {
      if (!v.segments || v.report !== undefined || v.private !== undefined) fail('arguments');
      process.stdout.write(JSON.stringify(verifyRecord(JSON.parse(await readFile(resolve(v.segments), 'utf8')))) + '\n');
    } else {
      if (!v.report || v.private === '') fail('arguments');
      process.stdout.write(JSON.stringify(await checkDecisionContract({ reportPath: resolve(v.report), privateOut: v.private })) + '\n');
    }
    return 0;
  } catch (e) { process.stderr.write(`CAUSE=${e.causeCode || 'decision-checker-input'}\n`); return 1; }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
