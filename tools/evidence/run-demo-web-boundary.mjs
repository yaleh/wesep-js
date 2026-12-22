#!/usr/bin/env node
/**
 * Boundary / scope evidence for the local web demo (task gap-demo-web-boundary,
 * GOAL-005 AC-010; docs/PLAN.md §5.1 and §11).
 *
 * Independent probe: it does not import or read `tools/evidence/run-demo-web.mjs`
 * (the positive-path evidence script). It builds its own temporary fixture model
 * package and a deterministic in-process stub runtime — no model download, no
 * weights, no network — then starts the real `demo/web/server.mjs` server on
 * `127.0.0.1:0` and measures the boundary arms with real HTTP requests:
 *
 *   GET  /api/info                        200, JSON, authRequired=false/profileStored=false
 *   POST /api/extract (cap + 1 s)         413 + JSON code=INPUT_TOO_LONG, never audio/wav
 *   POST /api/extract (missing field)     >=400 + a non-empty code, JSON, never WAV bytes
 *   POST /api/extract (empty reference)   >=400 + a non-empty code, JSON, never WAV bytes
 *   POST /api/extract (non-WAV mixture)   >=400 + a non-empty code, JSON, never WAV bytes
 *   GET  /api/{auth,profile,login,session} 404 and no Set-Cookie
 *
 * It also reads the kernel-assigned port back from `server.address()`, records
 * that the server refuses a non-loopback bind (or `nonLoopback=absent` when the
 * host has no non-loopback IPv4), drains the server's private temp root to
 * `tempFilesLeft`, and checks that a fresh `HOME` directory stays empty
 * (`profileStored=false`).
 *
 * The report is merged into an existing `evidence/demo/web-run.json` so the
 * sibling positive readings (`status`, `contentType`, `outputFrames`,
 * `modelSha256`, …) are preserved. Any failing arm exits non-zero and writes
 * nothing that claims success.
 *
 * Usage (repo root):
 *   node tools/evidence/run-demo-web-boundary.mjs --out evidence/demo/web-run.json
 *   node tools/evidence/run-demo-web-boundary.mjs --model /abs/path/to/model-pkg --out /tmp/out.json
 */

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { networkInterfaces, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { startServer } from '../../demo/web/server.mjs';
import { encodeWav, WESEP_SAMPLE_RATE } from '../../src/audio.ts';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TASK = 'gap-demo-web-boundary';
/** Small, hash-verified fixture package committed to the repo (not real weights). */
const DEFAULT_FIXTURE_MODEL_DIR = join(REPO_ROOT, 'test', 'fixtures', 'model-pkg');
const MIXTURE_WAV = join(REPO_ROOT, 'test', 'fixtures', 'audio', 'mixture-1s.wav');
const REFERENCE_WAV = join(REPO_ROOT, 'test', 'fixtures', 'audio', 'reference-3s.wav');
const AUTH_PATHS = ['/api/auth', '/api/profile', '/api/login', '/api/session'];
const TEMP_DRAIN_TIMEOUT_MS = 5_000;

/** Fields this probe owns in `evidence/demo/web-run.json`. */
export const BOUNDARY_FIELDS = Object.freeze([
  'boundHost',
  'oversizeStatus',
  'oversizeCode',
  'oversizeSeconds',
  'oversizeContentType',
  'errorCase',
  'errorCases',
  'tempFilesLeft',
  'tempRootRemoved',
  'authRequired',
  'profileStored',
  'authProbe',
  'nonLoopback',
  'homeTempDirEmpty',
  'boundaryRun',
]);

function fail(message) {
  throw new Error(message);
}

function check(condition, cause, message) {
  if (!condition) fail(`CAUSE=${cause} — ${message}`);
}

function repoPath(path) {
  const rel = relative(REPO_ROOT, resolve(path));
  return rel.startsWith('..') ? resolve(path) : rel;
}

/**
 * Deterministic stub runtime (mixture * 0.5). The boundary arms never depend on
 * weight values, so no real inference backend is loaded and nothing is fetched.
 */
function stubRuntime() {
  const invoke = (input) => ({
    audio: Array.from(input.mixture, (sample) => sample * 0.5),
    sampleRate: input.sampleRate,
  });
  return {
    name: 'stub-runtime',
    version: 'stub-1.0.0',
    createSession() {
      return { run: invoke };
    },
    run: invoke,
  };
}

/** First non-internal IPv4 address, or null when the host has none. */
function firstNonLoopbackIPv4() {
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === 'IPv4' && address.internal === false) return address.address;
    }
  }
  return null;
}

