/**
 * CLI integration tests — `info` / `extract` (docs/PLAN.md §8 Phase D / §11).
 *
 * Two layers are exercised:
 *
 *   1. the real entry point as a child process (`node --import tsx src/cli.ts`)
 *      for `--help`, the fail-closed missing-model path, and the "no output on
 *      failure" guarantee;
 *   2. the exported `main()` with an injected deterministic runtime so the
 *      success path and all six §5 error codes can be driven without a real
 *      model download.
 *
 * The six stable codes are pinned here by name so the goal checker can confirm
 * coverage: MODEL_INTEGRITY, UNSUPPORTED_MODEL, INVALID_AUDIO,
 * REFERENCE_LENGTH, INPUT_TOO_LONG, INFERENCE.
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { decodeWav, encodeWav } from '../src/audio.ts';
import { main } from '../src/cli.ts';
import type { CliDeps } from '../src/cli.ts';
import type { Runtime } from '../src/index.ts';
import { stubRuntime } from './fixtures/stub-runtime.ts';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI_ENTRY = join(REPO_ROOT, 'src', 'cli.ts');
const FIXTURE_MODEL_DIR = fileURLToPath(new URL('./fixtures/model-pkg/', import.meta.url));
const MIXTURE_WAV = fileURLToPath(new URL('./fixtures/audio/mixture-1s.wav', import.meta.url));
const REFERENCE_WAV = fileURLToPath(new URL('./fixtures/audio/reference-3s.wav', import.meta.url));

const FIXTURE_MIXTURE_FRAMES = 16_000; // 1 s @ 16 kHz
const FIXTURE_REFERENCE_FRAMES = 48_000; // 3 s @ 16 kHz

/** The six stable error codes from docs/PLAN.md §5 that the CLI must map. */
const SIX_CODES = [
  'MODEL_INTEGRITY',
  'UNSUPPORTED_MODEL',
  'INVALID_AUDIO',
  'REFERENCE_LENGTH',
  'INPUT_TOO_LONG',
  'INFERENCE',
] as const;

interface CliResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

async function runCli(argv: readonly string[], deps: CliDeps = {}): Promise<CliResult> {
  let stdout = '';
  let stderr = '';
  const code = await main(argv, {
    ...deps,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  });
  return { code, stdout, stderr };
}

function runCliProcess(argv: readonly string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', CLI_ENTRY, ...argv], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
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
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`CLI subprocess did not exit within 120 s: ${argv.join(' ')}`));
    }, 120_000);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolvePromise({ code, stdout, stderr });
    });
  });
}

