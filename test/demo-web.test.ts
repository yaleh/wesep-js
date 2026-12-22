/**
 * Local Node web demo — end-to-end HTTP tests (task wesep-demo-web-node,
 * GOAL-005 / docs/PLAN.md §11).
 *
 * Every assertion goes through a real `http.Server` bound on 127.0.0.1 with a
 * kernel-assigned port, with real multipart bodies. The inference backend is the
 * deterministic stub runtime (no model download, no weights), so the arms are:
 *
 *   - success: 200 `audio/wav` that `decodeWav` reads back to the mixture length
 *   - over-limit mixture: 413 + `INPUT_TOO_LONG`, never audio
 *   - missing field / non-WAV bytes / out-of-window reference: 4xx + a code,
 *     response is JSON, not `audio/wav` (an error never masquerades as success)
 *   - temp files cleaned after each response, temp root removed on close
 *   - no auth/profile surface, no cookies, loopback-only binding
 *   - `/api/info` identity comes from the verified package, and `--self-check`
 *     reports the real kernel-assigned port
 *
 * Test names start with `demo-web` so `npm test -- --test-name-pattern demo-web`
 * selects them.
 */

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  parseMultipart,
  runSelfCheck,
  startServer,
  type DemoServer,
} from '../demo/web/server.mjs';
import { decodeWav, encodeWav, WESEP_SAMPLE_RATE } from '../src/audio.ts';
import type { ModelMetadata } from '../src/model.ts';
import type { Runtime } from '../src/index.ts';
import { stubRuntime } from './fixtures/stub-runtime.ts';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const MODEL_DIR = join(REPO_ROOT, 'test', 'fixtures', 'model-pkg');
const METADATA_PATH = join(MODEL_DIR, 'metadata.json');
const MIXTURE_WAV = join(REPO_ROOT, 'test', 'fixtures', 'audio', 'mixture-1s.wav');
const REFERENCE_WAV = join(REPO_ROOT, 'test', 'fixtures', 'audio', 'reference-3s.wav');

const E2E_TIMEOUT_MS = 60_000;

async function readMetadata(): Promise<ModelMetadata> {
  return JSON.parse(await readFile(METADATA_PATH, 'utf8')) as ModelMetadata;
}

function stub(): Runtime {
  // Deterministic gain so the output is provably the runtime's output, not the
  // mixture passed through.
  return stubRuntime({ transform: (input) => input.mixture.map((sample) => sample * 0.5) });
}

async function startDemo(t: TestContext, options: { runtime?: Runtime } = {}): Promise<DemoServer> {
  const handle = await startServer({
    modelDir: MODEL_DIR,
    runtime: options.runtime ?? stub(),
    threads: 1,
  });
  t.after(async () => {
    await handle.close();
  });
  return handle;
}

function wavForm(mixture: Uint8Array, reference: Uint8Array): FormData {
  const form = new FormData();
  form.append('mixture', new Blob([mixture], { type: 'audio/wav' }), 'mixture.wav');
  form.append('reference', new Blob([reference], { type: 'audio/wav' }), 'reference.wav');
  return form;
}

function silenceWav(seconds: number): Uint8Array {
  return encodeWav(new Float32Array(Math.round(seconds * WESEP_SAMPLE_RATE)));
}

/** Poll until the server's temp root is empty (cleanup races the response end). */
async function waitForEmptyTemp(handle: DemoServer, timeoutMs = 5_000): Promise<string[]> {
  const deadline = Date.now() + timeoutMs;
  let left = await handle.tempFiles();
  while (left.length > 0 && Date.now() < deadline) {
    await new Promise((done) => setTimeout(done, 25));
    left = await handle.tempFiles();
  }
  return left;
}

