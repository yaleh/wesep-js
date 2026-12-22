/**
 * Default Node runtime binding — `onnxruntime-node` (docs/PLAN.md §4.2).
 *
 * Design constraints, each mirrored by a test or by the evidence tools:
 *
 *   - `InferenceSession` is created lazily, on the first `extract()`, and cached
 *     per model revision. A second call for the same revision reuses the cached
 *     session (`sessionsCreated` counts actual creations).
 *   - `executionProviders` defaults to `['cpu']`; the thread count is configured
 *     from the request and recorded by `WeSepExtractor.info()`.
 *   - Input/output tensor names are read from the verified package metadata and
 *     checked against the graph (`session.inputNames` / `session.outputNames`);
 *     nothing is guessed. Shapes are built from the validated sample buffers.
 *   - No network access and no writes outside the caller-provided model package.
 */

import { InferenceError } from '../errors.ts';
import type { ModelMetadata } from '../model.ts';
import type { Runtime, RuntimeInput, RuntimeOutput, RuntimeSession, SessionRequest } from './types.ts';

/** Execution providers used when the caller does not choose any. */
export const DEFAULT_EXECUTION_PROVIDERS = ['cpu'] as const;

export interface NodeRuntimeOptions {
  /** Backend providers, highest priority first. Defaults to `['cpu']`. */
  readonly executionProviders?: readonly string[];
}

/** Minimal structural view of `onnxruntime-node` — avoids a hard type dependency. */
interface OrtTensorLike {
  readonly data: Float32Array;
  readonly dims: readonly number[];
  readonly type: string;
}

interface OrtSessionLike {
  readonly inputNames: readonly string[];
  readonly outputNames: readonly string[];
  run(feeds: Record<string, OrtTensorLike>): Promise<Record<string, OrtTensorLike>>;
  release?(): Promise<void>;
}

interface OrtModuleLike {
  readonly InferenceSession: {
    create(modelPath: string, options?: Record<string, unknown>): Promise<OrtSessionLike>;
  };
  readonly Tensor: new (type: 'float32', data: Float32Array, dims: readonly number[]) => OrtTensorLike;
  readonly env?: { readonly versions?: Readonly<Record<string, string>> };
}

/** Package name kept in a variable so TypeScript does not require shipped typings. */
const ONNXRUNTIME_NODE = 'onnxruntime-node';

let cachedOrt: Promise<OrtModuleLike> | null = null;

