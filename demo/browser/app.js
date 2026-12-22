/**
 * Pure-browser WeSep demo — plain ES module, no bundler and no network.
 *
 * Everything (model bytes, metadata, mixture, reference) comes from
 * `<input type="file">`; inference runs in `onnxruntime-web` (WASM) through the
 * `wesep-js/web` subpath. Nothing is uploaded and no model is downloaded. The
 * only network activity of this page is fetching its own same-origin module,
 * WASM and this script (see `tools/evidence/run-browser-demo.mjs`).
 *
 * Errors are shown with the stable code from docs/PLAN.md §5; a failure never
 * plays or offers the mixture as a result.
 */

import {
  WESEP_SAMPLE_RATE,
  createWebRuntime,
  decodeWav,
  encodeWav,
  validateAudio,
  InferenceError,
  InputTooLongError,
  InvalidAudioError,
  ModelIntegrityError,
  ReferenceLengthError,
  UnsupportedModelError,
} from 'wesep-js/web';

const SUPPORTED_FAMILY = 'wesep-bsrnn-ecapa';
/** One WASM thread: >1 needs cross-origin isolation, which a static file server cannot promise. */
const THREADS = 1;
const SHA256_HEX = /^[0-9a-f]{64}$/;

const modelStatus = document.querySelector('#model-status');
const modelShaLine = document.querySelector('#model-sha256');
const modelIdentity = document.querySelector('#model-identity');
const threadsLine = document.querySelector('#threads');
const memoryLine = document.querySelector('#memory');
const form = document.querySelector('#extract-form');
const modelInput = document.querySelector('#model');
const metadataInput = document.querySelector('#metadata');
const mixtureInput = document.querySelector('#mixture');
const referenceInput = document.querySelector('#reference');
const button = document.querySelector('#extract-button');
const statusLine = document.querySelector('#status');
const result = document.querySelector('#result');
const player = document.querySelector('#player');
const download = document.querySelector('#download');
const resultMeta = document.querySelector('#result-meta');
const errorBox = document.querySelector('#error');

/** Machine-readable state for the headless evidence runner. */
const demoState = { state: 'idle', result: null, error: null };
globalThis.__wesepDemo = demoState;

let objectUrl = null;
let cachedModel = null;

function memoryInfo() {
  const perf = globalThis.performance;
  const heap = perf && perf.memory ? perf.memory.jsHeapSizeLimit : undefined;
  return {
    deviceMemoryGb: typeof navigator.deviceMemory === 'number' ? navigator.deviceMemory : null,
    jsHeapSizeLimitBytes: typeof heap === 'number' ? heap : null,
    hardwareConcurrency: typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : null,
    crossOriginIsolated: globalThis.crossOriginIsolated === true,
  };
}

const memory = memoryInfo();

function showThreadsAndMemory() {
  threadsLine.textContent =
    `${THREADS}（WASM；crossOriginIsolated=${memory.crossOriginIsolated}，` +
    `硬件并发=${memory.hardwareConcurrency ?? '未知'}）`;
  const heap =
    memory.jsHeapSizeLimitBytes === null
      ? 'JS heap 上限未知'
      : `JS heap 上限 ${(memory.jsHeapSizeLimitBytes / 1024 / 1024).toFixed(0)} MiB`;
  memoryLine.textContent = `${heap} · deviceMemory=${memory.deviceMemoryGb ?? '未知'} GiB`;
}

function clearError() {
  errorBox.textContent = '';
  errorBox.hidden = true;
  demoState.error = null;
}

function showError(error) {
  const code = typeof error?.code === 'string' ? error.code : 'UNKNOWN';
  const message = error instanceof Error ? error.message : String(error);
  errorBox.textContent = `${code}: ${message}`;
  errorBox.hidden = false;
  demoState.state = 'error';
  demoState.error = { code, message };
}

