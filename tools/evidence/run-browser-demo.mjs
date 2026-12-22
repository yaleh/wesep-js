#!/usr/bin/env node
/**
 * Headless-browser evidence for the pure-static demo (tasks
 * `wesep-demo-web-browser` / GOAL-006 AC-012 and
 * `wesep-browser-playback-evidence` / GOAL-006 AC-015).
 *
 * Usage (repo root):
 *   WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa
 *   node tools/evidence/run-browser-demo.mjs \
 *     --model "$WESEP_MODEL_DIR" \
 *     --runs 2 \
 *     --out evidence/demo/browser-run.json \
 *     --output-dir evidence/demo
 *
 * What it actually does (no mocked browser, no canned JSON):
 *
 *   1. reads model.onnx + metadata.json from --model and re-hashes the ONNX
 *      bytes in Node; metadata.onnxSha256 must match;
 *   2. builds `src/index.web.ts` into one same-origin ES module with esbuild
 *      (`onnxruntime-web` stays external, resolved by the page's import map),
 *      and serves `node_modules/onnxruntime-web/dist` as `./vendor/ort/`;
 *   3. starts a 127.0.0.1-only static server for `demo/browser/` and drives the
 *      real page in headless Chromium through Playwright, `--runs` times in
 *      fresh browser pages:
 *        - injects model.onnx, metadata.json, mixture WAV, reference WAV
 *          through the page's file inputs (`modelSource = "user-file"`);
 *        - clicks Extract and waits for the in-browser WASM inference;
 *        - plays the produced WAV through `<audio>` and downloads it through
 *          the page's `<a download>` link into `--output-dir`
 *          (`browser-output.wav`, `browser-output-rerun.wav`, …), decoding the
 *          saved bytes again in Node;
 *        - records every request (same-origin as paths, foreign as full URLs)
 *          and takes a full-page screenshot of the last run.
 *   4. decodes the saved WAVs from disk and checks the runs are reproducible:
 *      the pre-registered `thresholds.maxAbsDiff` from
 *      `evidence/parity/parity-criteria.json` bounds the per-sample difference.
 *
 * Any failed arm exits non-zero and writes no report claiming success. Every
 * reading in the report is measured in this run; the JSON never carries a
 * hand-computed diff — the goal criterion re-decodes the WAV files itself.
 */

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { decodeWav, WESEP_SAMPLE_RATE } from '../../src/audio.ts';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DEMO_ROOT = join(REPO_ROOT, 'demo', 'browser');
const ORT_DIST = join(REPO_ROOT, 'node_modules', 'onnxruntime-web', 'dist');
const PARITY_CRITERIA_PATH = join(REPO_ROOT, 'evidence', 'parity', 'parity-criteria.json');
const TASK = 'wesep-browser-playback-evidence';
const MAX_RUNS = 8;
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
    'output-dir': { type: 'string' },
    runs: { type: 'string', default: '1' },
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

const runsRequested = Number(values.runs);
check(
  Number.isInteger(runsRequested) && runsRequested >= 1 && runsRequested <= MAX_RUNS,
  'browser-args',
  `--runs must be an integer between 1 and ${MAX_RUNS}, got ${String(values.runs)}`,
);

const modelDir = resolve(values.model);
const mixturePath = resolve(values.mixture);
const referencePath = resolve(values.reference);
const outPath = resolve(values.out);
const outputDir = values['output-dir'] ? resolve(values['output-dir']) : dirname(outPath);
const screenshotPath = values.screenshot ? resolve(values.screenshot) : join(outputDir, 'browser-demo.png');
const modelOnnxPath = join(modelDir, 'model.onnx');
const metadataPath = join(modelDir, 'metadata.json');

/** Deterministic per-run WAV name: run 0 is the primary, run 1 the rerun. */
function outputWavPath(index) {
  if (index === 0) return join(outputDir, 'browser-output.wav');
  if (index === 1) return join(outputDir, 'browser-output-rerun.wav');
  return join(outputDir, `browser-output-run${index + 1}.wav`);
}

for (const [label, path] of [
  ['model.onnx', modelOnnxPath],
  ['metadata.json', metadataPath],
  ['mixture', mixturePath],
  ['reference', referencePath],
]) {
  check(existsSync(path), 'browser-input-missing', `${label} not found at ${path}`);
}

const parityCriteria = await readJson(PARITY_CRITERIA_PATH);
const maxAbsDiffThreshold = parityCriteria?.thresholds?.maxAbsDiff;
check(
  typeof maxAbsDiffThreshold === 'number' && maxAbsDiffThreshold > 0,
  'browser-parity-threshold',
  `parity-criteria.thresholds.maxAbsDiff must be a positive number, got ${String(maxAbsDiffThreshold)}`,
);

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

