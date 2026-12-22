#!/usr/bin/env node
/**
 * WeSep local Node web demo (docs/PLAN.md §11, GOAL-005).
 *
 * A dependency-free `node:http` server plus a static page that lets one local
 * user upload a mixture + reference WAV pair and play/download the extracted
 * target. It is a *sample consumer* of the library: no inference logic lives
 * here, `WeSepExtractor` does the work.
 *
 * Contract (fail-closed, docs/PLAN.md §5):
 *   GET  /api/info     -> model identity from `WeSepExtractor.info()`
 *   POST /api/extract  -> multipart/form-data (`mixture`, `reference`, both
 *                         16 kHz mono WAV) -> 200 `audio/wav` target
 *
 *   - binds only 127.0.0.1 by default; `--port 0` lets the kernel assign and the
 *     actual port is printed (never a guessed one);
 *   - upload cap is read from the model metadata (`maxInputSeconds`,
 *     `referenceMaxSeconds`); an over-long mixture is 413 `INPUT_TOO_LONG`
 *     (the library rejects, it never truncates);
 *   - every failure is a JSON body `{ ok: false, code, message }` with a 4xx/5xx
 *     status — an error never returns `audio/wav` and never returns the mixture
 *     as a fallback;
 *   - request bodies are written under a private temp directory and removed
 *     after the response; nothing is stored, no auth/profile endpoints exist,
 *     and no network access happens.
 *
 * Usage:
 *   node demo/web/server.mjs --model /abs/path/to/model-pkg [--port 0]
 *   node demo/web/server.mjs --model /abs/path/to/model-pkg --port 0 --self-check
 *   WESEP_MODEL_DIR=/abs/path/to/model-pkg node demo/web/server.mjs
 */

import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { decodeWav, encodeWav, WESEP_CHANNELS, WESEP_SAMPLE_RATE } from '../../src/audio.ts';
import { isWeSepError } from '../../src/errors.ts';
import { WeSepExtractor } from '../../src/extractor.ts';

/** Loopback only: the demo is a single-user local tool, not a service. */
const BOUND_HOST = '127.0.0.1';
/** Kernel-assigned port by default; the real one is read back and printed. */
const DEFAULT_PORT = 0;
const DEFAULT_THREADS = 1;
/** Header size of a canonical PCM WAV emitted/read by this library. */
const WAV_HEADER_BYTES = 44;
/** Bytes per 16 kHz mono PCM16 sample. */
const PCM16_BYTES = 2;
/** Slack for multipart headers/boundaries on top of the two audio payloads. */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;
/** At most this many simultaneous extractions; extra requests get 503 BUSY. */
const MAX_CONCURRENT_EXTRACTIONS = 4;
/** A multipart form for this demo has exactly two parts plus optional extras. */
const MAX_MULTIPART_PARTS = 8;

const PUBLIC_DIR = fileURLToPath(new URL('./public/', import.meta.url));

/** Static assets the page needs; anything else is a 404. */
const STATIC_ROUTES = new Map([
  ['/', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/index.html', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/app.js', { file: 'app.js', type: 'text/javascript; charset=utf-8' }],
  ['/style.css', { file: 'style.css', type: 'text/css; charset=utf-8' }],
]);

/**
 * Stable HTTP status for each of the six §5 domain codes. Unknown codes are
 * treated as a server-side failure (the library is fail-closed, the demo must
 * not turn it into a success).
 */
const STATUS_BY_CODE = Object.freeze({
  INVALID_AUDIO: 400,
  REFERENCE_LENGTH: 400,
  INPUT_TOO_LONG: 413,
  MODEL_INTEGRITY: 500,
  UNSUPPORTED_MODEL: 500,
  INFERENCE: 500,
});

/** An HTTP-layer refusal (bad request, unsupported media, busy server, …). */
class HttpProblem extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'HttpProblem';
    this.status = status;
    this.code = code;
  }
}

// ── Multipart parsing ───────────────────────────────────────────────────

