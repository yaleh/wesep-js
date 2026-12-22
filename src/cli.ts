#!/usr/bin/env node
/**
 * `wesep-js` command line interface — docs/PLAN.md §8 Phase D / §11.
 *
 * Two subcommands, both built on the public library (no inference logic is
 * copied here):
 *
 *   info     verify a model package and print the measured runtime identity
 *   extract  decode a mixture + reference WAV, run `WeSepExtractor`, write a WAV
 *
 * Fail-closed contract (docs/PLAN.md §5): every domain failure is one of the six
 * structured classes, mapped to its stable `code`, reported on stderr as
 * `code: message` (or a JSON object under `--json`), and the process exits
 * non-zero. The `--out` file is written only after a *successful* extraction, via
 * an atomic temp-and-rename, so a failure never leaves an output file behind.
 */

import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

import { decodeWav, encodeWav } from './audio.ts';
import type { WavAudio } from './audio.ts';
import { InvalidAudioError, isWeSepError } from './errors.ts';
import { WeSepExtractor } from './extractor.ts';
import type { ExtractorInfo } from './extractor.ts';
import { NodeRuntime } from './runtime/node.ts';
import type { Runtime } from './runtime/types.ts';

/** Requested thread count used when `--threads` is absent. */
const DEFAULT_THREADS = 1;

/** Channel count of every WAV this CLI reads or writes (docs/PLAN.md §4.1). */
const MONO_CHANNELS = 1;

/**
 * Injection seam for tests and embedders. Production callers omit it: the CLI
 * then binds the real `onnxruntime-node` backend.
 */
export interface CliDeps {
  /** Build the inference backend; defaults to `new NodeRuntime()`. */
  readonly createRuntime?: () => Runtime;
  /** Sink for normal output; defaults to `process.stdout.write`. */
  readonly stdout?: (chunk: string) => void;
  /** Sink for diagnostics; defaults to `process.stderr.write`. */
  readonly stderr?: (chunk: string) => void;
}

/** A pure argument-shape problem, distinct from the library's six domain errors. */
class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

const USAGE = `wesep-js — WeSep target speaker extraction CLI

Usage:
  wesep-js info --model <modelDir> [--threads N] [--json]
  wesep-js extract --model <modelDir> --mixture <wav> --reference <wav> --out <wav> [--threads N] [--json]

Commands:
  info      Verify a model package and print its identity (family, revision,
            sha256, opset, threads, runtime version).
  extract   Extract the target speaker from a 16 kHz mono mixture using a
            16 kHz mono reference, and write the result as a 16 kHz mono WAV.

Options:
  --model <dir>       Absolute (or resolvable) path to a verified model package.
  --mixture <wav>     16 kHz mono mixture WAV (extract only).
  --reference <wav>   16 kHz mono reference WAV, within the metadata window.
  --out <wav>         Output WAV path (extract only); never written on failure.
  --threads <n>       Requested inference threads (default ${DEFAULT_THREADS}).
  --json              Machine-readable output; errors are JSON on stderr.
  -h, --help          Show this help.

Exit codes:
  0  success
  1  a domain error (code: MODEL_INTEGRITY | UNSUPPORTED_MODEL | INVALID_AUDIO |
     REFERENCE_LENGTH | INPUT_TOO_LONG | INFERENCE)
  2  invalid command-line usage
`;

interface ParsedValues {
  readonly model: string | undefined;
  readonly mixture: string | undefined;
  readonly reference: string | undefined;
  readonly out: string | undefined;
  readonly threads: string | undefined;
  readonly json: boolean;
  readonly help: boolean;
}

interface ParsedArgs {
  readonly values: ParsedValues;
  readonly positionals: readonly string[];
}

function parseCli(argv: readonly string[]): ParsedArgs {
  try {
    const parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        model: { type: 'string' },
        mixture: { type: 'string' },
        reference: { type: 'string' },
        out: { type: 'string' },
        threads: { type: 'string' },
        json: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
    return {
      values: {
        model: parsed.values.model,
        mixture: parsed.values.mixture,
        reference: parsed.values.reference,
        out: parsed.values.out,
        threads: parsed.values.threads,
        json: parsed.values.json,
        help: parsed.values.help,
      },
      positionals: parsed.positionals,
    };
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}

function requireString(value: unknown, flag: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new UsageError(`missing required option ${flag}`);
  }
  return value;
}

