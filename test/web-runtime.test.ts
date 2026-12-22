/**
 * Browser binding tests — task wesep-web-runtime (GOAL-006 / AC-011).
 *
 * `onnxruntime-web` is replaced by a deterministic structural shim (the same
 * way `runtime/node.ts` is tested without a model download), so these tests are
 * cheap and prove the *binding contract*: lazy session creation cached by
 * revision, tensor names read from verified metadata, fail-closed error
 * mapping, and the requirement that model bytes are supplied by the caller
 * (this binding never downloads a model).
 *
 * Test names start with `web-runtime` so
 * `npm test -- --test-name-pattern web-runtime` selects them.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { InferenceError } from '../src/errors.ts';
import * as webEntry from '../src/index.web.ts';
import type { ModelMetadata } from '../src/model.ts';
import type { SessionRequest } from '../src/runtime/types.ts';
import {
  createWebRuntime,
  DEFAULT_WEB_EXECUTION_PROVIDERS,
  WebRuntime,
  type WebBackend,
  type WebBackendSession,
  type WebTensor,
  type WebRuntimeOptions,
} from '../src/runtime/web.ts';

const METADATA: ModelMetadata = {
  family: 'wesep-bsrnn-ecapa',
  sourceRevision: 'web-runtime-fixture-0001',
  checkpointSha256: 'c'.repeat(64),
  onnxSha256: 'd'.repeat(64),
  opset: 17,
  sampleRate: 16_000,
  channels: 1,
  referenceRequired: true,
  referenceMinSeconds: 3,
  referenceMaxSeconds: 10,
  maxInputSeconds: 60,
  outputNormalization: 'raw',
  inputNames: { mixture: 'mixture', reference: 'reference' },
  outputName: 'target',
};

interface FakeCreate {
  readonly model: Uint8Array;
  readonly options: Record<string, unknown> | undefined;
}

interface FakeBackendOptions {
  readonly inputNames?: readonly string[];
  readonly outputNames?: readonly string[];
  readonly versions?: Readonly<Record<string, string>>;
  readonly createError?: Error;
  readonly runError?: Error;
  /** When true, `run` returns no tensors (an output-name mapping failure). */
  readonly omitOutputs?: boolean;
}

interface FakeBackend {
  readonly backend: WebBackend;
  readonly creates: FakeCreate[];
  readonly runs: Record<string, WebTensor>[];
  readonly wasm: {
    numThreads?: number;
    proxy?: boolean;
    wasmPaths?: string | Readonly<Record<string, string>>;
  };
}

function fakeBackend(options: FakeBackendOptions = {}): FakeBackend {
  const creates: FakeCreate[] = [];
  const runs: Record<string, WebTensor>[] = [];
  const wasm: FakeBackend['wasm'] = {};
  const versions = options.versions ?? { common: 'fake-common', web: 'fake-web-1.0.0' };

  class FakeTensor implements WebTensor {
    readonly type = 'float32';
    readonly data: Float32Array;
    readonly dims: readonly number[];

    constructor(type: 'float32', data: Float32Array, dims: readonly number[]) {
      this.type = type;
      this.data = data;
      this.dims = dims;
    }
  }

  const backend: WebBackend = {
    env: { versions, wasm },
    Tensor: FakeTensor,
    InferenceSession: {
      async create(model: Uint8Array, createOptions?: Record<string, unknown>): Promise<WebBackendSession> {
        if (options.createError !== undefined) {
          throw options.createError;
        }
        creates.push({ model, options: createOptions });
        const inputNames = options.inputNames ?? ['mixture', 'reference'];
        const outputNames = options.outputNames ?? ['target'];
        const session: WebBackendSession = {
          inputNames,
          outputNames,
          async run(feeds: Record<string, WebTensor>): Promise<Record<string, WebTensor>> {
            runs.push(feeds);
            if (options.runError !== undefined) {
              throw options.runError;
            }
            if (options.omitOutputs === true) {
              return {};
            }
            const outputs: Record<string, WebTensor> = {};
            for (const name of outputNames) {
              // Deterministic, input-derived output: proves the feeds reach the
              // backend and that the output is selected by metadata name.
              const firstFeed = Object.values(feeds)[0];
              const data = new Float32Array(firstFeed?.data.length ?? 0);
              if (firstFeed !== undefined) {
                for (let i = 0; i < data.length; i += 1) {
                  data[i] = (firstFeed.data[i] ?? 0) * 0.5;
                }
              }
              outputs[name] = new FakeTensor('float32', data, [1, data.length]);
            }
            return outputs;
          },
        };
        return session;
      },
    },
  };
  return { backend, creates, runs, wasm };
}

