/**
 * Static contract for the pure-browser demo (`demo/browser/`) and its headless
 * evidence runner — task `wesep-demo-web-browser`, GOAL-006 AC-012.
 *
 * These are page/source assertions only: no browser is launched here (the real
 * in-browser WASM inference is measured by
 * `tools/evidence/run-browser-demo.mjs`, whose report is the AC-012 evidence).
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const read = (path: string): string => readFileSync(new URL(path, `file://${repoRoot}`), 'utf8');

const html = read('demo/browser/index.html');
const app = read('demo/browser/app.js');
const runner = read('tools/evidence/run-browser-demo.mjs');
const readme = read('demo/browser/README.md');

test('browser-demo page: file inputs, audio player, download link', () => {
  const fileInputs = html.match(/<input[^>]*type="file"/g) ?? [];
  assert.equal(fileInputs.length, 4, 'index.html must expose four file inputs (model, metadata, mixture, reference)');
  for (const id of ['id="model"', 'id="metadata"', 'id="mixture"', 'id="reference"']) {
    assert.ok(html.includes(id), `index.html is missing ${id}`);
  }
  assert.ok(html.includes('<audio'), 'index.html must contain an <audio> element');
  assert.match(html, /id="player"[^>]*controls/, '<audio> (#player) must be a controllable player');
  assert.ok(html.includes('download="target.wav"'), 'index.html must offer a download link for target.wav');
  assert.ok(html.includes('id="extract-button"'), 'index.html must expose the Extract button');
});

test('browser-demo page: no external resources, same-origin import map only', () => {
  for (const [name, source] of [
    ['index.html', html],
    ['app.js', app],
  ] as const) {
    assert.doesNotMatch(source, /https?:\/\//, `${name} must not contain an external URL`);
    assert.doesNotMatch(source, /\/\/(cdn|unpkg|jsdelivr|esm\.sh)\b/i, `${name} must not load a CDN`);
  }
  assert.ok(html.includes('type="importmap"'), 'index.html needs an import map for bare specifiers');
  assert.ok(html.includes('"wesep-js/web"'), 'import map must resolve the wesep-js/web subpath');
  assert.ok(html.includes('"onnxruntime-web"'), 'import map must resolve onnxruntime-web');
  assert.match(html, /"wesep-js\/web"\s*:\s*"\.\/vendor\/wesep-web\.js"/, 'wesep-js/web must map to a same-origin module');
});

test('browser-demo app: uses the browser entry point and verifies the selected model', () => {
  assert.match(app, /from 'wesep-js\/web'/, 'app.js must import the wesep-js/web subpath');
  for (const symbol of ['createWebRuntime', 'decodeWav', 'encodeWav', 'validateAudio']) {
    assert.ok(app.includes(symbol), `app.js must use ${symbol} from wesep-js/web`);
  }
  assert.match(app, /subtle\.digest\(\s*'SHA-256'/, 'app.js must hash the selected model.onnx with WebCrypto');
  assert.match(app, /metadata\.onnxSha256|metadata\?\.onnxSha256/, 'app.js must compare against metadata.onnxSha256');
  assert.ok(app.includes('modelSha256'), 'app.js must report the model SHA-256');
  assert.ok(app.includes('crossOriginIsolated'), 'app.js must report the WASM thread/isolation reality');
  assert.ok(app.includes('jsHeapSizeLimit'), 'app.js must report the browser memory limit');
  assert.ok(app.includes('modelSource'), 'app.js result/status must expose that the model is user-supplied');
  assert.ok(app.includes('download = \'target.wav\''), 'app.js must name the download target.wav');
});

test('browser-demo evidence runner: headless Playwright + required report fields', () => {
  assert.ok(runner.includes('playwright-core'), 'runner must drive Playwright');
  assert.ok(runner.includes('headless: true'), 'runner must launch headless');
  assert.ok(runner.includes('setInputFiles'), 'runner must inject the model/audio through file inputs');
  for (const field of [
    'pageLoaded',
    'modelSource',
    'outputFrames',
    'requests',
    'screenshot',
    'browserName',
    'playwrightVersion',
  ]) {
    assert.ok(runner.includes(field), `evidence report must record ${field}`);
  }
  assert.ok(runner.includes("modelSource: 'user-file'"), 'evidence must state the model came from the user file input');
  assert.ok(runner.includes('externalRequests'), 'runner must separate external requests for the no-network check');
  assert.ok(runner.includes('evidence/demo/browser-run.json') || runner.includes('--out'), 'runner must write the JSON report');
});

test('browser-demo evidence runner: two-run reproducibility (GOAL-006 AC-015)', () => {
  // The runner must run the page more than once, save each run's WAV under a
  // deterministic name, and fail closed when the saved audio differs by more
  // than the pre-registered threshold read from disk.
  for (const marker of [
    "--runs",
    "--output-dir",
    "browser-output.wav",
    "browser-output-rerun.wav",
    "rerunWav",
    "outputWavSha256",
    "runAt",
    "maxAbsDiff",
    "parity-criteria.json",
    "browser-output-not-reproducible",
  ]) {
    assert.ok(runner.includes(marker), `runner must support ${marker}`);
  }
  assert.match(
    runner,
    /runs\s*\.\s*push\(/,
    'runner must append one entry per run to the runs[] report array',
  );
});

test('browser-demo README documents the reproducible evidence command', () => {
  assert.ok(readme.includes('tools/evidence/run-browser-demo.mjs'), 'README must name the evidence runner');
  assert.ok(readme.includes('--screenshot'), 'README must show the screenshot argument');
  assert.ok(readme.includes('WESEP_MODEL_DIR'), 'README must show how to point at a local model package');
  assert.ok(readme.includes('threads=1'), 'README must be honest about the single-thread WASM default');
});
