/**
 * Browser runtime binding — `onnxruntime-web` (WASM), docs/PLAN.md §4.2 / Phase C.
 *
 * This is an *independent* binding behind the same {@link Runtime} contract as
 * `runtime/node.ts`; the Node entry point keeps using `onnxruntime-node`.
 *
 * Design constraints, each mirrored by `test/web-runtime.test.ts` or by the
 * parity tool:
 *
 *   - `InferenceSession` is created lazily, on the first `createSession()`, and
 *     cached per model revision. A second call for the same revision reuses the
 *     cached session (`sessionsCreated` counts actual creations).
 *   - Input/output tensor names come from the verified package metadata and are
 *     checked against the graph (`session.inputNames` / `session.outputNames`);
 *     nothing is guessed.
 *   - `executionProviders` defaults to `['wasm']`.
 *   - **No network access and no implicit download.** There is no filesystem in
 *     a browser, so the caller supplies the already-verified `model.onnx` bytes
 *     through `loadModelBytes` (e.g. from a file input). The WASM assets are
 *     taken from the installed package, or from an explicit `wasmPaths`; this
 *     module never fetches a model or a runtime asset on its own.
 *   - Thread and memory limits are the backend's, not Node's: the report emitted
 *     by `tools/parity/web_parity.mjs` records the effective WASM thread count
 *     instead of promising parity of resource usage with `onnxruntime-node`.
 */

import { InferenceError } from '../errors.ts';
import type { ModelMetadata } from '../model.ts';
import type { Runtime, RuntimeInput, RuntimeOutput, RuntimeSession, SessionRequest } from './types.ts';

/** Execution providers used when the caller does not choose any. */
export const DEFAULT_WEB_EXECUTION_PROVIDERS = ['wasm'] as const;

/** Minimal structural view of an `onnxruntime-web` tensor. */
export interface WebTensor {
  readonly data: Float32Array;
  readonly dims: readonly number[];
  readonly type: string;
}

/** Minimal structural view of an `onnxruntime-web` `InferenceSession`. */
export interface WebBackendSession {
  readonly inputNames: readonly string[];
  readonly outputNames: readonly string[];
  run(feeds: Record<string, WebTensor>): Promise<Record<string, WebTensor>>;
  release?(): Promise<void>;
}

/** Minimal structural view of the `onnxruntime-web` module (injectable in tests). */
export interface WebBackend {
  readonly InferenceSession: {
    create(
      model: Uint8Array,
      options?: Record<string, unknown>,
    ): Promise<WebBackendSession>;
  };
  readonly Tensor: new (type: 'float32', data: Float32Array, dims: readonly number[]) => WebTensor;
  readonly env?: {
    readonly versions?: Readonly<Record<string, string>>;
    readonly wasm?: {
      numThreads?: number;
      proxy?: boolean;
      wasmPaths?: string | Readonly<Record<string, string>>;
    };
  };
}

export interface WebRuntimeOptions {
  /** Backend providers, highest priority first. Defaults to `['wasm']`. */
  readonly executionProviders?: readonly string[];
  /**
   * Browser module loader. Defaults to importing `onnxruntime-web`; tests
   * inject a deterministic shim (the same shape as the real module).
   */
  readonly loadBackend?: () => Promise<WebBackend> | WebBackend;
  /**
   * Supplies the verified `model.onnx` bytes for one session request. Required
   * to create a session: the browser has no filesystem and this binding never
   * downloads a model by itself.
   */
  readonly loadModelBytes?: (request: SessionRequest) => Promise<Uint8Array> | Uint8Array;
  /**
   * Explicit WASM asset location (directory or file map). Omit to use the
   * assets shipped with `onnxruntime-web`; set it when serving them elsewhere.
   */
  readonly wasmPaths?: string | Readonly<Record<string, string>>;
  /**
   * WASM thread count. Defaults to the request's `threads`. A browser needs
   * cross-origin isolation for more than one thread; keep the default (1) when
   * the page is not isolated.
   */
  readonly numThreads?: number;
}

/** Package name kept in a variable so TypeScript does not require shipped typings. */
const ONNXRUNTIME_WEB = 'onnxruntime-web';

let cachedBackend: Promise<WebBackend> | null = null;

async function loadWebBackend(): Promise<WebBackend> {
  if (cachedBackend === null) {
    cachedBackend = (async () => {
      let imported: unknown;
      try {
        imported = await import(ONNXRUNTIME_WEB);
      } catch (cause) {
        throw new InferenceError(
          'onnxruntime-web is not installed; install it or inject a custom backend loader',
          { cause, details: { module: 'onnxruntime-web' } },
        );
      }
      const module = imported as { default?: WebBackend } & WebBackend;
      const backend =
        typeof module.InferenceSession?.create === 'function' ? module : module.default;
      if (backend === undefined || typeof backend.InferenceSession?.create !== 'function') {
        throw new InferenceError('onnxruntime-web did not expose InferenceSession.create', {
          details: { module: 'onnxruntime-web' },
        });
      }
      return backend;
    })().catch((cause: unknown) => {
      // Do not cache a failed import: a later install can recover.
      cachedBackend = null;
      throw cause;
    });
  }
  return cachedBackend;
}