function wavForm(mixture, reference) {
  const form = new FormData();
  if (mixture !== undefined) form.append('mixture', new Blob([mixture], { type: 'audio/wav' }), 'mixture.wav');
  if (reference !== undefined) form.append('reference', new Blob([reference], { type: 'audio/wav' }), 'reference.wav');
  return form;
}

function isWavBytes(bytes) {
  return (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.subarray(8, 12)) === 'WAVE'
  );
}

async function drainTempFiles(handle, timeoutMs = TEMP_DRAIN_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  let left = await handle.tempFiles();
  while (left.length > 0 && Date.now() < deadline) {
    await new Promise((done) => setTimeout(done, 25));
    left = await handle.tempFiles();
  }
  return left;
}

/** Run one error arm and assert it fails closed (status/code/JSON, no WAV bytes). */
async function measureErrorArm(base, name, body) {
  const response = await fetch(`${base}api/extract`, { method: 'POST', body });
  const contentType = response.headers.get('content-type') ?? '';
  const text = await response.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  check(response.status >= 400, `demo-error-status:${name}`, `${name} -> ${response.status}, expected >= 400`);
  check(
    typeof parsed?.code === 'string' && parsed.code.length > 0,
    `demo-error-code:${name}`,
    `${name} response carried no non-empty code: ${text.slice(0, 200)}`,
  );
  check(
    !contentType.includes('audio/wav'),
    `demo-error-audio:${name}`,
    `${name} returned content-type=${contentType}`,
  );
  check(!text.startsWith('RIFF') && !isWavBytes(Buffer.from(text, 'latin1')), `demo-error-wav:${name}`, `${name} returned WAV bytes`);
  return { case: name, status: response.status, code: parsed.code, contentType };
}

/**
 * Measure every boundary arm against a real server and return the boundary-only
 * report. `outPath`, when supplied, is merged (never overwritten wholesale).
 */
