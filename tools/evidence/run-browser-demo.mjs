#!/usr/bin/env node
/**
 * Headless-browser evidence for the pure-static demo (task
 * `wesep-demo-web-browser`, GOAL-006 AC-012).
 *
 * Usage (repo root):
 *   WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa
 *   node tools/evidence/run-browser-demo.mjs \
 *     --model "$WESEP_MODEL_DIR" \
 *     --out evidence/demo/browser-run.json \
 *     --screenshot evidence/demo/browser-demo.png
 *
 * What it actually does (no mocked browser, no canned JSON):
 *
 *   1. reads model.onnx + metadata.json from --model and re-hashes the ONNX
 *      bytes in Node; metadata.onnxSha256 must match;
 *   2. builds `src/index.web.ts` into one same-origin ES module with esbuild
 *      (`onnxruntime-web` stays external, resolved by the page's import map),
 *      and serves `node_modules/onnxruntime-web/dist` as `./vendor/ort/`;
 *   3. starts a 127.0.0.1-only static server for `demo/browser/` and drives the
 *      real page in headless Chromium through Playwright:
 *        - injects model.onnx, metadata.json, mixture WAV, reference WAV
 *          through the page's file inputs (`modelSource = "user-file"`);
 *        - clicks Extract and waits for the in-browser WASM inference;
 *        - plays the produced WAV through `<audio>` and downloads it through
 *          the page's `<a download>` link, decoding the saved bytes again;
 *        - records every request (same-origin as paths, foreign as full URLs)
 *          and takes a full-page screenshot.
 *
 * Any failed arm exits non-zero and writes no report claiming success. Every
 * reading in the report is measured in this run.
 */

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { decodeWav, WESEP_SAMPLE_RATE } from '../../src/audio.ts';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DEMO_ROOT = join(REPO_ROOT, 'demo', 'browser');
const ORT_DIST = join(REPO_ROOT, 'node_modules', 'onnxruntime-web', 'dist');
const TASK = 'wesep-demo-web-browser';
const INFERENCE_TIMEOUT_MS = 300_000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.onnx': 'application/octet-stream',
};

const { values } = parseArgs({
  options: {
    model: { type: 'string' },
    mixture: { type: 'string', default: 'test/fixtures/audio/mixture-1s.wav' },
    reference: { type: 'string', default: 'test/fixtures/audio/reference-3s.wav' },
    out: { type: 'string' },
    screenshot: { type: 'string' },
  },
});

function fail(message) {
  throw new Error(message);
}