function normalizeThreads(requested: number, fallback: number): number {
  if (Number.isInteger(requested) && requested > 0) {
    return requested;
  }
  return Number.isInteger(fallback) && fallback > 0 ? fallback : 1;
}

function assertMetadataNames(metadata: ModelMetadata): void {
  const { mixture, reference } = metadata.inputNames;
  if (mixture === reference) {
    throw new InferenceError(
      `model metadata declares the same tensor name for mixture and reference (${mixture})`,
      { details: { mixture, reference } },
    );
  }
}

function assertGraphNames(
  session: WebBackendSession,
  metadata: ModelMetadata,
  modelPath: string,
): void {
  const inputs = new Set(session.inputNames);
  for (const [role, name] of Object.entries(metadata.inputNames)) {
    if (!inputs.has(name)) {
      throw new InferenceError(
        `model graph has no input named ${JSON.stringify(name)} (metadata.${role}); graph inputs: ${session.inputNames.join(', ')}`,
        { details: { modelPath, role, expected: name, graphInputs: [...session.inputNames] } },
      );
    }
  }
  if (!session.outputNames.includes(metadata.outputName)) {
    throw new InferenceError(
      `model graph has no output named ${JSON.stringify(metadata.outputName)}; graph outputs: ${session.outputNames.join(', ')}`,
      { details: { modelPath, expected: metadata.outputName, graphOutputs: [...session.outputNames] } },
    );
  }
}

function toModelBytes(value: unknown, request: SessionRequest): Uint8Array {
  if (!(value instanceof Uint8Array)) {
    throw new InferenceError(
      `loadModelBytes must return the verified model bytes as a Uint8Array for ${request.modelPath}`,
      { details: { modelPath: request.modelPath, revision: request.revision, kind: typeof value } },
    );
  }
  if (value.byteLength === 0) {
    throw new InferenceError(`loadModelBytes returned zero bytes for ${request.modelPath}`, {
      details: { modelPath: request.modelPath, revision: request.revision },
    });
  }
  return value;
}

function configureWasm(
  backend: WebBackend,
  threads: number,
  wasmPaths: string | Readonly<Record<string, string>> | undefined,
): void {
  const wasm = backend.env?.wasm;
  if (wasm === undefined) {
    return; // a shim may not model `env.wasm`; nothing to configure.
  }
  wasm.numThreads = threads;
  // No worker: works without cross-origin isolation and inside `node`'s WASM
  // run of the parity tool. Single-threaded is the documented default.
  wasm.proxy = false;
  if (wasmPaths !== undefined) {
    wasm.wasmPaths = wasmPaths;
  }
}

class WebSession implements RuntimeSession {
  readonly #backend: WebBackend;
  readonly #session: WebBackendSession;
  readonly #metadata: ModelMetadata;

  constructor(backend: WebBackend, session: WebBackendSession, metadata: ModelMetadata) {
    this.#backend = backend;
    this.#session = session;
    this.#metadata = metadata;
  }

  async run(input: RuntimeInput): Promise<RuntimeOutput> {
    const { mixture: mixtureName, reference: referenceName } = this.#metadata.inputNames;
    // Shapes are the validated buffer lengths, not constants: the exported graph
    // declares dynamic axes for both inputs.
    const feeds: Record<string, WebTensor> = {
      [mixtureName]: new this.#backend.Tensor('float32', input.mixture, [1, input.mixture.length]),
      [referenceName]: new this.#backend.Tensor('float32', input.reference, [
        1,
        input.reference.length,
      ]),
    };
    let outputs: Record<string, WebTensor>;
    try {
      outputs = await this.#session.run(feeds);
    } catch (cause) {
      throw new InferenceError(
        `onnxruntime-web inference failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        { cause, details: { modelPath: input.modelPath, revision: input.revision } },
      );
    }
    const target = outputs[this.#metadata.outputName];
    if (target === undefined) {
      throw new InferenceError(
        `onnxruntime-web returned no output named ${JSON.stringify(this.#metadata.outputName)}`,
        {
          details: {
            modelPath: input.modelPath,
            expected: this.#metadata.outputName,
            actual: Object.keys(outputs),
          },
        },
      );
    }
    return { audio: target.data, sampleRate: input.sampleRate };
  }
}

/**
 * `onnxruntime-web` (WASM) binding.
 *
 * One instance owns one session cache keyed by model revision, so a single
 * runtime shared by several consumers still creates each revision's session
 * exactly once.
 */
export class WebRuntime implements Runtime {
  readonly name = 'onnxruntime-web';
  readonly executionProviders: readonly string[];