function runtimeOptions(fake: FakeBackend, extra: Partial<WebRuntimeOptions> = {}): WebRuntimeOptions {
  return {
    loadBackend: () => fake.backend,
    loadModelBytes: () => new Uint8Array([1, 2, 3, 4]),
    ...extra,
  };
}

function sessionRequest(overrides: Partial<SessionRequest> = {}): SessionRequest {
  return {
    modelPath: '/verified/model.onnx',
    revision: METADATA.sourceRevision,
    threads: 1,
    metadata: METADATA,
    ...overrides,
  };
}

function input(overrides: Partial<{ mixture: Float32Array; reference: Float32Array }> = {}) {
  return {
    mixture: overrides.mixture ?? new Float32Array([0.1, 0.2, 0.3]),
    reference: overrides.reference ?? new Float32Array([0.4, 0.5, 0.6, 0.7]),
    sampleRate: 16_000,
    metadata: METADATA,
    threads: 1,
    modelPath: '/verified/model.onnx',
    revision: METADATA.sourceRevision,
  };
}

function assertWaveform(actual: ArrayLike<number>, expected: readonly number[]): void {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i += 1) {
    const value = actual[i] ?? Number.NaN;
    const want = expected[i] ?? Number.NaN;
    assert.ok(Math.abs(value - want) < 1e-6, `sample ${i}: ${value} != ${want}`);
  }
}

test('web-runtime: browser identity, default wasm provider, version null until initialize', async () => {
  const fake = fakeBackend();
  const runtime = new WebRuntime(runtimeOptions(fake));
  assert.equal(runtime.name, 'onnxruntime-web');
  assert.deepEqual([...DEFAULT_WEB_EXECUTION_PROVIDERS], ['wasm']);
  assert.deepEqual([...runtime.executionProviders], ['wasm']);
  assert.equal(runtime.version, null);
  assert.equal(runtime.sessionsCreated, 0);

  await runtime.initialize();
  assert.equal(runtime.version, 'fake-web-1.0.0');
});

test('web-runtime: createSession caches one session per revision and counts real creations', async () => {
  const fake = fakeBackend();
  const bytesRequests: SessionRequest[] = [];
  const runtime = new WebRuntime(
    runtimeOptions(fake, {
      loadModelBytes: (request: SessionRequest) => {
        bytesRequests.push(request);
        return new Uint8Array([1, 2, 3]);
      },
    }),
  );

  const first = await runtime.createSession(sessionRequest());
  const second = await runtime.createSession(sessionRequest({ threads: 4 }));
  assert.equal(first, second, 'second request for the same revision reuses the cached session');
  assert.equal(runtime.sessionsCreated, 1);
  assert.equal(bytesRequests.length, 1, 'model bytes are read once per revision');
  assert.deepEqual(runtime.cachedRevisions, [METADATA.sourceRevision]);

  await runtime.createSession(sessionRequest({ revision: 'other-revision' }));
  assert.equal(runtime.sessionsCreated, 2);
  assert.deepEqual(runtime.cachedRevisions, [METADATA.sourceRevision, 'other-revision']);
});

test('web-runtime: feeds and outputs use metadata tensor names, never guessed ones', async () => {
  const metadata: ModelMetadata = {
    ...METADATA,
    inputNames: { mixture: 'noisy', reference: 'enroll' },
    outputName: 'enhanced',
  };
  const fake = fakeBackend({ inputNames: ['noisy', 'enroll'], outputNames: ['enhanced'] });
  const runtime = new WebRuntime(runtimeOptions(fake));
  const session = await runtime.createSession(sessionRequest({ metadata }));

  const output = await session.run({ ...input(), metadata });
  const feeds = fake.runs[0];
  assert.ok(feeds !== undefined);
  assert.deepEqual(Object.keys(feeds).sort(), ['enroll', 'noisy']);
  assert.deepEqual(feeds['noisy']?.dims, [1, 3]);
  assert.deepEqual(feeds['enroll']?.dims, [1, 4]);
  assert.equal(output.sampleRate, 16_000);
  assertWaveform(output.audio, [0.05, 0.1, 0.15]);
});