function check(condition, cause, message) {
  if (!condition) fail(`CAUSE=${cause} — ${message}`);
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function repoPath(path) {
  const rel = relative(REPO_ROOT, resolve(path));
  return rel.startsWith('..') ? resolve(path) : rel.split('\\').join('/');
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

if (!values.model) fail('CAUSE=browser-args — --model is required');
if (!values.out) fail('CAUSE=browser-args — --out is required');
if (!values.screenshot) fail('CAUSE=browser-args — --screenshot is required');

const modelDir = resolve(values.model);
const mixturePath = resolve(values.mixture);
const referencePath = resolve(values.reference);
const outPath = resolve(values.out);
const screenshotPath = resolve(values.screenshot);
const modelOnnxPath = join(modelDir, 'model.onnx');
const metadataPath = join(modelDir, 'metadata.json');

for (const [label, path] of [
  ['model.onnx', modelOnnxPath],
  ['metadata.json', metadataPath],
  ['mixture', mixturePath],
  ['reference', referencePath],
]) {
  check(existsSync(path), 'browser-input-missing', `${label} not found at ${path}`);
}

// ── model identity, measured in Node ───────────────────────────────────────
const modelBytes = await readFile(modelOnnxPath);
const modelSha256 = sha256(modelBytes);
const metadata = await readJson(metadataPath);
check(
  metadata.onnxSha256 === modelSha256,
  'browser-model-mismatch',
  `metadata.onnxSha256=${metadata.onnxSha256} != model.onnx sha256=${modelSha256}`,
);

// ── static server: page + generated web module + onnxruntime-web assets ────
const esbuild = await import('esbuild').catch((cause) => {
  throw new Error(`CAUSE=browser-esbuild-missing — cannot build src/index.web.ts: ${String(cause)}`);
});
const built = await esbuild.build({
  entryPoints: [join(REPO_ROOT, 'src', 'index.web.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  external: ['onnxruntime-web'],
  write: false,
  logLevel: 'silent',
});
const webBundle = Buffer.from(built.outputFiles[0].contents);

function safeJoin(root, requestPath) {
  const decoded = decodeURIComponent(requestPath);
  const full = resolve(root, `.${decoded.startsWith('/') ? decoded : `/${decoded}`}`);
  const rootWithSep = root.endsWith('/') ? root : `${root}/`;
  return full === root || full.startsWith(rootWithSep) ? full : null;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    let file = null;
    if (url.pathname === '/vendor/wesep-web.js') {
      res.writeHead(200, {
        'content-type': MIME['.js'],
        'cache-control': 'no-store',
      });
      res.end(webBundle);
      return;
    }
    if (url.pathname === '/vendor/ort/ort.bundle.min.mjs') {
      file = join(ORT_DIST, 'ort.bundle.min.mjs');
    } else if (url.pathname.startsWith('/vendor/ort/')) {
      file = safeJoin(ORT_DIST, url.pathname.slice('/vendor/ort'.length));
    } else {
      file = safeJoin(DEMO_ROOT, url.pathname === '/' ? '/index.html' : url.pathname);
    }
    check(file !== null, 'browser-server-path', `refused path traversal for ${url.pathname}`);
    const bytes = await readFile(file);
    res.writeHead(200, {
      'content-type': MIME[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(bytes);
  } catch (error) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`not found: ${error instanceof Error ? error.message : String(error)}`);
  }
});

await new Promise((done) => server.listen(0, '127.0.0.1', done));
const port = server.address().port;
const base = `http://127.0.0.1:${port}/`;

// ── browser drive ──────────────────────────────────────────────────────────
const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = await import('playwright-core');
} catch (cause) {
  server.close();
  throw new Error(
    `CAUSE=browser-playwright-missing — install the devDependency (npm install) so "playwright-core" resolves: ${String(cause)}`,
  );
}
const playwrightVersion = require('playwright-core/package.json').version;

const requests = [];
const pageErrors = [];
const startedAt = new Date().toISOString();
const startedMs = Date.now();
let browser;
let downloadDir;
let report = null;

await rm(outPath, { force: true }).catch(() => undefined);
await rm(screenshotPath, { force: true }).catch(() => undefined);

try {
  browser = await playwright.chromium.launch({
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required', '--disable-dev-shm-usage'],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 960 } });
  const page = await context.newPage();
  page.on('request', (request) => {
    const url = request.url();
    // Only real network requests are recorded (browser-internal blob:/data:
    // URLs are not network activity). Same-origin requests are recorded as
    // paths; anything foreign keeps its full URL so a network leak is visible
    // to the evidence check.
    if (!/^https?:/i.test(url)) return;
    requests.push(url.startsWith(base) ? `/${url.slice(base.length)}` : url);
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') pageErrors.push(`console: ${message.text()}`);
  });

  await page.goto(base, { waitUntil: 'load', timeout: 30_000 });
  const pageLoaded = await page.evaluate(() => document.readyState === 'complete');
  check(pageLoaded, 'browser-page-not-loaded', `document.readyState at ${base} was not complete`);

  // Wait for the module to evaluate (it publishes window.__wesepDemo).
  await page
    .waitForFunction(() => globalThis.__wesepDemo !== undefined, null, { timeout: 30_000, polling: 100 })
    .catch(() => {
      throw new Error(
        `CAUSE=browser-module-not-loaded — window.__wesepDemo never appeared; page errors: ${
          pageErrors.join(' | ') || '<none>'
        }`,
      );
    });

  await page.setInputFiles('#model', modelOnnxPath);
  await page.setInputFiles('#metadata', metadataPath);
  await page.setInputFiles('#mixture', mixturePath);
  await page.setInputFiles('#reference', referencePath);
  await page.click('#extract-button');

  await page
    .waitForFunction(
      () => {
        const state = globalThis.__wesepDemo?.state;
        return state === 'done' || state === 'error';
      },
      null,
      { timeout: INFERENCE_TIMEOUT_MS, polling: 250 },
    )
    .catch(() => {
      throw new Error(
        `CAUSE=browser-demo-timeout — inference did not finish within ${INFERENCE_TIMEOUT_MS} ms; page errors: ${
          pageErrors.join(' | ') || '<none>'
        }`,
      );
    });

  const pageState = await page.evaluate(() => globalThis.__wesepDemo);
  if (pageState.state === 'error') {
    throw new Error(
      `CAUSE=browser-demo-error — ${pageState.error?.code ?? 'UNKNOWN'}: ${pageState.error?.message ?? '<no message>'}`,
    );
  }
  const result = pageState.result;
  check(result && Number.isInteger(result.outputFrames), 'browser-demo-result', 'page published no result');
  check(
    result.modelSource === 'user-file',
    'browser-demo-model-source',
    `page result modelSource=${String(result.modelSource)}, expected user-file`,
  );
  check(result.outputFrames > 0, 'browser-demo-output-empty', `outputFrames=${result.outputFrames}`);
  check(
    result.modelSha256 === modelSha256,
    'browser-model-hash-mismatch',
    `page model SHA-256=${result.modelSha256} != node sha256=${modelSha256}`,
  );
  check(
    String(result.runtime ?? '').includes('onnxruntime-web'),
    'browser-runtime',
    `runtime=${result.runtime}`,
  );

  // ── play the target through the page's <audio> ──────────────────────────
  const playback = await page.evaluate(async () => {
    const audio = document.querySelector('#player');
    let error = null;
    try {
      await Promise.race([
        audio.play(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('play() did not settle in 10 s')), 10_000)),
      ]);
    } catch (cause) {
      error = String(cause);
    }
    await new Promise((done) => setTimeout(done, 400));
    return {
      played: audio.paused === false,
      paused: audio.paused,
      currentTime: audio.currentTime,
      duration: Number.isFinite(audio.duration) ? audio.duration : null,
      readyState: audio.readyState,
      error,
    };
  });
  check(playback.error === null, 'browser-playback-failed', `audio.play() failed: ${playback.error}`);
  check(playback.played, 'browser-playback-not-started', `audio.paused=${playback.paused}`);
  check(playback.readyState >= 1, 'browser-playback-not-ready', `readyState=${playback.readyState}`);

  // ── download the target through the page's <a download> ─────────────────
  downloadDir = await mkdtemp(join(tmpdir(), 'wesep-browser-download-'));
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30_000 }),
    page.click('#download'),
  ]);
  const suggestedFilename = download.suggestedFilename();
  check(
    suggestedFilename === 'target.wav',
    'browser-download-name',
    `suggested filename=${suggestedFilename}`,
  );
  const downloadedPath = join(downloadDir, 'target.wav');
  await download.saveAs(downloadedPath);
  const downloadedBytes = await readFile(downloadedPath);
  const downloadedWav = decodeWav(new Uint8Array(downloadedBytes), { label: 'downloaded-target' });
  check(
    downloadedWav.samples.length === result.outputFrames,
    'browser-download-frames',
    `downloaded frames=${downloadedWav.samples.length} != outputFrames=${result.outputFrames}`,
  );
  check(
    downloadedWav.sampleRate === WESEP_SAMPLE_RATE && downloadedWav.channels === 1,
    'browser-download-format',
    `downloaded ${downloadedWav.sampleRate} Hz × ${downloadedWav.channels} channels`,
  );
  const outputWavSha256 = sha256(new Uint8Array(downloadedBytes));
  check(
    outputWavSha256 === result.outputSha256,
    'browser-download-sha',
    `downloaded sha256=${outputWavSha256} != page outputSha256=${result.outputSha256}`,
  );

  // ── full-page screenshot with the result visible ────────────────────────
  await mkdir(dirname(screenshotPath), { recursive: true });
  await page.screenshot({ path: screenshotPath, fullPage: true });
  const screenshot = await stat(screenshotPath);
  check(screenshot.size > 0, 'browser-screenshot-empty', `screenshot is 0 bytes: ${screenshotPath}`);

  const externalRequests = requests.filter((entry) => /^https?:\/\//i.test(entry));
  check(
    externalRequests.length === 0,
    'browser-demo-network',
    `external requests observed: ${externalRequests.join(', ')}`,
  );

  report = {
    schemaVersion: 1,
    task: TASK,
    measuredAt: new Date().toISOString(),
    startedAt,
    durationMs: Date.now() - startedMs,
    exitCode: 0,
    pageLoaded: true,
    modelSource: 'user-file',
    modelSha256,
    modelFamily: metadata.family,
    modelRevision: metadata.sourceRevision,
    modelOnnxBytes: modelBytes.byteLength,
    metadataSha256: sha256(await readFile(metadataPath)),
    runtime: result.runtime,
    runtimeVersion: result.runtimeVersion,
    runtimeBinding: 'wesep-js/web',
    threads: result.threads,
    memory: result.memory,
    headless: true,
    browserName: browser.browserType().name(),
    browserVersion: browser.version(),
    playwrightVersion,
    mixture: { path: repoPath(mixturePath), frames: result.mixtureFrames },
    reference: { path: repoPath(referencePath), frames: result.referenceFrames },
    outputFrames: result.outputFrames,
    outputBytes: result.outputBytes,
    outputSha256: result.outputSha256,
    outputSampleRate: result.outputSampleRate,
    outputChannels: result.outputChannels,
    outputDurationSeconds: result.outputFrames / WESEP_SAMPLE_RATE,
    elapsedMs: result.elapsedMs,
    sessionsCreated: result.sessionsCreated,
    playback,
    download: {
      suggestedFilename,
      downloadAttribute: await page.getAttribute('#download', 'download'),
      hrefScheme: (await page.getAttribute('#download', 'href') ?? '').split(':')[0],
      bytes: downloadedBytes.byteLength,
      frames: downloadedWav.samples.length,
      sampleRate: downloadedWav.sampleRate,
      channels: downloadedWav.channels,
      sha256: outputWavSha256,
    },
    requests,
    externalRequests,
    screenshot: repoPath(screenshotPath),
    screenshotBytes: screenshot.size,
    pageErrors,
    command:
      `node tools/evidence/run-browser-demo.mjs --model "$WESEP_MODEL_DIR" ` +
      `--out ${repoPath(outPath)} --screenshot ${repoPath(screenshotPath)}`,
    howToReproduce: [
      'WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa',
      'node tools/evidence/run-browser-demo.mjs --model "$WESEP_MODEL_DIR" \\',
      `  --out ${repoPath(outPath)} \\`,
      `  --screenshot ${repoPath(screenshotPath)}`,
    ],
  };

  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `run-browser-demo: ok pageLoaded=true modelSource=user-file outputFrames=${report.outputFrames} ` +
      `outputSha256=${report.outputSha256.slice(0, 12)}… runtime=${report.runtime} ` +
      `threads=${report.threads} browser=${report.browserName}@${report.browserVersion} ` +
      `playwright=${report.playwrightVersion} requests=${report.requests.length} ` +
      `externalRequests=${report.externalRequests.length} screenshot=${report.screenshot}`,
  );
} catch (error) {
  console.error(`run-browser-demo: FAILED\n${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
  process.exitCode = 1;
} finally {
  if (browser !== undefined) await browser.close().catch(() => undefined);
  server.close();
  if (downloadDir !== undefined) await rm(downloadDir, { recursive: true, force: true }).catch(() => undefined);
}

if (report === null && process.exitCode === undefined) {
  process.exitCode = 1;
}
