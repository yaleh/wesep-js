/**
 * Boundary / scope acceptance for the local web demo (task gap-demo-web-boundary,
 * GOAL-005 AC-010).
 *
 * Each test drives the independent probe (`tools/evidence/run-demo-web-boundary.mjs`)
 * as a real child process. The probe starts the real `demo/web/server.mjs`
 * `http.Server` on `127.0.0.1:0` with a temporary fixture model package and a
 * deterministic stub runtime (no weights, no network) and measures every arm
 * with real HTTP requests. The assertions here are on those measurements:
 *
 *   - 413 + `INPUT_TOO_LONG` for an over-limit mixture, never audio
 *   - every error arm is >=400 with a non-empty code and no WAV bytes
 *   - `tempFilesLeft=[]`, `authRequired=false`, `profileStored=false`
 *   - `/api/{auth,profile,login,session}` all 404 and set no cookie
 *   - the report is produced from an empty out file too (no old readings needed)
 *   - merging preserves pre-existing positive readings (`status`, `contentType`, …)
 *
 * Test names contain `demo-boundary` so
 * `npm test -- --test-name-pattern 'demo-boundary'` selects them.
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const PROBE = join(REPO_ROOT, 'tools', 'evidence', 'run-demo-web-boundary.mjs');
const PROBE_TIMEOUT_MS = 120_000;
const AUTH_PATHS = ['/api/auth', '/api/profile', '/api/login', '/api/session'];

interface ProbeRun {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

interface AuthProbeEntry {
  readonly path: string;
  readonly status: number;
  readonly setCookie: string | null;
}

interface ErrorCase {
  readonly case: string;
  readonly status: number;
  readonly code: string;
  readonly contentType: string;
}

interface BoundaryReport {
  readonly boundHost: string;
  readonly oversizeStatus: number;
  readonly oversizeCode: string;
  readonly errorCase: ErrorCase;
  readonly errorCases: readonly ErrorCase[];
  readonly tempFilesLeft: readonly string[];
  readonly tempRootRemoved: boolean;
  readonly authRequired: boolean;
  readonly profileStored: boolean;
  readonly authProbe: readonly AuthProbeEntry[];
  readonly nonLoopback: string;
  readonly homeTempDirEmpty: boolean;
  readonly boundaryRun: {
    readonly serverPid: number;
    readonly port: number;
    readonly url: string;
    readonly tempRootRemoved?: boolean;
  };
  readonly [key: string]: unknown;
}

function runProbe(args: readonly string[]): Promise<ProbeRun> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [PROBE, ...args], {
      cwd: REPO_ROOT,
      env: { ...process.env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.once('error', reject);
    child.once('close', (code) => {
      resolvePromise({ code: code ?? -1, stdout, stderr });
    });
  });
}

async function freshOutPath(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'wesep-demo-boundary-test-'));
  return join(dir, 'web-run.json');
}

function assertBoundaryReport(report: BoundaryReport): void {
  assert.equal(report.boundHost, '127.0.0.1');
  assert.equal(report.oversizeStatus, 413);
  assert.equal(report.oversizeCode, 'INPUT_TOO_LONG');

  assert.ok(report.errorCase.status >= 400, `error case status=${report.errorCase.status}`);
  assert.equal(typeof report.errorCase.code, 'string');
  assert.notEqual(report.errorCase.code.length, 0);
  assert.doesNotMatch(report.errorCase.contentType, /audio\/wav/);
  assert.ok(report.errorCases.length >= 3, 'every error arm must be measured');
  for (const arm of report.errorCases) {
    assert.ok(arm.status >= 400, `${arm.case} status=${arm.status}`);
    assert.equal(typeof arm.code, 'string');
    assert.notEqual(arm.code.length, 0, `${arm.case} must carry a code`);
    assert.doesNotMatch(arm.contentType, /audio\/wav/, `${arm.case} must not return audio`);
  }

  assert.deepEqual(report.tempFilesLeft, []);
  assert.equal(report.tempRootRemoved, true);
  assert.equal(report.authRequired, false);
  assert.equal(report.profileStored, false);
  assert.equal(report.homeTempDirEmpty, true);
  assert.ok(['absent', 'refused'].includes(report.nonLoopback), `nonLoopback=${report.nonLoopback}`);

  assert.equal(report.authProbe.length, AUTH_PATHS.length);
  for (const [index, probe] of report.authProbe.entries()) {
    assert.equal(probe.path, AUTH_PATHS[index]);
    assert.equal(probe.status, 404, `${probe.path} must not exist`);
    assert.equal(probe.setCookie, null, `${probe.path} must not set a cookie`);
  }

  assert.ok(Number.isInteger(report.boundaryRun.serverPid) && report.boundaryRun.serverPid > 0);
  assert.ok(Number.isInteger(report.boundaryRun.port) && report.boundaryRun.port > 0);
  assert.match(report.boundaryRun.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
}

async function readReport(path: string): Promise<BoundaryReport> {
  return JSON.parse(await readFile(path, 'utf8')) as BoundaryReport;
}

test('demo-boundary: real HTTP arms are loopback-only, 413 INPUT_TOO_LONG, fail closed', { timeout: PROBE_TIMEOUT_MS }, async () => {
  const out = await freshOutPath();
  const run = await runProbe(['--out', out]);
  assert.equal(run.code, 0, `probe failed:\n${run.stderr}`);
  assert.match(run.stdout, /boundHost=127\.0\.0\.1/);
  assert.match(run.stdout, /oversize=413\/INPUT_TOO_LONG/);
  assert.match(run.stdout, /errorCase=\d+\/\S+/);
  assert.match(run.stdout, /tempFilesLeft=0/);
  assert.match(run.stdout, /serverPid=\d+/);
  assertBoundaryReport(await readReport(out));
});

test('demo-boundary: an empty out file still yields every boundary reading', { timeout: PROBE_TIMEOUT_MS }, async () => {
  const out = await freshOutPath();
  // Zero bytes: the probe must not depend on any previous report.
  await writeFile(out, '');
  const run = await runProbe(['--out', out]);
  assert.equal(run.code, 0, `probe failed:\n${run.stderr}`);

  const report = await readReport(out);
  for (const field of [
    'boundHost',
    'oversizeStatus',
    'oversizeCode',
    'errorCase',
    'tempFilesLeft',
    'authRequired',
    'profileStored',
    'boundaryRun',
  ]) {
    assert.ok(field in report, `boundary field ${field} missing from an empty-file run`);
  }
  assertBoundaryReport(report);
});

test('demo-boundary: merging keeps the positive readings already in the report', { timeout: PROBE_TIMEOUT_MS }, async () => {
  const out = await freshOutPath();
  const existing = {
    schemaVersion: 1,
    task: 'wesep-demo-web-node',
    status: 200,
    contentType: 'audio/wav',
    outputFrames: 16000,
    modelSha256: '0'.repeat(64),
  };
  await writeFile(out, `${JSON.stringify(existing, null, 2)}\n`);

  const run = await runProbe(['--out', out]);
  assert.equal(run.code, 0, `probe failed:\n${run.stderr}`);

  const report = await readReport(out);
  assert.equal(report.task, existing.task);
  assert.equal(report.status, existing.status);
  assert.equal(report.contentType, existing.contentType);
  assert.equal(report.outputFrames, existing.outputFrames);
  assert.equal(report.modelSha256, existing.modelSha256);
  assertBoundaryReport(report);
});