/**
 * Split a `multipart/form-data` body into `name -> { filename, bytes }`.
 *
 * Deliberately minimal: only `Content-Disposition` is interpreted, part count
 * is bounded, and a body that does not match the declared boundary is rejected
 * (`BAD_REQUEST`) instead of being partially accepted.
 */
export function parseMultipart(buffer, contentType) {
  const boundary = boundaryOf(contentType);
  const delimiter = Buffer.from(`--${boundary}`, 'latin1');
  const fields = new Map();

  let cursor = buffer.indexOf(delimiter);
  if (cursor < 0) {
    throw new HttpProblem(400, 'BAD_REQUEST', 'multipart body does not contain the declared boundary');
  }
  while (true) {
    cursor += delimiter.length;
    if (buffer[cursor] === 0x2d && buffer[cursor + 1] === 0x2d) {
      break; // closing "--boundary--"
    }
    if (buffer[cursor] === 0x0d && buffer[cursor + 1] === 0x0a) {
      cursor += 2;
    }
    const next = buffer.indexOf(delimiter, cursor);
    if (next < 0) {
      throw new HttpProblem(400, 'BAD_REQUEST', 'multipart body is truncated (no closing boundary)');
    }
    let end = next;
    if (buffer[end - 2] === 0x0d && buffer[end - 1] === 0x0a) {
      end -= 2; // the CRLF before the next delimiter belongs to the delimiter
    }
    const part = buffer.subarray(cursor, end);
    const headerEnd = part.indexOf('\r\n\r\n');
    if (headerEnd < 0) {
      throw new HttpProblem(400, 'BAD_REQUEST', 'multipart part has no header block');
    }
    const headers = part.subarray(0, headerEnd).toString('utf8');
    const bytes = part.subarray(headerEnd + 4);
    const disposition = /content-disposition:([^\r\n]+)/i.exec(headers);
    if (disposition === null) {
      throw new HttpProblem(400, 'BAD_REQUEST', 'multipart part has no Content-Disposition');
    }
    const name = /name="([^"]*)"/i.exec(disposition[1]);
    if (name === null) {
      throw new HttpProblem(400, 'BAD_REQUEST', 'multipart part has no field name');
    }
    const filename = /filename="([^"]*)"/i.exec(disposition[1]);
    if (fields.size >= MAX_MULTIPART_PARTS) {
      throw new HttpProblem(400, 'BAD_REQUEST', `multipart form has more than ${MAX_MULTIPART_PARTS} parts`);
    }
    fields.set(name[1], { filename: filename === null ? null : filename[1], bytes });
    cursor = next;
  }
  return fields;
}

function boundaryOf(contentType) {
  if (typeof contentType !== 'string' || !/^multipart\/form-data\b/i.test(contentType)) {
    throw new HttpProblem(415, 'BAD_REQUEST', 'POST /api/extract expects multipart/form-data');
  }
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
  const boundary = match?.[1] ?? match?.[2];
  if (typeof boundary !== 'string' || boundary.length === 0 || boundary.length > 200) {
    throw new HttpProblem(400, 'BAD_REQUEST', 'multipart/form-data boundary is missing or malformed');
  }
  return boundary;
}

/** Decode a required file part, rejecting a missing field as an input error. */
function decodeFilePart(fields, name) {
  const part = fields.get(name);
  if (part === undefined) {
    throw new HttpProblem(400, 'INVALID_AUDIO', `missing multipart file field "${name}"`);
  }
  return decodeWav(part.bytes, { label: name });
}

// ── Request/response plumbing ───────────────────────────────────────────

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = Buffer.from(`${JSON.stringify(payload)}\n`, 'utf8');
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(body.byteLength),
    'cache-control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function problemOf(error) {
  if (error instanceof HttpProblem) {
    return { status: error.status, body: { ok: false, code: error.code, message: error.message } };
  }
  if (isWeSepError(error)) {
    const status = STATUS_BY_CODE[error.code] ?? 500;
    return { status, body: { ok: false, code: error.code, message: error.message, details: error.details } };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { status: 500, body: { ok: false, code: 'INTERNAL', message } };
}