test('web-runtime: stateless run() routes through the same revision cache', async () => {
  const fake = fakeBackend();
  const runtime = new WebRuntime(runtimeOptions(fake));
  const first = await runtime.run(input());
  const second = await runtime.run(input());
  assertWaveform(first.audio, [0.05, 0.1, 0.15]);
  assertWaveform(second.audio, [0.05, 0.1, 0.15]);
  assert.equal(runtime.sessionsCreated, 1);
});

test('web-runtime: metadata declaring the same name for mixture and reference is rejected', async () => {
  const runtime = new WebRuntime(runtimeOptions(fakeBackend()));
  const metadata: ModelMetadata = {
    ...METADATA,
    inputNames: { mixture: 'audio', reference: 'audio' },
  };
  await assert.rejects(runtime.createSession(sessionRequest({ metadata })), (error: unknown) => {
    assert.ok(error instanceof InferenceError);
    assert.equal(error.code, 'INFERENCE');
    assert.match(error.message, /same tensor name/);
    return true;
  });
  assert.equal(runtime.sessionsCreated, 0);
});

test('web-runtime: a graph missing a declared input or output fails closed', async () => {
  const missingInput = new WebRuntime(
    runtimeOptions(fakeBackend({ inputNames: ['mixture'], outputNames: ['target'] })),
  );
  await assert.rejects(missingInput.createSession(sessionRequest()), /no input named "reference"/);

  const missingOutput = new WebRuntime(
    runtimeOptions(fakeBackend({ inputNames: ['mixture', 'reference'], outputNames: ['logits'] })),
  );
  await assert.rejects(missingOutput.createSession(sessionRequest()), /no output named "target"/);
});

test('web-runtime: requires caller-supplied model bytes and never fetches a model itself', async () => {
  const runtime = new WebRuntime({ loadBackend: () => fakeBackend().backend });
  await assert.rejects(runtime.createSession(sessionRequest()), (error: unknown) => {
    assert.ok(error instanceof InferenceError);
    assert.match(error.message, /loadModelBytes/);
    return true;
  });

  const badBytes = new WebRuntime(
    runtimeOptions(fakeBackend(), { loadModelBytes: () => new Uint8Array(0) }),
  );
  await assert.rejects(badBytes.createSession(sessionRequest()), /zero bytes/);

  const wrongType = new WebRuntime(
    runtimeOptions(fakeBackend(), { loadModelBytes: () => 'not bytes' as unknown as Uint8Array }),
  );
  await assert.rejects(wrongType.createSession(sessionRequest()), /Uint8Array/);
});

test('web-runtime: backend/loader/run failures map to InferenceError with cause', async () => {
  const loaderCause = new Error('file read exploded');
  const loaderRuntime = new WebRuntime(
    runtimeOptions(fakeBackend(), {
      loadModelBytes: () => {
        throw loaderCause;
      },
    }),
  );
  await assert.rejects(loaderRuntime.createSession(sessionRequest()), (error: unknown) => {
    assert.ok(error instanceof InferenceError);
    assert.equal(error.cause, loaderCause);
    return true;
  });

  const createCause = new Error('wasm compile failed');
  const createRuntime = new WebRuntime(runtimeOptions(fakeBackend({ createError: createCause })));
  await assert.rejects(createRuntime.createSession(sessionRequest()), (error: unknown) => {
    assert.ok(error instanceof InferenceError);
    assert.equal(error.cause, createCause);
    return true;
  });

  const runCause = new Error('inference exploded');
  const runRuntime = new WebRuntime(runtimeOptions(fakeBackend({ runError: runCause })));
  const session = await runRuntime.createSession(sessionRequest());
  await assert.rejects(session.run(input()), (error: unknown) => {
    assert.ok(error instanceof InferenceError);
    assert.equal(error.cause, runCause);
    return true;
  });

  const noOutput = new WebRuntime(runtimeOptions(fakeBackend({ omitOutputs: true })));
  const noOutputSession = await noOutput.createSession(sessionRequest());
  await assert.rejects(noOutputSession.run(input()), /returned no output named "target"/);
});

test('web-runtime: a failed session creation is not cached, so a retry succeeds', async () => {
  let attempts = 0;
  const flaky: WebBackend = {
    ...fakeBackend().backend,
    InferenceSession: {
      async create(model: Uint8Array, options?: Record<string, unknown>): Promise<WebBackendSession> {
        attempts += 1;
        if (attempts === 1) {
          throw new Error('transient wasm failure');
        }
        return fakeBackend().backend.InferenceSession.create(model, options);
      },
    },
  };
  const runtime = new WebRuntime(runtimeOptions(fakeBackend(), { loadBackend: () => flaky }));
  await assert.rejects(runtime.createSession(sessionRequest()), InferenceError);
  const session = await runtime.createSession(sessionRequest());
  assert.ok(session);
  assert.equal(runtime.sessionsCreated, 1);
  assert.deepEqual(runtime.cachedRevisions, [METADATA.sourceRevision]);
});