const runs = [];
const allRequests = [];
const pageErrors = [];
const startedAt = new Date().toISOString();
const startedMs = Date.now();
let browser;
let screenshotBytes = null;
let report = null;

await mkdir(outputDir, { recursive: true });
await rm(outPath, { force: true }).catch(() => undefined);
await rm(screenshotPath, { force: true }).catch(() => undefined);
for (let index = 0; index < MAX_RUNS; index += 1) {
  await rm(outputWavPath(index), { force: true }).catch(() => undefined);
}

try {
  browser = await playwright.chromium.launch({
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required', '--disable-dev-shm-usage'],
  });

  for (let index = 0; index < runsRequested; index += 1) {
    const runAt = new Date().toISOString();
    const runStartedMs = Date.now();
    const requests = [];
    const context = await browser.newContext({ viewport: { width: 1280, height: 960 } });
    try {
      const page = await context.newPage();
      page.on('request', (request) => {
        const url = request.url();
        // Only real network requests are recorded (browser-internal blob:/data:
        // URLs are not network activity). Same-origin requests are recorded as
        // paths; anything foreign keeps its full URL so a network leak is
        // visible to the evidence check.
        if (!/^https?:/i.test(url)) return;
        const entry = url.startsWith(base) ? `/${url.slice(base.length)}` : url;
        requests.push(entry);
        allRequests.push(entry);
      });
      page.on('pageerror', (error) => {
        pageErrors.push(error.message);
      });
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

      // ── play the target through the page's <audio> ────────────────────────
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

      // ── download the target through the page's <a download> ───────────────
      const targetPath = outputWavPath(index);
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
      await mkdir(dirname(targetPath), { recursive: true });
      await download.saveAs(targetPath);
      const downloadedBytes = await readFile(targetPath);
      const downloadedWav = decodeWav(new Uint8Array(downloadedBytes), { label: `downloaded-target-run${index + 1}` });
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

      // ── full-page screenshot with the result visible (last run only) ──────
      if (index === runsRequested - 1) {
        await mkdir(dirname(screenshotPath), { recursive: true });
        await page.screenshot({ path: screenshotPath, fullPage: true });
        const screenshot = await stat(screenshotPath);
        check(screenshot.size > 0, 'browser-screenshot-empty', `screenshot is 0 bytes: ${screenshotPath}`);
        screenshotBytes = screenshot.size;
      }

      const externalRequests = requests.filter((entry) => /^https?:\/\//i.test(entry));
      check(
        externalRequests.length === 0,
        'browser-demo-network',
        `external requests observed in run ${index + 1}: ${externalRequests.join(', ')}`,
      );

      runs.push({
        index,
        runAt,
        exitCode: 0,
        outputWav: repoPath(targetPath),
        outputFrames: result.outputFrames,
        outputBytes: downloadedBytes.byteLength,
        outputWavSha256,
        outputSampleRate: downloadedWav.sampleRate,
        outputChannels: downloadedWav.channels,
        elapsedMs: result.elapsedMs,
        runDurationMs: Date.now() - runStartedMs,
        sessionsCreated: result.sessionsCreated,
        runtime: result.runtime,
        runtimeVersion: result.runtimeVersion,
        threads: result.threads,
        memory: result.memory,
        mixtureFrames: result.mixtureFrames,
        referenceFrames: result.referenceFrames,
        playback,
        download: {
          suggestedFilename,
          downloadAttribute: await page.getAttribute('#download', 'download'),
          hrefScheme: (await page.getAttribute('#download', 'href') ?? '').split(':')[0],
        },
        requests,
        externalRequests,
      });
    } catch (error) {
      throw new Error(
        `run ${index + 1}/${runsRequested} failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
      );
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  // ── reproducibility: re-decode both saved WAVs from disk ─────────────────
  let reproducibility = null;
  if (runs.length >= 2) {
    const primaryWav = decodeWav(new Uint8Array(await readFile(resolve(runs[0].outputWav))), {
      label: 'browser-output',
    });
    const rerunWav = decodeWav(new Uint8Array(await readFile(resolve(runs[1].outputWav))), {
      label: 'browser-output-rerun',
    });
    check(
      primaryWav.samples.length === rerunWav.samples.length,
      'browser-output-rerun-frames',
      `run frames differ: ${primaryWav.samples.length} vs ${rerunWav.samples.length}`,
    );
    let maxAbsDiff = 0;
    for (let i = 0; i < primaryWav.samples.length; i += 1) {
      const diff = Math.abs(primaryWav.samples[i] - rerunWav.samples[i]);
      if (diff > maxAbsDiff) maxAbsDiff = diff;
    }
    check(
      maxAbsDiff <= maxAbsDiffThreshold,
      'browser-output-not-reproducible',
      `two runs differ by maxAbsDiff=${maxAbsDiff} > pre-registered ${maxAbsDiffThreshold}`,
    );
    reproducibility = {
      framesMatch: true,
      frames: primaryWav.samples.length,
      maxAbsDiff,
      threshold: maxAbsDiffThreshold,
      thresholdSource: repoPath(PARITY_CRITERIA_PATH),
    };
  }

  const primary = runs[0];
  const rerun = runs[1] ?? null;
  const externalRequests = allRequests.filter((entry) => /^https?:\/\//i.test(entry));

  report = {
    schemaVersion: 1,
    task: TASK,
    measuredAt: new Date().toISOString(),
    startedAt,
    durationMs: Date.now() - startedMs,
    exitCode: 0,
    runsRequested,
    pageLoaded: true,
    modelSource: 'user-file',
    modelSha256,
    modelFamily: metadata.family,
    modelRevision: metadata.sourceRevision,
    modelOnnxBytes: modelBytes.byteLength,
    metadataSha256: sha256(await readFile(metadataPath)),
    runtime: primary.runtime,
    runtimeVersion: primary.runtimeVersion,
    runtimeBinding: 'wesep-js/web',
    threads: primary.threads,
    memory: primary.memory,
    headless: true,
    browserName: browser.browserType().name(),
    browserVersion: browser.version(),
    playwrightVersion,
    mixture: { path: repoPath(mixturePath), frames: primary.mixtureFrames },
    reference: { path: repoPath(referencePath), frames: primary.referenceFrames },
    outputWav: primary.outputWav,
    rerunWav: rerun?.outputWav ?? null,
    outputFrames: primary.outputFrames,
    outputBytes: primary.outputBytes,
    outputSha256: primary.outputWavSha256,
    outputSampleRate: primary.outputSampleRate,
    outputChannels: primary.outputChannels,
    outputDurationSeconds: primary.outputFrames / WESEP_SAMPLE_RATE,
    elapsedMs: primary.elapsedMs,
    sessionsCreated: primary.sessionsCreated,
    playback: primary.playback,
    download: {
      suggestedFilename: primary.download.suggestedFilename,
      downloadAttribute: primary.download.downloadAttribute,
      hrefScheme: primary.download.hrefScheme,
      bytes: primary.outputBytes,
      frames: primary.outputFrames,
      sampleRate: primary.outputSampleRate,
      channels: primary.outputChannels,
      sha256: primary.outputWavSha256,
    },
    reproducibility,
    runs: runs.map((run) => ({
      index: run.index,
      runAt: run.runAt,
      exitCode: run.exitCode,
      outputWav: run.outputWav,
      outputFrames: run.outputFrames,
      outputBytes: run.outputBytes,
      outputWavSha256: run.outputWavSha256,
      outputSampleRate: run.outputSampleRate,
      outputChannels: run.outputChannels,
      elapsedMs: run.elapsedMs,
      runDurationMs: run.runDurationMs,
      sessionsCreated: run.sessionsCreated,
      runtime: run.runtime,
      runtimeVersion: run.runtimeVersion,
      playback: run.playback,
      requests: run.requests,
      externalRequests: run.externalRequests,
    })),
    requests: allRequests,
    externalRequests,
    screenshot: repoPath(screenshotPath),
    screenshotBytes,
    pageErrors,
    command:
      `node tools/evidence/run-browser-demo.mjs --model "$WESEP_MODEL_DIR" --runs ${runsRequested} ` +
      `--out ${repoPath(outPath)} --output-dir ${repoPath(outputDir)}`,
    howToReproduce: [
      'WESEP_MODEL_DIR=/abs/path/to/wesep-bsrnn-ecapa',
      'node tools/evidence/run-browser-demo.mjs --model "$WESEP_MODEL_DIR" \\',
      `  --runs ${runsRequested} --out ${repoPath(outPath)} \\`,
      `  --output-dir ${repoPath(outputDir)}`,
    ],
  };

  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `run-browser-demo: ok runs=${report.runs.length} pageLoaded=true modelSource=user-file ` +
      `outputFrames=${report.outputFrames} outputSha256=${report.outputSha256.slice(0, 12)}… ` +
      `maxAbsDiff=${reproducibility === null ? 'n/a' : reproducibility.maxAbsDiff} ` +
      `runtime=${report.runtime} threads=${report.threads} browser=${report.browserName}@${report.browserVersion} ` +
      `playwright=${report.playwrightVersion} requests=${report.requests.length} ` +
      `externalRequests=${report.externalRequests.length} screenshot=${report.screenshot}`,
  );
} catch (error) {
  console.error(`run-browser-demo: FAILED\n${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
  process.exitCode = 1;
} finally {
  if (browser !== undefined) await browser.close().catch(() => undefined);
  server.close();
}

if (report === null && process.exitCode === undefined) {
  process.exitCode = 1;
}