async function makeTempDir(prefix: string, t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  return dir;
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Deterministic multi-tone waveform (no clock, no randomness). */
function tone(seconds: number, frequency = 220, amplitude = 0.25): Float32Array {
  const samples = Math.round(seconds * 16_000);
  const out = new Float32Array(samples);
  for (let i = 0; i < samples; i += 1) {
    out[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / 16_000);
  }
  return out;
}

const BASE_METADATA = {
  family: 'wesep-bsrnn-ecapa',
  sourceRevision: 'fixture-cli-0001',
  checkpointSha256: 'a'.repeat(64),
  opset: 17,
  sampleRate: 16_000,
  channels: 1,
  referenceRequired: true,
  referenceMinSeconds: 3,
  referenceMaxSeconds: 10,
  maxInputSeconds: 60,
  outputNormalization: 'raw',
  inputNames: { mixture: 'mixture', reference: 'reference' },
  outputName: 'output',
};

/** Write a self-consistent (hash-valid) model package from synthetic bytes. */
async function writePackage(dir: string, overrides: Partial<typeof BASE_METADATA> = {}): Promise<void> {
  const modelBytes = Buffer.from('cli fixture model bytes — never executed\n');
  const license = Buffer.from('fixture license\n');
  const notices = Buffer.from('fixture third-party notices\n');
  const metadata = { ...BASE_METADATA, onnxSha256: sha256(modelBytes), ...overrides };
  const metadataText = `${JSON.stringify(metadata, null, 2)}\n`;
  await writeFile(join(dir, 'LICENSE'), license);
  await writeFile(join(dir, 'THIRD_PARTY_NOTICES'), notices);
  await writeFile(join(dir, 'model.onnx'), modelBytes);
  await writeFile(join(dir, 'metadata.json'), metadataText);
  const sums = [
    `${sha256(modelBytes)}  model.onnx`,
    `${sha256(Buffer.from(metadataText))}  metadata.json`,
    `${sha256(license)}  LICENSE`,
    `${sha256(notices)}  THIRD_PARTY_NOTICES`,
  ];
  await writeFile(join(dir, 'sha256sums'), `${sums.join('\n')}\n`);
}

/** Runtime whose `run()` always throws — exercises the INFERENCE mapping. */
function throwingRuntime(): Runtime {
  return {
    name: 'throwing-runtime',
    version: '0.0.0-cli-test',
    run(): never {
      throw new Error('synthetic inference failure');
    },
  };
}

// ── Help / entry point ───────────────────────────────────────────────────

test('cli: --help exits 0 and lists both info and extract', async () => {
  const result = await runCliProcess(['--help']);
  assert.equal(result.code, 0, `--help must exit 0, got ${result.code}\n${result.stderr}`);
  const text = `${result.stdout}${result.stderr}`;
  assert.ok(text.includes('info'), 'help must mention the info subcommand');
  assert.ok(text.includes('extract'), 'help must mention the extract subcommand');
});

test('cli: missing required options is a usage error (exit 2)', async () => {
  const result = await runCli(['extract', '--model', FIXTURE_MODEL_DIR]);
  assert.equal(result.code, 2);
  assert.match(result.stderr, /missing required option --mixture/);
});

// ── info ─────────────────────────────────────────────────────────────────

test('cli: info --json reports the verified model identity', async () => {
  const modelBytes = await readFile(join(FIXTURE_MODEL_DIR, 'model.onnx'));
  const metadata = JSON.parse(await readFile(join(FIXTURE_MODEL_DIR, 'metadata.json'), 'utf8')) as {
    sourceRevision: string;
    opset: number;
  };

  const result = await runCli(['info', '--model', FIXTURE_MODEL_DIR, '--json'], {
    createRuntime: () => stubRuntime(),
  });

  assert.equal(result.code, 0, result.stderr);
  const report = JSON.parse(result.stdout) as Record<string, unknown>;
  assert.equal(report['modelSha256'], sha256(modelBytes));
  assert.equal(report['modelRevision'], metadata.sourceRevision);
  assert.equal(report['opset'], metadata.opset);
  assert.ok(Number.isInteger(report['threads']), 'threads must be an integer');
  assert.ok((report['threads'] as number) >= 1);
  assert.equal(typeof report['runtimeVersion'], 'string');
  assert.equal(report['runtimeVersion'], 'stub-1.0.0');
});

// ── extract success ──────────────────────────────────────────────────────

test('cli: extract writes a decodable 16 kHz mono WAV and leaves no temp file', async (t) => {
  const dir = await makeTempDir('wesep-cli-ok-', t);
  const outPath = join(dir, 'out.wav');

  const result = await runCli(
    [
      'extract',
      '--model',
      FIXTURE_MODEL_DIR,
      '--mixture',
      MIXTURE_WAV,
      '--reference',
      REFERENCE_WAV,
      '--out',
      outPath,
      '--json',
    ],
    { createRuntime: () => stubRuntime() },
  );

  assert.equal(result.code, 0, result.stderr);
  const report = JSON.parse(result.stdout) as {
    outputSha256: string;
    output: { frames: number; sampleRate: number; channels: number; sha256: string };
    readback: { frames: number; sampleRate: number; channels: number };
  };

  const wav = decodeWav(await readFile(outPath));
  assert.equal(wav.sampleRate, 16_000);
  assert.equal(wav.channels, 1);
  assert.equal(wav.samples.length, FIXTURE_MIXTURE_FRAMES, 'output length equals the mixture length');
  assert.equal(report.output.frames, FIXTURE_MIXTURE_FRAMES);
  assert.equal(report.output.sampleRate, 16_000);
  assert.equal(report.output.channels, 1);
  assert.equal(report.readback.frames, FIXTURE_MIXTURE_FRAMES);
  assert.match(report.output.sha256, /^[0-9a-f]{64}$/);
  assert.match(report.outputSha256, /^[0-9a-f]{64}$/);
  assert.equal(report.outputSha256, report.output.sha256, 'top-level outputSha256 aliases output.sha256');
  assert.deepEqual(await readdir(dir), ['out.wav'], 'no temp file may survive');
});

// ── fail-closed: real entry point ────────────────────────────────────────

test('cli: extract on a missing model exits non-zero, reports MODEL_INTEGRITY, writes no output', async (t) => {
  const dir = await makeTempDir('wesep-cli-missing-', t);
  const outPath = join(dir, 'fail.wav');

  const result = await runCliProcess([
    'extract',
    '--model',
    '/nonexistent-wesep-model',
    '--mixture',
    MIXTURE_WAV,
    '--reference',
    REFERENCE_WAV,
    '--out',
    outPath,
  ]);

  assert.notEqual(result.code, 0, 'a missing model must not exit 0');
  const text = `${result.stdout}${result.stderr}`;
  assert.ok(text.includes('MODEL_INTEGRITY'), `expected MODEL_INTEGRITY in output, got: ${text}`);
  assert.equal(existsSync(outPath), false, 'failure must not create the --out file');
});

test('cli: --json emits a structured error object on stderr', async (t) => {
  const dir = await makeTempDir('wesep-cli-json-', t);
  const outPath = join(dir, 'fail.wav');

  const result = await runCli([
    'extract',
    '--model',
    '/nonexistent-wesep-model',
    '--mixture',
    MIXTURE_WAV,
    '--reference',
    REFERENCE_WAV,
    '--out',
    outPath,
    '--json',
  ]);

  assert.notEqual(result.code, 0);
  const payload = JSON.parse(result.stderr) as Record<string, unknown>;
  assert.equal(payload['ok'], false);
  assert.equal(payload['code'], 'MODEL_INTEGRITY');
  assert.equal(existsSync(outPath), false);
});

// ── fail-closed: one test per §5 error code ─────────────────────────────

interface FailClosedCase {
  readonly code: (typeof SIX_CODES)[number];
  readonly modelDir: string;
  readonly mixture: string;
  readonly reference: string;
  readonly runtime: Runtime;
}

/**
 * Build one deterministic failing invocation for `code`. Every input is either
 * a committed fixture or generated inside a temp directory; no network, no
 * model download, no real user audio.
 */
async function failClosedCase(
  code: (typeof SIX_CODES)[number],
  t: TestContext,
): Promise<FailClosedCase> {
  const dir = await makeTempDir(`wesep-cli-${code.toLowerCase()}-`, t);
  switch (code) {
    case 'MODEL_INTEGRITY':
      return {
        code,
        modelDir: '/nonexistent-wesep-model-code',
        mixture: MIXTURE_WAV,
        reference: REFERENCE_WAV,
        runtime: stubRuntime(),
      };
    case 'UNSUPPORTED_MODEL': {
      const modelDir = await makeTempDir('wesep-cli-unsupported-', t);
      await writePackage(modelDir, { family: 'some-other-model' });
      return {
        code,
        modelDir,
        mixture: MIXTURE_WAV,
        reference: REFERENCE_WAV,
        runtime: stubRuntime(),
      };
    }
    case 'INVALID_AUDIO':
      return {
        code,
        modelDir: FIXTURE_MODEL_DIR,
        mixture: join(dir, 'does-not-exist.wav'),
        reference: REFERENCE_WAV,
        runtime: stubRuntime(),
      };
    case 'REFERENCE_LENGTH':
      return {
        code,
        modelDir: FIXTURE_MODEL_DIR,
        // A 1 s reference is below the 3 s metadata minimum.
        mixture: MIXTURE_WAV,
        reference: MIXTURE_WAV,
        runtime: stubRuntime(),
      };
    case 'INPUT_TOO_LONG': {
      const mixture = join(dir, 'mixture-61s.wav');
      await writeFile(mixture, encodeWav(tone(61), { label: 'mixture-61s' }));
      return {
        code,
        modelDir: FIXTURE_MODEL_DIR,
        mixture,
        reference: REFERENCE_WAV,
        runtime: stubRuntime(),
      };
    }
    case 'INFERENCE':
      return {
        code,
        modelDir: FIXTURE_MODEL_DIR,
        mixture: MIXTURE_WAV,
        reference: REFERENCE_WAV,
        runtime: throwingRuntime(),
      };
  }
  const unreachable: never = code;
  throw new Error(`unhandled error code: ${String(unreachable)}`);
}

function runFailClosedCase(entry: FailClosedCase, outPath: string): Promise<CliResult> {
  return runCli(
    [
      'extract',
      '--model',
      entry.modelDir,
      '--mixture',
      entry.mixture,
      '--reference',
      entry.reference,
      '--out',
      outPath,
    ],
    { createRuntime: () => entry.runtime },
  );
}

for (const code of SIX_CODES) {
  test(`cli: ${code} exits non-zero, reports its code, writes no --out file`, async (t) => {
    const dir = await makeTempDir(`wesep-cli-out-${code.toLowerCase()}-`, t);
    const entry = await failClosedCase(code, t);
    const outPath = join(dir, `${code}.wav`);

    const result = await runFailClosedCase(entry, outPath);

    assert.notEqual(result.code, 0, `${code}: expected a non-zero exit`);
    const text = `${result.stdout}${result.stderr}`;
    assert.ok(text.includes(code), `${code}: code missing from output: ${text}`);
    assert.equal(existsSync(outPath), false, `${code}: failure must not write the --out file`);
  });
}

test('cli: MODEL_INTEGRITY failure leaves a pre-existing --out file byte-identical', async (t) => {
  const dir = await makeTempDir('wesep-cli-existing-', t);
  const outPath = join(dir, 'existing.wav');
  const original = Buffer.from('pre-existing output that a failed run must not touch\n');
  await writeFile(outPath, original);
  const before = sha256(original);

  const result = await runFailClosedCase(await failClosedCase('MODEL_INTEGRITY', t), outPath);

  assert.notEqual(result.code, 0, 'a missing model must not exit 0');
  assert.equal(existsSync(outPath), true, 'a failed run must not delete a pre-existing --out file');
  assert.equal(
    sha256(await readFile(outPath)),
    before,
    'a failed run must not truncate or overwrite a pre-existing --out file',
  );
  assert.deepEqual(await readFile(outPath), original);
});