test('demo-web: /api/info reports verified identity, limits and no auth/profile', { timeout: E2E_TIMEOUT_MS }, async (t) => {
  const metadata = await readMetadata();
  const handle = await startDemo(t);

  const response = await fetch(`${handle.url}api/info`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
  const body = (await response.json()) as Record<string, unknown>;

  assert.equal(body.ok, true);
  assert.equal(body.family, metadata.family);
  assert.equal(body.modelRevision, metadata.sourceRevision);
  assert.equal(body.modelSha256, metadata.onnxSha256);
  assert.equal(body.opset, metadata.opset);
  assert.equal(body.threads, 1);
  assert.deepEqual(body.limits, {
    referenceMinSeconds: metadata.referenceMinSeconds,
    referenceMaxSeconds: metadata.referenceMaxSeconds,
    maxInputSeconds: metadata.maxInputSeconds,
  });
  assert.equal(body.authRequired, false);
  assert.equal(body.profileStored, false);
});

test('demo-web: extraction returns a decodable 16 kHz mono WAV built by the runtime', { timeout: E2E_TIMEOUT_MS }, async (t) => {
  const metadata = await readMetadata();
  const handle = await startDemo(t);
  const mixture = await readFile(MIXTURE_WAV);
  const reference = await readFile(REFERENCE_WAV);

  const response = await fetch(`${handle.url}api/extract`, {
    method: 'POST',
    body: wavForm(mixture, reference),
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^audio\/wav/);
  assert.match(response.headers.get('content-disposition') ?? '', /filename="target\.wav"/);
  assert.equal(response.headers.get('x-wesep-model-sha256'), metadata.onnxSha256);
  assert.equal(response.headers.get('set-cookie'), null);

  const output = decodeWav(new Uint8Array(await response.arrayBuffer()), { label: 'output' });
  const input = decodeWav(new Uint8Array(mixture), { label: 'mixture' });
  assert.equal(output.sampleRate, WESEP_SAMPLE_RATE);
  assert.equal(output.channels, 1);
  assert.equal(output.samples.length, input.samples.length);
  // The WAV is 16-bit PCM, so the stub's 0.5 gain is exact up to one LSB.
  const lsb = 2 / 0x8000;
  let differsFromMixture = false;
  for (let i = 0; i < output.samples.length; i += 1) {
    const expected = input.samples[i]! * 0.5;
    assert.ok(
      Math.abs(output.samples[i]! - expected) <= lsb,
      `sample ${i}: output=${output.samples[i]} expected≈${expected}`,
    );
    if (output.samples[i] !== input.samples[i]) differsFromMixture = true;
  }
  assert.ok(differsFromMixture, 'output must be the runtime result, not the mixture passed through');
  assert.equal(response.headers.get('x-wesep-frames'), String(input.samples.length));
  assert.deepEqual(await waitForEmptyTemp(handle), []);
});

test('demo-web: an over-limit mixture is 413 INPUT_TOO_LONG, never audio', { timeout: E2E_TIMEOUT_MS }, async (t) => {
  const metadata = await readMetadata();
  const handle = await startDemo(t);
  const reference = await readFile(REFERENCE_WAV);
  // One second past the metadata cap (inclusive bound: cap itself is accepted).
  const oversize = silenceWav(metadata.maxInputSeconds + 1);

  const response = await fetch(`${handle.url}api/extract`, {
    method: 'POST',
    body: wavForm(oversize, reference),
  });
  assert.equal(response.status, 413);
  const contentType = response.headers.get('content-type') ?? '';
  assert.match(contentType, /^application\/json/);
  assert.doesNotMatch(contentType, /audio\/wav/);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.ok, false);
  assert.equal(body.code, 'INPUT_TOO_LONG');
  assert.deepEqual(await waitForEmptyTemp(handle), []);
});

test('demo-web: a missing reference field is 4xx with a code and no audio body', { timeout: E2E_TIMEOUT_MS }, async (t) => {
  const handle = await startDemo(t);
  const mixture = await readFile(MIXTURE_WAV);
  const form = new FormData();
  form.append('mixture', new Blob([mixture], { type: 'audio/wav' }), 'mixture.wav');

  const response = await fetch(`${handle.url}api/extract`, { method: 'POST', body: form });
  assert.ok(response.status >= 400 && response.status < 500, `expected a 4xx, got ${response.status}`);
  assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.ok, false);
  assert.equal(typeof body.code, 'string');
  assert.notEqual((body.code as string).length, 0);
  assert.doesNotMatch(JSON.stringify(body), /RIFF/);
  assert.deepEqual(await waitForEmptyTemp(handle), []);
});

test('demo-web: non-WAV upload bytes are rejected as INVALID_AUDIO', { timeout: E2E_TIMEOUT_MS }, async (t) => {
  const handle = await startDemo(t);
  const reference = await readFile(REFERENCE_WAV);
  const notWav = new TextEncoder().encode('definitely not a RIFF/WAVE payload');

  const response = await fetch(`${handle.url}api/extract`, {
    method: 'POST',
    body: wavForm(notWav, reference),
  });
  assert.equal(response.status, 400);
  assert.doesNotMatch(response.headers.get('content-type') ?? '', /audio\/wav/);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.ok, false);
  assert.equal(body.code, 'INVALID_AUDIO');
});

test('demo-web: a reference outside the metadata window is REFERENCE_LENGTH', { timeout: E2E_TIMEOUT_MS }, async (t) => {
  const metadata = await readMetadata();
  const handle = await startDemo(t);
  const mixture = await readFile(MIXTURE_WAV);
  const tooShort = silenceWav(Math.max(0.5, metadata.referenceMinSeconds - 1));

  const response = await fetch(`${handle.url}api/extract`, {
    method: 'POST',
    body: wavForm(mixture, tooShort),
  });
  assert.equal(response.status, 400);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.ok, false);
  assert.equal(body.code, 'REFERENCE_LENGTH');
});