function toHex(buffer) {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(bytes) {
  if (!globalThis.crypto?.subtle) {
    throw new ModelIntegrityError('WebCrypto is unavailable in this browser context; cannot verify model.onnx');
  }
  return toHex(await globalThis.crypto.subtle.digest('SHA-256', bytes));
}

function parseMetadata(text) {
  let metadata;
  try {
    metadata = JSON.parse(text);
  } catch (cause) {
    throw new ModelIntegrityError(`metadata.json is not valid JSON: ${String(cause)}`, { cause });
  }
  const fail = (field) => {
    throw new ModelIntegrityError(`metadata.json is missing or has an invalid ${field}`);
  };
  for (const field of ['family', 'sourceRevision', 'onnxSha256', 'outputName']) {
    if (typeof metadata[field] !== 'string' || metadata[field].length === 0) fail(field);
  }
  if (!Number.isInteger(metadata.opset)) fail('opset');
  if (!Number.isInteger(metadata.sampleRate)) fail('sampleRate');
  if (!Number.isInteger(metadata.channels)) fail('channels');
  if (!Number.isInteger(metadata.referenceMinSeconds)) fail('referenceMinSeconds');
  if (!Number.isInteger(metadata.referenceMaxSeconds)) fail('referenceMaxSeconds');
  if (!Number.isInteger(metadata.maxInputSeconds)) fail('maxInputSeconds');
  if (
    metadata.inputNames === null ||
    typeof metadata.inputNames !== 'object' ||
    typeof metadata.inputNames.mixture !== 'string' ||
    typeof metadata.inputNames.reference !== 'string'
  ) {
    fail('inputNames');
  }
  if (!SHA256_HEX.test(metadata.onnxSha256)) fail('onnxSha256');
  if (metadata.family !== SUPPORTED_FAMILY) {
    throw new UnsupportedModelError(
      `unsupported model family ${JSON.stringify(metadata.family)}; supported: ${SUPPORTED_FAMILY}`,
    );
  }
  if (metadata.sampleRate !== WESEP_SAMPLE_RATE || metadata.channels !== 1) {
    throw new UnsupportedModelError(
      `model expects ${metadata.sampleRate} Hz × ${metadata.channels} channels; WeSep requires ${WESEP_SAMPLE_RATE} Hz mono`,
    );
  }
  return metadata;
}

async function readModel() {
  const file = modelInput.files?.[0];
  const metadataFile = metadataInput.files?.[0];
  if (!file || !metadataFile) {
    throw new ModelIntegrityError('请选择 model.onnx 与 metadata.json 两个模型文件。');
  }
  if (cachedModel && cachedModel.file === file && cachedModel.metadataFile === metadataFile) {
    return cachedModel;
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength === 0) {
    throw new ModelIntegrityError(`model.onnx is empty (${file.name})`);
  }
  const metadata = parseMetadata(await metadataFile.text());
  const actual = await sha256Hex(bytes);
  if (actual !== metadata.onnxSha256) {
    throw new ModelIntegrityError(
      `model.onnx SHA-256 ${actual} does not match metadata.onnxSha256 ${metadata.onnxSha256}`,
      { details: { actual, expected: metadata.onnxSha256 } },
    );
  }
  cachedModel = { file, metadataFile, bytes, metadata, sha256: actual };
  return cachedModel;
}

async function readWav(input, label) {
  const file = input.files?.[0];
  if (!file) {
    throw new InvalidAudioError(`请选择 ${label} WAV 文件。`, { details: { label } });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const decoded = decodeWav(bytes, { label });
  return validateAudio(decoded.samples, { label });
}

function checkLengths(metadata, mixture, reference) {
  const mixtureSeconds = mixture.length / WESEP_SAMPLE_RATE;
  if (mixtureSeconds > metadata.maxInputSeconds) {
    throw new InputTooLongError(
      `mixture is ${mixtureSeconds.toFixed(2)} s; the model accepts at most ${metadata.maxInputSeconds} s (never truncated)`,
      { details: { mixtureSeconds, maxInputSeconds: metadata.maxInputSeconds } },
    );
  }
  const referenceSeconds = reference.length / WESEP_SAMPLE_RATE;
  if (metadata.referenceRequired !== false) {
    if (referenceSeconds < metadata.referenceMinSeconds || referenceSeconds > metadata.referenceMaxSeconds) {
      throw new ReferenceLengthError(
        `reference is ${referenceSeconds.toFixed(2)} s; the model requires ` +
          `${metadata.referenceMinSeconds}–${metadata.referenceMaxSeconds} s`,
        {
          details: {
            referenceSeconds,
            referenceMinSeconds: metadata.referenceMinSeconds,
            referenceMaxSeconds: metadata.referenceMaxSeconds,
          },
        },
      );
    }
  }
}

function showModel(metadata, sha256) {
  modelStatus.textContent = '已验证（本地文件，未下载）';
  modelShaLine.textContent = sha256;
  modelIdentity.textContent = `${metadata.family} @ ${metadata.sourceRevision} · opset ${metadata.opset}`;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearError();
  result.hidden = true;
  player.removeAttribute('src');
  download.removeAttribute('href');
  demoState.result = null;
  if (objectUrl !== null) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }

  button.disabled = true;
  statusLine.textContent = '校验模型与音频…';
  const startedAt = performance.now();
  try {
    const model = await readModel();
    showModel(model.metadata, model.sha256);
    const mixture = await readWav(mixtureInput, 'mixture');
    const reference = await readWav(referenceInput, 'reference');
    checkLengths(model.metadata, mixture, reference);

    statusLine.textContent = `推理中…（WASM 单线程；首次加载 ${(model.bytes.byteLength / 1024 / 1024).toFixed(0)} MiB 模型）`;
    const runtime = createWebRuntime({
      loadModelBytes: () => model.bytes,
      numThreads: THREADS,
      wasmPaths: new URL('./vendor/ort/', import.meta.url).href,
    });
    const output = await runtime.run({
      mixture,
      reference,
      sampleRate: WESEP_SAMPLE_RATE,
      metadata: model.metadata,
      threads: THREADS,
      modelPath: 'user-file:model.onnx',
      revision: model.metadata.sourceRevision,
    });
    const target = validateAudio(output.audio, { label: 'target' });
    if (target.length !== mixture.length) {
      throw new InferenceError(
        `runtime returned ${target.length} frames for a ${mixture.length}-frame mixture`,
        { details: { outputFrames: target.length, mixtureFrames: mixture.length } },
      );
    }

    const wav = encodeWav(target, { label: 'target' });
    const blob = new Blob([wav], { type: 'audio/wav' });
    objectUrl = URL.createObjectURL(blob);
    player.src = objectUrl;
    download.href = objectUrl;
    download.download = 'target.wav';
    result.hidden = false;
    const elapsedMs = Math.round(performance.now() - startedAt);
    const outputSha256 = await sha256Hex(wav);
    const outputFrames = target.length;
    const outputBytes = wav.byteLength;
    resultMeta.textContent =
      `${outputFrames} frames · ${(outputBytes / 1024).toFixed(1)} KiB · ${elapsedMs} ms · ` +
      `runtime ${runtime.version ?? 'unknown'} · output sha256 ${outputSha256.slice(0, 12)}…`;
    statusLine.textContent = '完成';
    demoState.state = 'done';
    demoState.result = {
      modelSource: 'user-file',
      outputFrames,
      outputBytes,
      outputSha256,
      outputSampleRate: WESEP_SAMPLE_RATE,
      outputChannels: 1,
      elapsedMs,
      modelSha256: model.sha256,
      modelFamily: model.metadata.family,
      modelRevision: model.metadata.sourceRevision,
      runtime: `onnxruntime-web@${runtime.version ?? 'unknown'}`,
      runtimeVersion: runtime.version ?? null,
      threads: THREADS,
      sessionsCreated: runtime.sessionsCreated,
      mixtureFrames: mixture.length,
      referenceFrames: reference.length,
      memory,
    };
  } catch (error) {
    showError(error);
    statusLine.textContent = '失败';
  } finally {
    button.disabled = false;
  }
});

showThreadsAndMemory();