/** WAV payload size for a duration bound (`44 + 2 bytes/sample`). */
function wavBytesForSeconds(seconds) {
  return WAV_HEADER_BYTES + Math.floor(seconds * WESEP_SAMPLE_RATE) * PCM16_BYTES;
}

// ── Server ──────────────────────────────────────────────────────────────

/**
 * Start the demo on loopback with an injectable runtime/temp root.
 *
 * `runtime` is the test seam (stub runtime); production callers omit it and the
 * verified `onnxruntime-node` backend is used. Returns the real bound address,
 * the verified extractor, the temp root, and a `close()` that removes it.
 */
export async function startServer(options = {}) {
  const modelDir = options.modelDir;
  if (typeof modelDir !== 'string' || modelDir.length === 0) {
    throw new Error('startServer requires { modelDir } (absolute path to a verified model package)');
  }
  const host = options.host ?? BOUND_HOST;
  if (host !== BOUND_HOST) {
    throw new Error(`the demo only binds ${BOUND_HOST} (single local user); refusing host=${JSON.stringify(host)}`);
  }
  const requestedPort = options.port ?? DEFAULT_PORT;
  if (!Number.isInteger(requestedPort) || requestedPort < 0 || requestedPort > 65535) {
    throw new Error(`port must be an integer in [0, 65535], got ${String(requestedPort)}`);
  }
  const threads = options.threads ?? DEFAULT_THREADS;
  if (!Number.isInteger(threads) || threads <= 0) {
    throw new Error(`threads must be a positive integer, got ${String(threads)}`);
  }

  const extractor = await WeSepExtractor.load({
    modelDir: resolve(modelDir),
    threads,
    ...(options.runtime === undefined ? {} : { runtime: options.runtime }),
  });
  const info = extractor.info();
  const maxInputSeconds = info.limits.maxInputSeconds;
  const referenceMaxSeconds = info.limits.referenceMaxSeconds;
  // The body cap is derived from the verified metadata bounds, never guessed.
  const maxUploadBytes =
    wavBytesForSeconds(maxInputSeconds) + wavBytesForSeconds(referenceMaxSeconds) + MULTIPART_OVERHEAD_BYTES;

  const tempRoot = options.tempRoot ?? (await mkdtemp(join(tmpdir(), 'wesep-demo-web-')));
  const writeLog = [];
  let activeExtractions = 0;

  const server = createServer((req, res) => {
    dispatch(req, res).catch((error) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const { status, body } = problemOf(error);
      // A refused/oversized body may still be arriving: close so the peer is not
      // left streaming into a half-read request.
      sendJson(res, status, body, status >= 413 ? { connection: 'close' } : {});
    });
  });

  async function dispatch(req, res) {
    const url = new URL(req.url ?? '/', `http://${BOUND_HOST}`);
    const pathname = url.pathname;

    if (pathname === '/api/info') {
      if (req.method !== 'GET') throw new HttpProblem(405, 'METHOD_NOT_ALLOWED', 'GET /api/info only');
      sendJson(res, 200, {
        ok: true,
        family: info.family,
        modelRevision: info.sourceRevision,
        modelSha256: info.modelSha256,
        opset: info.opset,
        outputNormalization: info.outputNormalization,
        threads: info.threads,
        requestedThreads: info.requestedThreads,
        runtime: { name: info.runtime.name, version: info.runtime.version },
        limits: {
          referenceMinSeconds: info.limits.referenceMinSeconds,
          referenceMaxSeconds: info.limits.referenceMaxSeconds,
          maxInputSeconds,
        },
        // The demo has no accounts and stores nothing about the caller.
        authRequired: false,
        profileStored: false,
      });
      return;
    }

    if (pathname === '/api/extract') {
      if (req.method !== 'POST') throw new HttpProblem(405, 'METHOD_NOT_ALLOWED', 'POST /api/extract only');
      if (activeExtractions >= MAX_CONCURRENT_EXTRACTIONS) {
        throw new HttpProblem(503, 'BUSY', `busy: ${activeExtractions} extractions already running; retry later`);
      }
      activeExtractions += 1;
      try {
        await extract(req, res);
      } finally {
        activeExtractions -= 1;
      }
      return;
    }

    const asset = STATIC_ROUTES.get(pathname);
    if (asset !== undefined) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        throw new HttpProblem(405, 'METHOD_NOT_ALLOWED', 'static assets are GET/HEAD only');
      }
      const bytes = await readFile(join(PUBLIC_DIR, asset.file));
      res.writeHead(200, {
        'content-type': asset.type,
        'content-length': String(bytes.byteLength),
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      });
      res.end(req.method === 'HEAD' ? undefined : bytes);
      return;
    }

    // No auth/profile/session surface exists — say so explicitly, not with 405.
    throw new HttpProblem(404, 'NOT_FOUND', `no such endpoint: ${pathname}`);
  }

  async function extract(req, res) {
    const bodyPath = join(tempRoot, `body-${process.hrtime.bigint().toString(36)}-${Math.random().toString(36).slice(2)}`);
    try {
      await receiveBody(req, bodyPath);
      writeLog.push(bodyPath);

      const fields = parseMultipart(await readFile(bodyPath), req.headers['content-type']);
      const mixture = decodeFilePart(fields, 'mixture');
      const reference = decodeFilePart(fields, 'reference');

      // Length contract comes from the verified metadata; the extractor enforces
      // it and rejects (never truncates).
      const result = await extractor.extract({
        mixture: mixture.samples,
        reference: reference.samples,
        sampleRate: mixture.sampleRate,
        channels: mixture.channels,
      });
      const wav = encodeWav(result.audio, { sampleRate: result.sampleRate, channels: WESEP_CHANNELS, label: 'output' });
      res.writeHead(200, {
        'content-type': 'audio/wav',
        'content-length': String(wav.byteLength),
        'content-disposition': 'inline; filename="target.wav"',
        'cache-control': 'no-store',
        'x-wesep-model-sha256': info.modelSha256,
        'x-wesep-runtime': `${info.runtime.name}@${info.runtime.version ?? 'unknown'}`,
        'x-wesep-threads': String(info.threads),
        'x-wesep-sample-rate': String(WESEP_SAMPLE_RATE),
        'x-wesep-frames': String(result.audio.length),
      });
      res.end(Buffer.from(wav));
    } finally {
      await rm(bodyPath, { force: true }).catch(() => undefined);
    }
  }

  /**
   * Stream the request body into `bodyPath`, enforcing the metadata-derived cap.
   * Over-cap bodies are refused with 413 `INPUT_TOO_LONG` and the connection is
   * closed rather than buffered further.
   */
  async function receiveBody(req, bodyPath) {
    const declared = Number(req.headers['content-length'] ?? Number.NaN);
    if (Number.isFinite(declared) && declared > maxUploadBytes) {
      throw new HttpProblem(413, 'INPUT_TOO_LONG', overlongMessage(declared));
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxUploadBytes) {
        throw new HttpProblem(413, 'INPUT_TOO_LONG', overlongMessage(size));
      }
      chunks.push(chunk);
    }
    if (size === 0) throw new HttpProblem(400, 'BAD_REQUEST', 'empty request body');
    await writeFile(bodyPath, Buffer.concat(chunks));
  }

  function overlongMessage(size) {
    return (
      `request body is ${size} bytes; maxInputSeconds=${maxInputSeconds} s ` +
      `(limit ${maxUploadBytes} bytes including the multipart envelope)`
    );
  }

  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(requestedPort, BOUND_HOST, () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    await new Promise((done) => server.close(done));
    throw new Error('server bound without a TCP address');
  }

  const handle = {
    server,
    extractor,
    info,
    host: BOUND_HOST,
    boundHost: BOUND_HOST,
    port: address.port,
    url: `http://${BOUND_HOST}:${address.port}/`,
    tempRoot,
    writeLog,
    limits: { ...info.limits },
    /** Temp files still present (must be empty between requests). */
    async tempFiles() {
      try {
        return await readdir(tempRoot);
      } catch {
        return [];
      }
    },
    async close() {
      server.closeAllConnections?.();
      await new Promise((done) => server.close(() => done()));
      await rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
    },
  };
  return handle;
}