test('demo-web: request temp files are removed after each response and on close', { timeout: E2E_TIMEOUT_MS }, async (t) => {
  const handle = await startDemo(t);
  const mixture = await readFile(MIXTURE_WAV);
  const reference = await readFile(REFERENCE_WAV);

  // A failing request must clean up just like a successful one.
  const failed = await fetch(`${handle.url}api/extract`, {
    method: 'POST',
    body: wavForm(mixture, new Uint8Array(0)),
  });
  assert.ok(failed.status >= 400);

  const ok = await fetch(`${handle.url}api/extract`, {
    method: 'POST',
    body: wavForm(mixture, reference),
  });
  assert.equal(ok.status, 200);
  assert.deepEqual(await waitForEmptyTemp(handle), []);
  assert.ok(handle.writeLog.length >= 2, 'each upload must be written to the temp root');

  const tempRoot = handle.tempRoot;
  await handle.close();
  assert.equal(existsSync(tempRoot), false, 'close() must remove the private temp root');
});

test('demo-web: no auth/profile endpoints exist and no response sets cookies', { timeout: E2E_TIMEOUT_MS }, async (t) => {
  const handle = await startDemo(t);
  for (const path of ['/api/auth', '/api/profile', '/api/login', '/api/session']) {
    const response = await fetch(`${handle.url}${path.slice(1)}`);
    assert.equal(response.status, 404, `${path} must not exist`);
    assert.equal(response.headers.get('set-cookie'), null, `${path} must not set a cookie`);
  }
});

test('demo-web: the server refuses a non-loopback bind and reports the real address', { timeout: E2E_TIMEOUT_MS }, async (t) => {
  await assert.rejects(startServer({ modelDir: MODEL_DIR, runtime: stub(), host: '0.0.0.0' }), /only binds 127\.0\.0\.1/);

  const handle = await startDemo(t);
  assert.equal(handle.boundHost, '127.0.0.1');
  assert.ok(Number.isInteger(handle.port) && handle.port > 0);
  assert.equal(handle.url, `http://127.0.0.1:${handle.port}/`);
});

test('demo-web: --self-check reports the kernel-assigned port on loopback', { timeout: E2E_TIMEOUT_MS }, async () => {
  const result = await runSelfCheck({ modelDir: MODEL_DIR, runtime: stub(), threads: 1 });
  const metadata = await readMetadata();
  assert.equal(result.boundHost, '127.0.0.1');
  assert.ok(Number.isInteger(result.port) && result.port > 0);
  assert.equal(result.modelSha256, metadata.onnxSha256);
  assert.match(result.line, /boundHost=127\.0\.0\.1/);
  assert.match(result.line, new RegExp(`port=${result.port}\\b`));
});

test('demo-web: static page exposes two file pickers, a player and a download link', { timeout: E2E_TIMEOUT_MS }, async (t) => {
  const handle = await startDemo(t);
  const page = await fetch(handle.url);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type') ?? '', /^text\/html/);
  const html = await page.text();
  assert.equal(html.match(/type="file"/g)?.length, 2);
  assert.match(html, /<audio[^>]*controls/);
  assert.match(html, /download/);
  assert.match(html, /\/app\.js/);
  assert.match(html, /\/style\.css/);

  const script = await fetch(`${handle.url}app.js`);
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type') ?? '', /^text\/javascript/);
  const css = await fetch(`${handle.url}style.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type') ?? '', /^text\/css/);
});

test('demo-web: multipart parser rejects a body without the declared boundary', () => {
  const body = Buffer.from('no boundaries here', 'utf8');
  assert.throws(() => parseMultipart(body, 'multipart/form-data; boundary=xyz'), /boundary/);
  assert.throws(() => parseMultipart(body, 'application/octet-stream'), /multipart\/form-data/);
});

test('demo-web: playback evidence runner saves the response body and same-process /api/info identity', async () => {
  // GOAL-005 AC-014: the real evidence runner must persist the exact response
  // bytes plus the `/api/info` payload from the same server process, and bind
  // them through requestParts/inputSha256/responseSha256/serverPid. This is a
  // source contract; the real artifacts are produced by running the runner.
  const runner = await readFile(join(REPO_ROOT, 'tools', 'evidence', 'run-demo-web.mjs'), 'utf8');
  for (const marker of [
    '--target-out',
    '--info-out',
    'web-target.wav',
    'web-info.json',
    'requestParts',
    'inputSha256',
    'responsePath',
    'responseSha256',
    'sourceRevision',
  ]) {
    assert.ok(runner.includes(marker), `run-demo-web.mjs must support ${marker}`);
  }
  assert.match(runner, /writeFile\(\s*targetOutPath\s*,/, 'runner must write the raw response bytes to --target-out');
  assert.match(runner, /writeFile\(\s*infoOutPath\s*,/, 'runner must write /api/info evidence to --info-out');
});
