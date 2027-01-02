#!/usr/bin/env node
import { readFile, writeFile, mkdir, lstat, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { ROOT, PUBLIC, hash, analyze, compareReport } from './output-domain-separability.mjs';
const DOC = 'docs/experiments/output-domain-separability.md';
const fail = name => { throw new Error(`CAUSE=output-domain-check-${name}`); };
const json = async p => JSON.parse(await readFile(p, 'utf8'));
async function verifyRaw(dir, report, receiptSha) {
  const derived = resolve(dir, 'derived-receipt.json');
  const present = await lstat(derived).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
  const raw = await readFile(present ? derived : resolve(dir, 'receipt.json'));
  if (hash(raw) !== receiptSha) fail('receipt-seal');
  const receipt = JSON.parse(raw);
  if (receipt.execution.originalReceiptSha256 && hash(await readFile(resolve(dir, 'receipt.json'))) !== receipt.execution.originalReceiptSha256) fail('original-receipt-seal');
  for (const r of receipt.rows) for (const key of ['input', 'output']) {
    const name = r[`${key}File`];
    if (!/^block-\d+-[xy]\.f32$/.test(name)) fail('private-name');
    const raw = await readFile(resolve(dir, name));
    if (hash(raw) !== r[`${key}Sha256`]) fail('raw-sha');
  }
  compareReport(report, analyze(receipt));
  return { ok: true, mode: 'sealed-private-receipt-rederivation', rawReplay: true, newInferenceCalls: 0 };
}
export async function check({ reportPath = resolve(ROOT, PUBLIC), privateOut } = {}) {
  const raw = await readFile(reportPath), report = JSON.parse(raw), doc = await readFile(resolve(ROOT, DOC), 'utf8');
  const seal = /^Report SHA256: ([a-f0-9]{64})$/m.exec(doc), receipt = /^Receipt SHA256: ([a-f0-9]{64})$/m.exec(doc);
  if (!seal || !receipt || hash(raw) !== seal[1]) fail('report-seal');
  if (/\/(?:home|data)\/|file:\/\/|PRIVATE_SENTINEL/.test(raw.toString()) || /"(?:embedding|input|output|rows|samples|frameScores)"\s*:/.test(raw.toString())) fail('privacy');
  if (report.schema !== 'output-domain-separability@1') fail('schema');
  for (const [path, sha] of Object.entries(report.bindings)) {
    if (!/^tools\/experiments\/cascade\/output-domain-separability\.mjs$|^evidence\/cascade\/(?:real-cascade-evaluation|long-target-probe)\.json$/.test(path) || hash(await readFile(resolve(ROOT, path))) !== sha) fail('binding');
  }
  const defaultDir = resolve(ROOT, '.quay/output-domain-measurement-v1'), dir = privateOut ? resolve(privateOut) : defaultDir;
  const exists = await lstat(dir).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
  if (privateOut || exists) return verifyRaw(dir, report, receipt[1]);
  // A missing explicit cache or any present corrupt cache NEVER downgrades to this mode.
  return { ok: true, mode: 'sealed-report-hashes', rawReplay: false, newInferenceCalls: 0,
    limitation: 'retained checksum attestation, not fresh inference or independent authentication' };
}
async function mutations(privateOut) {
  const canonical = await json(resolve(ROOT, PUBLIC)), dir = resolve(ROOT, '.quay/output-domain-mutations');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const cases = {
    'raised-auroc': r => { r.main.overall.cosOut = Math.min(1, r.main.overall.cosOut + .1); },
    'main-as-permutation': r => { r.permutation = structuredClone(r.main); },
    'mixed-as-target': r => { r.exclusions.mixed--; r.main.overall.positive++; },
  };
  const results = [];
  for (const [name, mutate] of Object.entries(cases)) {
    const r = structuredClone(canonical); mutate(r); const path = resolve(dir, `${name}.json`);
    await writeFile(path, JSON.stringify(r) + '\n', { mode: 0o600 });
    const args = [fileURLToPath(import.meta.url), '--report', path];
    if (privateOut) args.push('--private-out', privateOut);
    const child = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
    if (child.error || child.status !== 1 || !child.stderr.startsWith('CAUSE=output-domain-check-report-seal')) fail(`mutation-${name}`);
    results.push({ name, exit: child.status, rejected: true });
  }
  return { ok: true, mutations: results };
}
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { report: { type: 'string' }, 'private-out': { type: 'string' }, mutate: { type: 'boolean' } } });
    const result = v.mutate ? await mutations(v['private-out']) : await check({ reportPath: v.report && resolve(v.report), privateOut: v['private-out'] });
    process.stdout.write(JSON.stringify(result) + '\n'); return 0;
  } catch (e) { process.stderr.write((e.message?.startsWith('CAUSE=output-domain-') ? e.message : 'CAUSE=output-domain-check-input') + '\n'); return 1; }
}
if (process.argv[1] && await realpath(resolve(process.argv[1])).catch(() => null) === fileURLToPath(import.meta.url)) process.exitCode = await main();