/**
 * Bind, read the real bound address back, report identity, and shut down.
 * Used by `--self-check`: it proves the model verifies, the server binds on
 * loopback, and the kernel-assigned port is reported truthfully.
 */
export async function runSelfCheck(options = {}) {
  const handle = await startServer({ ...options, port: options.port ?? 0 });
  try {
    return {
      boundHost: handle.boundHost,
      port: handle.port,
      modelSha256: handle.info.modelSha256,
      modelRevision: handle.info.sourceRevision,
      threads: handle.info.threads,
      maxInputSeconds: handle.info.limits.maxInputSeconds,
      line:
        `self-check ok boundHost=${handle.boundHost} port=${handle.port} ` +
        `modelSha256=${handle.info.modelSha256} threads=${handle.info.threads} ` +
        `maxInputSeconds=${handle.info.limits.maxInputSeconds}`,
    };
  } finally {
    await handle.close();
  }
}

// ── CLI ─────────────────────────────────────────────────────────────────

const USAGE = `wesep-js local web demo

Usage:
  node demo/web/server.mjs --model <modelDir> [--port <n>] [--threads <n>]
  node demo/web/server.mjs --model <modelDir> --port 0 --self-check

Options:
  --model <dir>    Verified model package (or set WESEP_MODEL_DIR).
  --port <n>       TCP port on ${BOUND_HOST}; 0 (default) lets the kernel pick.
  --threads <n>    Requested inference threads (default ${DEFAULT_THREADS}).
  --self-check     Load the model, bind, print the actual address, exit 0.
  -h, --help       Show this help.
`;