test('web-runtime: configures wasm threads from the request (and clamps invalid values)', async () => {
  const fourThreads = fakeBackend();
  const four = new WebRuntime(runtimeOptions(fourThreads));
  await four.createSession(sessionRequest({ threads: 4 }));
  assert.equal(fourThreads.wasm.numThreads, 4);
  assert.equal(fourThreads.wasm.proxy, false);
  assert.equal(fourThreads.creates[0]?.options?.['intraOpNumThreads'], 4);

  const invalid = fakeBackend();
  const clamped = new WebRuntime(runtimeOptions(invalid));
  await clamped.createSession(sessionRequest({ threads: 0 }));
  assert.equal(invalid.wasm.numThreads, 1);
  assert.equal(invalid.creates[0]?.options?.['intraOpNumThreads'], 1);
});

test('web-runtime: custom execution providers are forwarded; an empty list is rejected', async () => {
  const fake = fakeBackend();
  const runtime = new WebRuntime(runtimeOptions(fake, { executionProviders: ['webgpu', 'wasm'] }));
  assert.deepEqual([...runtime.executionProviders], ['webgpu', 'wasm']);
  await runtime.createSession(sessionRequest());
  assert.deepEqual(fake.creates[0]?.options?.['executionProviders'], ['webgpu', 'wasm']);

  assert.throws(() => new WebRuntime({ executionProviders: [] }), InferenceError);
  assert.throws(() => new WebRuntime({ executionProviders: [''] }), InferenceError);
});

test('web-runtime: explicit wasmPaths are applied to the backend environment', async () => {
  const fake = fakeBackend();
  const runtime = new WebRuntime(runtimeOptions(fake, { wasmPaths: '/assets/ort' }));
  await runtime.createSession(sessionRequest());
  assert.equal(fake.wasm.wasmPaths, '/assets/ort');
});

test('web-runtime: package.json exposes the web subpath to the browser entry point', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  ) as { exports?: Record<string, string> };
  assert.equal(manifest.exports?.['./web'], './src/index.web.ts');
});

test('web-runtime: the web entry point exports the browser runtime, not the Node one', () => {
  assert.equal(webEntry.WebRuntime, WebRuntime);
  assert.equal(typeof webEntry.createWebRuntime, 'function');
  assert.equal(webEntry.createWebRuntime().name, 'onnxruntime-web');
  assert.deepEqual([...webEntry.DEFAULT_WEB_EXECUTION_PROVIDERS], ['wasm']);
  assert.equal(webEntry.WESEP_SAMPLE_RATE, 16_000);
  assert.equal(typeof webEntry.decodeWav, 'function');
  assert.equal(webEntry.ModelIntegrityError.name, 'ModelIntegrityError');
  assert.equal('WeSepExtractor' in webEntry, false);
  assert.equal('NodeRuntime' in webEntry, false);
  assert.equal('loadModelPackage' in webEntry, false);
});

test('web-runtime: browser sources never import Node builtins or the Node binding', () => {
  // Inspect import/export *specifiers* only: the doc comments legitimately name
  // `runtime/node.ts` and `model.ts` when explaining why they are not used.
  const specifier = /^\s*(import|export)\s+(type\s+)?[^'"]*?from\s+['"]([^'"]+)['"]/gm;
  const sources = ['../src/index.web.ts', '../src/runtime/web.ts'];
  let checked = 0;
  for (const relative of sources) {
    const text = readFileSync(new URL(relative, import.meta.url), 'utf8');
    for (const match of text.matchAll(specifier)) {
      const typeOnly = match[2] ?? '';
      const specifierPath = match[3] ?? '';
      checked += 1;
      assert.ok(!specifierPath.startsWith('node:'), `${relative} imports ${specifierPath}`);
      assert.ok(!specifierPath.includes('runtime/node'), `${relative} imports ${specifierPath}`);
      if (specifierPath.endsWith('/model.ts')) {
        assert.equal(typeOnly, 'type ', `${relative} has a value import of ${specifierPath}`);
      }
    }
  }
  assert.ok(checked >= 4, `expected to inspect import specifiers, saw ${checked}`);
});