function parseThreads(raw: unknown): number {
  if (raw === undefined) return DEFAULT_THREADS;
  if (typeof raw !== 'string' || raw.length === 0) {
    throw new UsageError('--threads must be a positive integer');
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new UsageError(`--threads must be a positive integer, got ${JSON.stringify(raw)}`);
  }
  return parsed;
}

/** Read and decode a 16 kHz mono WAV; a read failure is an audio-input failure. */
async function readWavFile(path: string, label: 'mixture' | 'reference'): Promise<WavAudio> {
  let bytes: Buffer;
  try {
    bytes = await readFile(path);
  } catch (cause) {
    throw new InvalidAudioError(`cannot read ${label} WAV: ${path}`, {
      cause,
      details: { label, path },
    });
  }
  return decodeWav(bytes, { label });
}

/**
 * Write `bytes` to `outPath` atomically: a temp file in the same directory is
 * renamed into place, so a crash mid-write never exposes a partial WAV and a
 * failed run leaves no temp behind. The caller only reaches this after a
 * successful extraction.
 */
async function writeFileAtomic(outPath: string, bytes: Uint8Array): Promise<void> {
  const tmpPath = join(dirname(outPath), `.${basename(outPath)}.tmp-${process.pid}-${Date.now()}`);
  try {
    await writeFile(tmpPath, bytes);
    await rename(tmpPath, outPath);
  } finally {
    await rm(tmpPath, { force: true }).catch(() => undefined);
  }
}

function humanInfo(info: ExtractorInfo): string {
  const version = info.runtime.version ?? 'unknown';
  return [
    `model:     ${info.modelDir}`,
    `family:    ${info.family}`,
    `revision:  ${info.sourceRevision}`,
    `sha256:    ${info.modelSha256}`,
    `opset:     ${info.opset}`,
    `output:    ${info.outputNormalization}`,
    `threads:   ${info.threads} (requested ${info.requestedThreads})`,
    `runtime:   ${info.runtime.name}@${version}`,
    `limits:    reference [${info.limits.referenceMinSeconds}, ${info.limits.referenceMaxSeconds}] s; ` +
      `mixture <= ${info.limits.maxInputSeconds} s`,
  ].join('\n');
}

function jsonInfo(info: ExtractorInfo): string {
  return JSON.stringify(
    {
      ok: true,
      command: 'info',
      modelDir: info.modelDir,
      family: info.family,
      modelSha256: info.modelSha256,
      modelRevision: info.sourceRevision,
      opset: info.opset,
      outputNormalization: info.outputNormalization,
      threads: info.threads,
      requestedThreads: info.requestedThreads,
      runtimeName: info.runtime.name,
      runtimeVersion: info.runtime.version,
      limits: info.limits,
      nodeVersion: process.version,
      exitCode: 0,
    },
    null,
    2,
  );
}

async function runInfo(values: ParsedValues, deps: CliDeps, out: (chunk: string) => void): Promise<number> {
  const modelDir = resolve(requireString(values.model, '--model'));
  const threads = parseThreads(values.threads);
  const runtime = deps.createRuntime?.() ?? new NodeRuntime();
  const extractor = await WeSepExtractor.load({ modelDir, threads, runtime });
  const info = extractor.info();
  out(`${values.json ? jsonInfo(info) : humanInfo(info)}\n`);
  return 0;
}

interface ExtractSummary {
  readonly modelSha256: string;
  readonly modelRevision: string;
  readonly opset: number;
  readonly outputNormalization: string;
  readonly threads: number;
  readonly requestedThreads: number;
  readonly runtimeName: string;
  readonly runtimeVersion: string | null;
  readonly outPath: string;
  readonly frames: number;
  readonly sampleRate: number;
  readonly channels: number;
  readonly durationSeconds: number;
  readonly outputSha256: string;
  readonly readback: { readonly frames: number; readonly sampleRate: number; readonly channels: number };
  readonly timings: {
    readonly modelLoadMs: number;
    readonly decodeMs: number;
    readonly inferenceMs: number;
    readonly writeMs: number;
    readonly totalMs: number;
  };
}