  readonly #loadBackend: () => Promise<WebBackend> | WebBackend;
  readonly #loadModelBytes: ((request: SessionRequest) => Promise<Uint8Array> | Uint8Array) | undefined;
  readonly #wasmPaths: string | Readonly<Record<string, string>> | undefined;
  readonly #numThreads: number | undefined;

  readonly #sessions = new Map<string, Promise<WebSession>>();
  #initialized: Promise<WebBackend> | null = null;
  #version: string | null = null;
  #sessionsCreated = 0;

  constructor(options: WebRuntimeOptions = {}) {
    const providers = options.executionProviders ?? DEFAULT_WEB_EXECUTION_PROVIDERS;
    if (providers.length === 0 || providers.some((provider) => typeof provider !== 'string' || provider === '')) {
      throw new InferenceError('executionProviders must be a non-empty list of provider names', {
        details: { executionProviders: [...providers] },
      });
    }
    this.executionProviders = Object.freeze([...providers]);
    this.#loadBackend = options.loadBackend ?? loadWebBackend;
    this.#loadModelBytes = options.loadModelBytes;
    this.#wasmPaths = options.wasmPaths;
    this.#numThreads = options.numThreads;
  }

  /** Runtime version; `null` until `initialize()` has resolved the backend. */
  get version(): string | null {
    return this.#version;
  }

  /** Number of `InferenceSession` objects actually created (lazy-load signal). */
  get sessionsCreated(): number {
    return this.#sessionsCreated;
  }

  /** Revisions for which a session exists (created or in flight). */
  get cachedRevisions(): readonly string[] {
    return [...this.#sessions.keys()];
  }

  /** Load `onnxruntime-web` once and record its measured version. */
  async initialize(): Promise<void> {
    const backend = await this.#backend();
    const versions = backend.env?.versions ?? {};
    const version = versions['web'] ?? versions['common'];
    if (typeof version === 'string' && version.length > 0) {
      this.#version = version;
    }
  }

  async #backend(): Promise<WebBackend> {
    if (this.#initialized === null) {
      this.#initialized = Promise.resolve(this.#loadBackend());
    }
    return this.#initialized;
  }

  async createSession(request: SessionRequest): Promise<WebSession> {
    const cached = this.#sessions.get(request.revision);
    if (cached !== undefined) {
      return cached;
    }
    const pending = this.#createSession(request);
    this.#sessions.set(request.revision, pending);
    try {
      return await pending;
    } catch (cause) {
      // A failed creation must not poison the cache: a retry may succeed.
      if (this.#sessions.get(request.revision) === pending) {
        this.#sessions.delete(request.revision);
      }
      throw cause;
    }
  }

  async #createSession(request: SessionRequest): Promise<WebSession> {
    assertMetadataNames(request.metadata);
    if (this.#loadModelBytes === undefined) {
      throw new InferenceError(
        'WebRuntime needs `loadModelBytes` to obtain the verified model bytes; it never downloads a model by itself',
        { details: { modelPath: request.modelPath, revision: request.revision } },
      );
    }
    const backend = await this.#backend();
    const threads = normalizeThreads(request.threads, this.#numThreads ?? 1);
    let bytes: Uint8Array;
    try {
      bytes = toModelBytes(await this.#loadModelBytes(request), request);
    } catch (cause) {
      if (cause instanceof InferenceError) {
        throw cause;
      }
      throw new InferenceError(
        `could not read model bytes for ${request.modelPath}: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
        { cause, details: { modelPath: request.modelPath, revision: request.revision } },
      );
    }
    if (this.#version === null) {
      const versions = backend.env?.versions ?? {};
      const version = versions['web'] ?? versions['common'];
      if (typeof version === 'string' && version.length > 0) {
        this.#version = version;
      }
    }
    configureWasm(backend, threads, this.#wasmPaths);
    let session: WebBackendSession;
    try {
      session = await backend.InferenceSession.create(bytes, {
        executionProviders: [...this.executionProviders],
        intraOpNumThreads: threads,
        interOpNumThreads: 1,
      });
    } catch (cause) {
      throw new InferenceError(
        `onnxruntime-web could not create a session for ${request.modelPath}: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
        { cause, details: { modelPath: request.modelPath, revision: request.revision, threads } },
      );
    }
    assertGraphNames(session, request.metadata, request.modelPath);
    this.#sessionsCreated += 1;
    return new WebSession(backend, session, request.metadata);
  }

  /** Stateless entry point; routes through the same revision-keyed cache. */
  async run(input: RuntimeInput): Promise<RuntimeOutput> {
    const session = await this.createSession({
      modelPath: input.modelPath,
      revision: input.revision,
      threads: input.threads,
      metadata: input.metadata,
    });
    return session.run(input);
  }
}

/** Convenience factory used by browser callers and the `wesep-js/web` entry point. */
export function createWebRuntime(options: WebRuntimeOptions = {}): WebRuntime {
  return new WebRuntime(options);
}