export async function runBoundaryProbe(options = {}) {
  const fixtureSourceDir = resolve(options.modelDir ?? DEFAULT_FIXTURE_MODEL_DIR);
  const outPath = options.outPath === undefined ? null : resolve(options.outPath);
  const startedAt = new Date().toISOString();

  const workspace = await mkdtemp(join(tmpdir(), 'wesep-demo-boundary-'));
  const homeDir = join(workspace, 'home');
  const modelDir = join(workspace, 'model-pkg');
  const tempRoot = join(workspace, 'server-temp');
  await mkdir(homeDir);
  await mkdir(tempRoot);
  await cp(fixtureSourceDir, modelDir, { recursive: true });

  const previousHome = process.env.HOME;
  process.env.HOME = homeDir;
  let handle;
  try {
    // ── non-loopback bind is refused (or absent on this host) ────────────
    const nonLoopbackAddress = firstNonLoopbackIPv4();
    let nonLoopback = 'absent';
    if (nonLoopbackAddress !== null) {
      let accepted = false;
      try {
        const refused = await startServer({ modelDir, runtime: stubRuntime(), host: nonLoopbackAddress, port: 0 });
        await refused.close();
        accepted = true;
      } catch {
        accepted = false;
      }
      check(!accepted, 'demo-non-loopback-bound', `server bound non-loopback host ${nonLoopbackAddress}`);
      nonLoopback = 'refused';
    }

    handle = await startServer({
      modelDir,
      runtime: stubRuntime(),
      host: '127.0.0.1',
      port: 0,
      tempRoot,
    });

    const boundHost = handle.boundHost;
    const address = handle.server.address();
    const port = handle.port;
    const base = handle.url;
    check(boundHost === '127.0.0.1', 'demo-not-loopback', `boundHost=${boundHost}`);
    check(
      address !== null && typeof address === 'object' && address.address === '127.0.0.1',
      'demo-socket-not-loopback',
      `server.address()=${JSON.stringify(address)}`,
    );
    check(Number.isInteger(port) && port > 0, 'demo-port-unassigned', `port=${port}`);

    const metadata = JSON.parse(await readFile(join(modelDir, 'metadata.json'), 'utf8'));
    const mixtureBytes = await readFile(MIXTURE_WAV);
    const referenceBytes = await readFile(REFERENCE_WAV);

    // ── /api/info ────────────────────────────────────────────────────────
    const infoResponse = await fetch(`${base}api/info`);
    check(infoResponse.status === 200, 'demo-info-status', `GET /api/info -> ${infoResponse.status}`);
    const info = await infoResponse.json();
    const maxInputSeconds = info.limits?.maxInputSeconds ?? metadata.maxInputSeconds;
    check(
      maxInputSeconds === metadata.maxInputSeconds,
      'demo-limit-mismatch',
      `runtime maxInputSeconds=${maxInputSeconds} != metadata ${metadata.maxInputSeconds}`,
    );
    check(info.authRequired === false, 'demo-scope-violation', `info.authRequired=${info.authRequired}`);
    check(info.profileStored === false, 'demo-scope-violation', `info.profileStored=${info.profileStored}`);

    // ── oversize: cap + 1 s -> 413 INPUT_TOO_LONG ────────────────────────
    const oversizeSeconds = maxInputSeconds + 1;
    const oversizeWav = encodeWav(new Float32Array(Math.round(oversizeSeconds * WESEP_SAMPLE_RATE)));
    const oversizeResponse = await fetch(`${base}api/extract`, {
      method: 'POST',
      body: wavForm(oversizeWav, referenceBytes),
    });
    const oversizeContentType = oversizeResponse.headers.get('content-type') ?? '';
    const oversizeText = await oversizeResponse.text();
    let oversizeBody = null;
    try {
      oversizeBody = JSON.parse(oversizeText);
    } catch {
      oversizeBody = null;
    }
    check(
      oversizeResponse.status === 413,
      'demo-oversize-status',
      `oversize mixture (${oversizeSeconds} s) -> ${oversizeResponse.status}, expected 413`,
    );
    check(
      oversizeBody?.code === 'INPUT_TOO_LONG',
      'demo-oversize-code',
      `oversize code=${JSON.stringify(oversizeBody?.code)}, expected INPUT_TOO_LONG`,
    );
    check(!oversizeContentType.includes('audio/wav'), 'demo-oversize-audio', 'oversize response returned audio');

    // ── error arms: never masquerade as success ──────────────────────────
    const errorCases = [];
    errorCases.push(await measureErrorArm(base, 'missing-reference-field', wavForm(mixtureBytes, undefined)));
    errorCases.push(await measureErrorArm(base, 'empty-reference', wavForm(mixtureBytes, new Uint8Array(0))));
    errorCases.push(
      await measureErrorArm(
        base,
        'non-wav-mixture',
        wavForm(new TextEncoder().encode('definitely not a RIFF/WAVE payload'), referenceBytes),
      ),
    );
    const errorCase = errorCases[0];

    // ── no auth/profile/session surface, no cookies ──────────────────────
    const authProbe = [];
    for (const path of AUTH_PATHS) {
      const response = await fetch(`${base}${path.slice(1)}`);
      const cookie = response.headers.get('set-cookie');
      authProbe.push({ path, status: response.status, setCookie: cookie });
      check(response.status === 404, 'demo-auth-surface', `${path} -> ${response.status}, expected 404`);
      check(cookie === null, 'demo-auth-cookie', `${path} set a cookie`);
    }

    // ── temp-file hygiene ────────────────────────────────────────────────
    const tempFilesLeft = await drainTempFiles(handle);
    check(tempFilesLeft.length === 0, 'demo-temp-left', `temp files remained: ${JSON.stringify(tempFilesLeft)}`);
    const outsideTempRoot = handle.writeLog.filter((path) => !path.startsWith(handle.tempRoot));
    check(
      outsideTempRoot.length === 0,
      'demo-writes-outside-temp-root',
      `server wrote outside its temp root: ${JSON.stringify(outsideTempRoot)}`,
    );

    const homeEntries = await readdir(homeDir);
    check(homeEntries.length === 0, 'demo-profile-stored', `HOME was written: ${JSON.stringify(homeEntries)}`);

    const closedTempRoot = handle.tempRoot;
    await handle.close();
    handle = undefined;
    const tempRootRemoved = !existsSync(closedTempRoot);
    check(tempRootRemoved, 'demo-temp-root-left', `temp root still exists after close: ${closedTempRoot}`);

    const authRequired = authProbe.some((probe) => probe.status !== 404) || info.authRequired === true;
    const profileStored = homeEntries.length > 0 || outsideTempRoot.length > 0 || info.profileStored === true;
    check(authRequired === false, 'demo-scope-violation', 'an auth endpoint is served');
    check(profileStored === false, 'demo-scope-violation', 'the demo stored profile data');

    const report = {
      boundHost,
      oversizeStatus: oversizeResponse.status,
      oversizeCode: oversizeBody.code,
      oversizeSeconds,
      oversizeContentType,
      errorCase,
      errorCases,
      tempFilesLeft,
      tempRootRemoved,
      authRequired,
      profileStored,
      authProbe,
      nonLoopback,
      homeTempDirEmpty: homeEntries.length === 0,
      boundaryRun: {
        task: TASK,
        measuredAt: new Date().toISOString(),
        startedAt,
        exitCode: 0,
        serverPid: process.pid,
        port,
        url: base,
        modelDir: '<temp-fixture>/model-pkg',
        modelFixtureSha256: createHash('sha256')
          .update(await readFile(join(modelDir, 'metadata.json')))
          .digest('hex'),
        limits: {
          referenceMinSeconds: metadata.referenceMinSeconds,
          referenceMaxSeconds: metadata.referenceMaxSeconds,
          maxInputSeconds: metadata.maxInputSeconds,
        },
        runtime: { name: 'stub-runtime', version: 'stub-1.0.0' },
        network: 'none (fixture package + in-process stub runtime)',
        nodeVersion: process.version,
        command: process.argv.map((arg) => (arg.startsWith(REPO_ROOT) ? repoPath(arg) : arg)),
        howToReproduce: [
          'node tools/evidence/run-demo-web-boundary.mjs --out evidence/demo/web-run.json',
          '# boundary arms use test/fixtures/model-pkg + a deterministic stub runtime; no weights, no network',
        ],
      },
    };

    if (outPath !== null) {
      await mergeBoundaryReport(outPath, report);
    }
    return report;
  } finally {
    if (handle !== undefined) await handle.close().catch(() => undefined);
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Merge the boundary fields into `outPath`, keeping any positive-path readings
 * already there. An empty (zero-byte) file is treated as an empty report — the
 * probe never needs an old file to produce its readings.
 */
export async function mergeBoundaryReport(outPath, report) {
  let existing = {};
  let raw = null;
  try {
    raw = await readFile(outPath, 'utf8');
  } catch {
    raw = null;
  }
  if (raw !== null && raw.trim() !== '') {
    try {
      existing = JSON.parse(raw);
    } catch (error) {
      fail(`CAUSE=demo-evidence-unreadable — ${outPath} is not valid JSON: ${error.message}`);
    }
  }
  const merged = { ...existing, ...report };
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(merged, null, 2)}\n`);
  return merged;
}

const USAGE = `wesep-js demo boundary evidence

Usage:
  node tools/evidence/run-demo-web-boundary.mjs --out <path>
  node tools/evidence/run-demo-web-boundary.mjs [--model <fixtureModelDir>] --out <path>

Options:
  --out <path>     Report path; merged with any existing readings (required).
  --model <dir>    Fixture model package to copy (default test/fixtures/model-pkg).
  -h, --help       Show this help.
`;

async function main(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: [...argv],
      strict: true,
      allowPositionals: false,
      options: {
        out: { type: 'string' },
        model: { type: 'string' },
        help: { type: 'boolean', short: 'h', default: false },
      },
    }));
  } catch (error) {
    process.stderr.write(`run-demo-web-boundary: ${error.message}\n\n${USAGE}`);
    return 2;
  }
  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (typeof values.out !== 'string' || values.out === '') {
    process.stderr.write(`run-demo-web-boundary: --out is required\n\n${USAGE}`);
    return 2;
  }
  const report = await runBoundaryProbe({ outPath: values.out, modelDir: values.model });
  process.stdout.write(
    `run-demo-web-boundary: ok boundHost=${report.boundHost} oversize=${report.oversizeStatus}/${report.oversizeCode} ` +
      `errorCase=${report.errorCase.status}/${report.errorCase.code} tempFilesLeft=${report.tempFilesLeft.length} ` +
      `serverPid=${report.boundaryRun.serverPid} port=${report.boundaryRun.port} ` +
      `nonLoopback=${report.nonLoopback} authRequired=${report.authRequired} profileStored=${report.profileStored}\n`,
  );
  return 0;
}

function invokedAsScript() {
  const entry = process.argv[1];
  if (entry === undefined || entry === '') return false;
  try {
    return resolve(entry) === resolve(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (invokedAsScript()) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
      process.stderr.write(`run-demo-web-boundary: FAILED\n${message}\n`);
      process.exitCode = 1;
    },
  );
}