function humanExtract(summary: ExtractSummary): string {
  return [
    `extract:   ok`,
    `output:    ${summary.outPath}`,
    `frames:    ${summary.frames} @ ${summary.sampleRate} Hz mono ` +
      `(${summary.durationSeconds.toFixed(3)} s)`,
    `sha256:    ${summary.outputSha256}`,
    `model:     ${summary.modelSha256}`,
    `revision:  ${summary.modelRevision} (opset ${summary.opset})`,
    `threads:   ${summary.threads} (requested ${summary.requestedThreads})`,
    `runtime:   ${summary.runtimeName}@${summary.runtimeVersion ?? 'unknown'}`,
    `timing:    load=${summary.timings.modelLoadMs}ms decode=${summary.timings.decodeMs}ms ` +
      `infer=${summary.timings.inferenceMs}ms write=${summary.timings.writeMs}ms ` +
      `total=${summary.timings.totalMs}ms`,
  ].join('\n');
}

function jsonExtract(summary: ExtractSummary): string {
  return JSON.stringify(
    {
      ok: true,
      command: 'extract',
      modelSha256: summary.modelSha256,
      modelRevision: summary.modelRevision,
      opset: summary.opset,
      outputNormalization: summary.outputNormalization,
      threads: summary.threads,
      requestedThreads: summary.requestedThreads,
      runtimeName: summary.runtimeName,
      runtimeVersion: summary.runtimeVersion,
      // Top-level alias of `output.sha256`: scripting consumers (and AC-013) read
      // the produced artifact hash without descending into the output object.
      outputSha256: summary.outputSha256,
      output: {
        path: summary.outPath,
        frames: summary.frames,
        sampleRate: summary.sampleRate,
        channels: summary.channels,
        durationSeconds: summary.durationSeconds,
        sha256: summary.outputSha256,
      },
      readback: summary.readback,
      timings: summary.timings,
      nodeVersion: process.version,
      exitCode: 0,
    },
    null,
    2,
  );
}

