/**
 * `WeSepExtractor` session lifecycle and identity (docs/PLAN.md §4.2/§5).
 *
 * The runtime here is a deterministic stub: it counts actual session creations,
 * so lazy loading is asserted without a model download. The default
 * `onnxruntime-node` binding is only checked for lazy initialisation — the
 * committed fixture `model.onnx` is synthetic bytes and is never executed.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { NodeRuntime, WeSepExtractor } from '../src/index.ts';
import { stubRuntime } from './fixtures/stub-runtime.ts';

const FIXTURE_DIR = fileURLToPath(new URL('./fixtures/model-pkg/', import.meta.url));
const MODEL_BYTES = Buffer.from('extractor fixture model bytes — never executed\n');
const LICENSE_BYTES = Buffer.from('fixture license\n');
const NOTICES_BYTES = Buffer.from('fixture third-party notices\n');

const BASE_METADATA = {
  family: 'wesep-bsrnn-ecapa',
  sourceRevision: 'fixture-extractor-0001',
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

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function makeTempDir(prefix: string, t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  return dir;
}

async function writePackage(
  dir: string,
  overrides: Partial<typeof BASE_METADATA> = {},
): Promise<{ revision: string; modelPath: string }> {
  await writeFile(join(dir, 'LICENSE'), LICENSE_BYTES);
  await writeFile(join(dir, 'THIRD_PARTY_NOTICES'), NOTICES_BYTES);
  await writeFile(join(dir, 'model.onnx'), MODEL_BYTES);
  const metadata = { ...BASE_METADATA, onnxSha256: sha256(MODEL_BYTES), ...overrides };
  const metadataText = `${JSON.stringify(metadata, null, 2)}\n`;
  await writeFile(join(dir, 'metadata.json'), metadataText);
  const sums = [
    `${sha256(MODEL_BYTES)}  model.onnx`,
    `${sha256(Buffer.from(metadataText))}  metadata.json`,
    `${sha256(LICENSE_BYTES)}  LICENSE`,
    `${sha256(NOTICES_BYTES)}  THIRD_PARTY_NOTICES`,
  ];
  await writeFile(join(dir, 'sha256sums'), `${sums.join('\n')}\n`);
  return { revision: metadata.sourceRevision, modelPath: join(dir, 'model.onnx') };
}

function tone(seconds: number, frequency = 220, amplitude = 0.25): Float32Array {
  const samples = Math.round(seconds * 16_000);
  const out = new Float32Array(samples);
  for (let i = 0; i < samples; i += 1) {
    out[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / 16_000);
  }
  return out;
}

const MIXTURE = tone(3, 220);
const REFERENCE = tone(4, 180);

// ── Lazy session loading ──────────────────────────────────────────────────
test('extractor: consecutive extracts for one revision create exactly one session', async (t) => {
  const dir = await makeTempDir('wesep-extractor-cache-', t);
  const { revision, modelPath } = await writePackage(dir);
  const runtime = stubRuntime();
  const extractor = await WeSepExtractor.load({ modelDir: dir, runtime });

  const first = await extractor.extract({ mixture: MIXTURE, reference: REFERENCE });
  const second = await extractor.extract({ mixture: MIXTURE, reference: REFERENCE });

  assert.equal(runtime.sessionsCreated, 1, 'the same revision must reuse its cached session');
  assert.equal(runtime.runCalls, 2, 'both extracts must actually run inference');
  assert.deepEqual(runtime.createdRevisions, [revision]);
  assert.equal(runtime.sessionRequests.length, 2, 'createSession is consulted on every extract');
  assert.equal(runtime.sessionRequests[0]?.revision, revision);
  assert.equal(runtime.sessionRequests[0]?.modelPath, modelPath);
  assert.deepEqual(first.audio, second.audio);
  // Every result surfaces the versioned quality diagnostics; with no calibrated
  // presence evaluator the target-presence state is `unknown` (not "absent").
  assert.equal(first.quality.version, 1);
  assert.equal(first.quality.targetPresence, 'unknown');
  assert.equal(second.quality.targetPresence, 'unknown');
});

test('extractor: a distinct revision creates a second session', async (t) => {
  const dirA = await makeTempDir('wesep-extractor-rev-a-', t);
  const dirB = await makeTempDir('wesep-extractor-rev-b-', t);
  const a = await writePackage(dirA, { sourceRevision: 'fixture-extractor-rev-a' });
  const b = await writePackage(dirB, { sourceRevision: 'fixture-extractor-rev-b' });
  const runtime = stubRuntime();

  const extractorA = await WeSepExtractor.load({ modelDir: dirA, runtime });
  const extractorB = await WeSepExtractor.load({ modelDir: dirB, runtime });

  await extractorA.extract({ mixture: MIXTURE, reference: REFERENCE });
  await extractorA.extract({ mixture: MIXTURE, reference: REFERENCE });
  await extractorB.extract({ mixture: MIXTURE, reference: REFERENCE });

  assert.equal(runtime.sessionsCreated, 2, 'each revision owns one session');
  assert.deepEqual(runtime.createdRevisions, [a.revision, b.revision]);
  assert.equal(runtime.runCalls, 3);
});

test('extractor: session requests carry verified package names and paths, not guesses', async (t) => {
  const dir = await makeTempDir('wesep-extractor-names-', t);
  const { revision, modelPath } = await writePackage(dir);
  const runtime = stubRuntime();
  const extractor = await WeSepExtractor.load({ modelDir: dir, runtime });
  await extractor.extract({ mixture: MIXTURE, reference: REFERENCE });

  const request = runtime.sessionRequests[0];
  assert.ok(request);
  assert.equal(request.modelPath, modelPath);
  assert.equal(request.revision, revision);
  assert.deepEqual(request.metadata.inputNames, { mixture: 'mixture', reference: 'reference' });
  assert.equal(request.metadata.outputName, 'output');
  assert.equal(runtime.runs[0]?.modelPath, modelPath);
  assert.equal(runtime.runs[0]?.revision, revision);
});

// ── Runtime identity and threads ──────────────────────────────────────────
test('extractor: info() reports requested and effective threads within the request', async (t) => {
  const dir = await makeTempDir('wesep-extractor-threads-', t);
  await writePackage(dir);
  const runtime = stubRuntime();
  const extractor = await WeSepExtractor.load({ modelDir: dir, runtime, threads: 4 });
  const info = extractor.info();

  assert.equal(info.requestedThreads, 4);
  assert.ok(Number.isInteger(info.threads), 'effective threads must be an integer');
  assert.ok(info.threads >= 1 && info.threads <= info.requestedThreads);
  assert.equal(info.threads, Math.min(4, availableParallelism()));
  assert.equal(info.runtime.name, 'stub-runtime');
  assert.equal(info.runtime.version, 'stub-1.0.0');
  assert.equal(info.sourceRevision, 'fixture-extractor-0001');
});

test('extractor: a runtime without createSession uses the stateless run path', async (t) => {
  const dir = await makeTempDir('wesep-extractor-stateless-', t);
  await writePackage(dir);
  const runtime = stubRuntime({ stateless: true });
  const extractor = await WeSepExtractor.load({ modelDir: dir, runtime });

  await extractor.extract({ mixture: MIXTURE, reference: REFERENCE });

  assert.equal(runtime.runCalls, 1);
  assert.equal(runtime.sessionsCreated, 0);
});

test('extractor: the default binding is onnxruntime-node and stays lazy', async (t) => {
  const runtime = new NodeRuntime();
  const extractor = await WeSepExtractor.load({ modelDir: FIXTURE_DIR, runtime });
  const info = extractor.info();

  assert.equal(info.runtime.name, 'onnxruntime-node');
  assert.equal(typeof info.runtime.version, 'string');
  assert.ok((info.runtime.version ?? '').length > 0, 'the loaded backend must report a version');
  assert.equal(runtime.sessionsCreated, 0, 'load() must not create an InferenceSession');
  assert.deepEqual([...runtime.executionProviders], ['cpu']);
});