async function loadOrt(): Promise<OrtModuleLike> {
  if (cachedOrt === null) {
    cachedOrt = (async () => {
      let imported: unknown;
      try {
        imported = await import(ONNXRUNTIME_NODE);
      } catch (cause) {
        throw new InferenceError(
          'onnxruntime-node is not installed; install it or pass a custom runtime to WeSepExtractor.load',
          { cause, details: { module: 'onnxruntime-node' } },
        );
      }
      const module = imported as { default?: OrtModuleLike } & OrtModuleLike;
      const ort = typeof module.InferenceSession?.create === 'function' ? module : module.default;
      if (ort === undefined || typeof ort.InferenceSession?.create !== 'function') {
        throw new InferenceError('onnxruntime-node did not expose InferenceSession.create', {
          details: { module: 'onnxruntime-node' },
        });
      }
      return ort;
    })().catch((cause: unknown) => {
      // Do not cache a failed import: a later install can recover.
      cachedOrt = null;
      throw cause;
    });
  }
  return cachedOrt;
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

function assertGraphNames(session: OrtSessionLike, metadata: ModelMetadata, modelPath: string): void {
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

class NodeSession implements RuntimeSession {
  readonly #ort: OrtModuleLike;
  readonly #session: OrtSessionLike;
  readonly #metadata: ModelMetadata;

  constructor(ort: OrtModuleLike, session: OrtSessionLike, metadata: ModelMetadata) {
    this.#ort = ort;
    this.#session = session;
    this.#metadata = metadata;
  }

  async run(input: RuntimeInput): Promise<RuntimeOutput> {
    const { mixture: mixtureName, reference: referenceName } = this.#metadata.inputNames;
    // Shapes are the validated buffer lengths, not constants: the exported graph
    // declares dynamic axes for both inputs.
    const feeds: Record<string, OrtTensorLike> = {
      [mixtureName]: new this.#ort.Tensor('float32', input.mixture, [1, input.mixture.length]),
      [referenceName]: new this.#ort.Tensor('float32', input.reference, [1, input.reference.length]),
    };
    let outputs: Record<string, OrtTensorLike>;
    try {
      outputs = await this.#session.run(feeds);
    } catch (cause) {
      throw new InferenceError(
        `onnxruntime-node inference failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        { cause, details: { modelPath: input.modelPath, revision: input.revision } },
      );
    }
    const target = outputs[this.#metadata.outputName];
    if (target === undefined) {
      throw new InferenceError(
        `onnxruntime-node returned no output named ${JSON.stringify(this.#metadata.outputName)}`,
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
 * `onnxruntime-node` binding.
 *
 * One instance owns one session cache keyed by model revision, so a single
 * runtime shared by several extractors still creates each revision's session
 * exactly once.
 */
export class NodeRuntime implements Runtime {
  readonly name = 'onnxruntime-node';
  readonly executionProviders: readonly string[];

  readonly #sessions = new Map<string, Promise<NodeSession>>();
  #initialized: Promise<OrtModuleLike> | null = null;
  #version: string | null = null;
  #sessionsCreated = 0;

  constructor(options: NodeRuntimeOptions = {}) {
    const providers = options.executionProviders ?? DEFAULT_EXECUTION_PROVIDERS;
    if (providers.length === 0 || providers.some((provider) => typeof provider !== 'string' || provider === '')) {
      throw new InferenceError('executionProviders must be a non-empty list of provider names', {
        details: { executionProviders: [...providers] },
      });
    }
    this.executionProviders = Object.freeze([...providers]);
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

  /** Load `onnxruntime-node` once and record its measured version. */
  async initialize(): Promise<void> {
    const ort = await this.#backend();
    const versions = ort.env?.versions ?? {};
    const version = versions['common'] ?? versions['node'];
    if (typeof version === 'string' && version.length > 0) {
      this.#version = version;
    }
  }

  async #backend(): Promise<OrtModuleLike> {
    if (this.#initialized === null) {
      this.#initialized = loadOrt();
    }
    return this.#initialized;
  }

  async createSession(request: SessionRequest): Promise<NodeSession> {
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

  async #createSession(request: SessionRequest): Promise<NodeSession> {
    assertMetadataNames(request.metadata);
    const ort = await this.#backend();
    if (this.#version === null) {
      const versions = ort.env?.versions ?? {};
      const version = versions['common'] ?? versions['node'];
      if (typeof version === 'string' && version.length > 0) {
        this.#version = version;
      }
    }
    const threads = Number.isInteger(request.threads) && request.threads > 0 ? request.threads : 1;
    let session: OrtSessionLike;
    try {
      session = await ort.InferenceSession.create(request.modelPath, {
        executionProviders: [...this.executionProviders],
        intraOpNumThreads: threads,
        interOpNumThreads: 1,
        graphOptimizationLevel: 'all',
      });
    } catch (cause) {
      throw new InferenceError(
        `onnxruntime-node could not create a session for ${request.modelPath}: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
        { cause, details: { modelPath: request.modelPath, revision: request.revision, threads } },
      );
    }
    assertGraphNames(session, request.metadata, request.modelPath);
    this.#sessionsCreated += 1;
    return new NodeSession(ort, session, request.metadata);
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

/** Convenience factory used by the default `WeSepExtractor.load()` path. */
export function createNodeRuntime(options: NodeRuntimeOptions = {}): NodeRuntime {
  return new NodeRuntime(options);
}