async function runExtract(values: ParsedValues, deps: CliDeps, out: (chunk: string) => void): Promise<number> {
  const modelDir = resolve(requireString(values.model, '--model'));
  const mixturePath = resolve(requireString(values.mixture, '--mixture'));
  const referencePath = resolve(requireString(values.reference, '--reference'));
  const outPath = resolve(requireString(values.out, '--out'));
  const threads = parseThreads(values.threads);
  const runtime = deps.createRuntime?.() ?? new NodeRuntime();

  // Model verification comes first so a broken package surfaces MODEL_INTEGRITY
  // even when the audio inputs are also unusable.
  const startedAt = performance.now();
  const extractor = await WeSepExtractor.load({ modelDir, threads, runtime });
  const afterLoad = performance.now();
  const mixture = await readWavFile(mixturePath, 'mixture');
  const reference = await readWavFile(referencePath, 'reference');
  const afterDecode = performance.now();

  const result = await extractor.extract({
    mixture: mixture.samples,
    reference: reference.samples,
    sampleRate: mixture.sampleRate,
    channels: mixture.channels,
  });
  const afterInference = performance.now();

  const wav = encodeWav(result.audio, {
    sampleRate: result.sampleRate,
    channels: MONO_CHANNELS,
    label: 'output',
  });

  // Prove the encoded bytes are a valid 16 kHz mono WAV that decodes back to
  // the expected number of frames *before* touching `--out`. Fail-closed means
  // a failed run never creates, truncates, or overwrites an output file.
  const readbackAudio = decodeWav(wav, { label: 'output' });
  if (readbackAudio.samples.length !== result.audio.length) {
    throw new InvalidAudioError(
      `output WAV decodes to ${readbackAudio.samples.length} frames, expected ${result.audio.length}`,
      {
        details: {
          expectedFrames: result.audio.length,
          actualFrames: readbackAudio.samples.length,
          outPath,
        },
      },
    );
  }
  if (readbackAudio.sampleRate !== result.sampleRate || readbackAudio.channels !== MONO_CHANNELS) {
    throw new InvalidAudioError(
      `output WAV is ${readbackAudio.sampleRate} Hz / ${readbackAudio.channels} ch, ` +
        `expected ${result.sampleRate} Hz / ${MONO_CHANNELS} ch`,
      { details: { outPath } },
    );
  }

  const info = extractor.info();
  const elapsed = (from: number, to: number): number => Number((to - from).toFixed(3));
  // Every validation succeeded: only now is `--out` written (atomically). A
  // failure anywhere above leaves a pre-existing output file untouched.
  await writeFileAtomic(outPath, wav);
  const afterWrite = performance.now();
  const summary: ExtractSummary = {
    modelSha256: info.modelSha256,
    modelRevision: info.sourceRevision,
    opset: info.opset,
    outputNormalization: info.outputNormalization,
    threads: info.threads,
    requestedThreads: info.requestedThreads,
    runtimeName: info.runtime.name,
    runtimeVersion: info.runtime.version,
    outPath,
    frames: result.audio.length,
    sampleRate: result.sampleRate,
    channels: MONO_CHANNELS,
    durationSeconds: result.durationSeconds,
    outputSha256: sha256Hex(wav),
    readback: {
      frames: readbackAudio.samples.length,
      sampleRate: readbackAudio.sampleRate,
      channels: readbackAudio.channels,
    },
    timings: {
      modelLoadMs: elapsed(startedAt, afterLoad),
      decodeMs: elapsed(afterLoad, afterDecode),
      inferenceMs: elapsed(afterDecode, afterInference),
      writeMs: elapsed(afterInference, afterWrite),
      totalMs: elapsed(startedAt, afterWrite),
    },
  };
  out(`${values.json ? jsonExtract(summary) : humanExtract(summary)}\n`);
  return 0;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function reportFailure(error: unknown, json: boolean, err: (chunk: string) => void): number {
  if (isWeSepError(error)) {
    if (json) {
      err(`${JSON.stringify({ ok: false, ...error.toJSON() }, null, 2)}\n`);
    } else {
      err(`wesep-js: ${error.code}: ${error.message}\n`);
    }
    return 1;
  }
  const message = error instanceof Error ? error.message : String(error);
  const name = error instanceof Error ? error.name : 'Error';
  if (json) {
    err(`${JSON.stringify({ ok: false, code: 'CLI_ERROR', name, message }, null, 2)}\n`);
  } else {
    err(`wesep-js: ${message}\n`);
  }
  return 1;
}

/**
 * Run the CLI with an explicit argument vector.
 *
 * Returns the process exit code instead of calling `process.exit`, so tests can
 * capture output; the script-level entry point below maps the code onto
 * `process.exitCode`.
 */
export async function main(argv: readonly string[], deps: CliDeps = {}): Promise<number> {
  const out = deps.stdout ?? ((chunk: string): void => void process.stdout.write(chunk));
  const err = deps.stderr ?? ((chunk: string): void => void process.stderr.write(chunk));
  let json = false;
  try {
    const { values, positionals } = parseCli(argv);
    json = values.json;
    if (values.help) {
      out(USAGE);
      return 0;
    }
    const command = positionals[0];
    if (command === undefined) {
      throw new UsageError('missing command (expected "info" or "extract")');
    }
    if (command !== 'info' && command !== 'extract') {
      throw new UsageError(`unknown command ${JSON.stringify(command)} (expected "info" or "extract")`);
    }
    const extra = positionals[1];
    if (extra !== undefined) {
      throw new UsageError(`unexpected argument ${JSON.stringify(extra)}`);
    }
    return command === 'info' ? await runInfo(values, deps, out) : await runExtract(values, deps, out);
  } catch (error) {
    if (error instanceof UsageError) {
      err(`wesep-js: ${error.message}\n\n${USAGE}`);
      return 2;
    }
    return reportFailure(error, json, err);
  }
}

/** True when this module is the process entry point (not an import). */
function invokedAsScript(): boolean {
  const entry = process.argv[1];
  if (entry === undefined || entry === '') return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (invokedAsScript()) {
  const exitCode = await main(process.argv.slice(2));
  process.exitCode = exitCode;
}
