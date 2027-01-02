#!/usr/bin/env node
// Portable aggregate rederivation plus optional original source replay; no model calls.
import { readFile, writeFile, mkdir, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { spawnSync } from 'node:child_process';
import { ROOT, PUBLIC, DOC, SELF, hash, inspectReport, derive } from './output-domain-precheck-matched-negatives.mjs';
const fail = s => { throw new Error(`CAUSE=matched-precheck-check-${s}`); };
export async function check({ reportPath = resolve(ROOT, PUBLIC), privateOut, config } = {}) {
  const raw = await readFile(reportPath), report = JSON.parse(raw);
  inspectReport(report);
  const doc = await readFile(resolve(ROOT, DOC), 'utf8'), seal = /^Report SHA256: ([a-f0-9]{64})$/m.exec(doc);
  if (!seal || hash(raw) !== seal[1]) fail('report-seal');
  if (/\/(?:home|data)\/|file:\/\/|"(?:embedding|embeddings|frameScores|cosineScores|samples)"\s*:/.test(raw.toString())) fail('privacy');
  const allowed = [SELF, 'evidence/continuous/activity-gate-evaluation.json', 'evidence/cascade/real-cascade-evaluation.json',
    'evidence/cascade/long-target-probe.json', 'evidence/cascade/output-domain-separability.json'];
  if (!isDeepStrictEqual(Object.keys(report.sourceBindings).sort(), [...allowed].sort())) fail('binding-coverage');
  for (const p of allowed) if (hash(await readFile(resolve(ROOT, p))) !== report.sourceBindings[p]) fail('binding');
  if (privateOut || config) {
    if (!privateOut || !config) fail('explicit-cache-and-config-required');
    const configObject = JSON.parse(await readFile(resolve(config), 'utf8'));
    const rebuilt = await derive(configObject, resolve(privateOut));
    if (!isDeepStrictEqual(report, rebuilt)) fail('source-replay');
    return { ok: true, decision: report.analysis.decision.value, mode: 'authenticated-canonical-source-replay', rawReplay: true, newInferenceCalls: 0 };
  }
  return { ok: true, decision: report.analysis.decision.value, mode: 'sealed-aggregate-rederivation', rawReplay: false,
    limitation: 'portable ownership histograms rederived, source PCM not replayed without explicit private config/cache', newInferenceCalls: 0 };
}
export async function mutations() {
  const canonical = JSON.parse(await readFile(resolve(ROOT, PUBLIC), 'utf8'));
  const cases = {
    'inflated-headroom': r => { r.analysis.contrasts.C1.headroom = .5; },
    'single-class-self-AUROC': r => { r.analysis.layers['target+other'].cosIn = .8; },
    'single-class-both-polarities': r => { r.analysis.layers['target+other'].negative = 1; },
    'external-in-main': r => { r.analysis.contrasts.C1.negative.n += r.analysis.externalStress.results.pooled.negative;
      r.analysis.sameCorpusNegativeTotal += r.analysis.externalStress.results.pooled.negative; },
    'block-CI-as-grouped': r => { r.analysis.contrasts.C1.ciMethod = 'independent-block-bootstrap'; },
    'undersized-side-AUROC': r => { r.analysis.contrasts.C1.cosIn = .8; },
  };
  const dir = resolve(ROOT, '.quay/matched-precheck-mutations'); await mkdir(dir, { recursive: true, mode: 0o700 });
  const results = [];
  for (const [name, mutate] of Object.entries(cases)) {
    const report = structuredClone(canonical); mutate(report); const p = resolve(dir, `${name}.json`);
    await writeFile(p, JSON.stringify(report) + '\n', { mode: 0o600 });
    const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--report', p], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
    if (child.error || child.status !== 1 || !child.stderr.startsWith('CAUSE=matched-precheck-analysis-rederivation')) fail(`mutation-${name}`);
    results.push({ name, exit: child.status, rejectedBy: child.stderr.trim() });
  }
  return { ok: true, mutations: results };
}
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { report: { type: 'string' }, 'private-out': { type: 'string' }, config: { type: 'string' }, mutate: { type: 'boolean' } } });
    const result = v.mutate ? await mutations() : await check({ reportPath: v.report ? resolve(v.report) : undefined, privateOut: v['private-out'], config: v.config });
    process.stdout.write(JSON.stringify(result) + '\n'); return 0;
  } catch (e) { process.stderr.write((e.message?.startsWith('CAUSE=matched-precheck-') ? e.message : `CAUSE=matched-precheck-check-input:${e.code || e.name}`) + '\n'); return 1; }
}
if (process.argv[1] && await realpath(resolve(process.argv[1])).catch(() => null) === fileURLToPath(import.meta.url)) process.exitCode = await main();