function parsePort(raw) {
  if (raw === undefined) return DEFAULT_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`--port must be an integer in [0, 65535], got ${JSON.stringify(raw)}`);
  }
  return port;
}

function parseThreadsFlag(raw) {
  if (raw === undefined) return DEFAULT_THREADS;
  const threads = Number(raw);
  if (!Number.isInteger(threads) || threads <= 0) {
    throw new Error(`--threads must be a positive integer, got ${JSON.stringify(raw)}`);
  }
  return threads;
}

export async function main(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: [...argv],
      strict: true,
      allowPositionals: false,
      options: {
        model: { type: 'string' },
        port: { type: 'string' },
        threads: { type: 'string' },
        'self-check': { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    }));
  } catch (error) {
    process.stderr.write(`demo/web: ${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
    return 2;
  }
  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  const modelDir = values.model ?? process.env.WESEP_MODEL_DIR;
  if (typeof modelDir !== 'string' || modelDir.length === 0) {
    process.stderr.write(`demo/web: --model is required (or set WESEP_MODEL_DIR)\n\n${USAGE}`);
    return 2;
  }
  const port = parsePort(values.port);
  const threads = parseThreadsFlag(values.threads);

  if (values['self-check']) {
    const result = await runSelfCheck({ modelDir, port, threads });
    process.stdout.write(`${result.line}\n`);
    return 0;
  }

  const handle = await startServer({ modelDir, port, threads });
  const info = handle.info;
  process.stdout.write(
    `wesep-js demo listening on ${handle.url} (boundHost=${handle.boundHost} port=${handle.port})\n` +
      `modelSha256=${info.modelSha256} revision=${info.sourceRevision} threads=${info.threads} ` +
      `maxInputSeconds=${info.limits.maxInputSeconds}\n` +
      `open ${handle.url} in a browser; Ctrl-C stops the server and removes ${handle.tempRoot}\n`,
  );
  const shutdown = () => {
    handle.close().finally(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return null; // stays running until a signal arrives
}

/** True when this module is the process entry point (not an import). */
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
      if (code !== null) process.exitCode = code;
    },
    (error) => {
      process.stderr.write(`demo/web: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
