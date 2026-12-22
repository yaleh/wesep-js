/**
 * Inference runtime interface (docs/PLAN.md §4.2).
 *
 * The production binding (`runtime/node.ts`, onnxruntime-node) is the default;
 * tests inject a deterministic fake runtime so that failure and malformed-output
 * paths are exercised without a model download.
 *
 * Session lifecycle: `InferenceSession` creation is expensive and must be cached
 * per model revision (docs/PLAN.md §4.2). A runtime MAY expose `createSession`,
 * which returns a session bound to one verified model package and is expected to
 * return the cached session for a revision it has already created. Runtimes that
 * only expose `run` stay supported: the extractor falls back to `run` directly.
 */

import type { ModelMetadata } from '../model.ts';

export interface RuntimeInput {
  /** 16 kHz mono mixture, validated by the extractor. */
  readonly mixture: Float32Array;
  /** 16 kHz mono reference, validated by the extractor. */
  readonly reference: Float32Array;
  readonly sampleRate: number;
  /** Verified package metadata (tensor names, opset, normalization, …). */
  readonly metadata: ModelMetadata;
  readonly threads: number;
  /** Absolute path to the verified `model.onnx` (session-backed runtimes). */
  readonly modelPath: string;
  /** Model revision (`metadata.sourceRevision`); the session cache key. */
  readonly revision: string;
}

export interface RuntimeOutput {
  /** Extracted target waveform; must be finite and match the mixture length. */
  readonly audio: ArrayLike<number>;
  /** Optional declared sample rate; when present it must be 16 kHz. */
  readonly sampleRate?: number;
}

/** A verified model package bound to a runtime backend, before any inference. */
export interface SessionRequest {
  /** Absolute path to the verified `model.onnx`. */
  readonly modelPath: string;
  /** Model revision (`metadata.sourceRevision`). */
  readonly revision: string;
  /** Effective thread count to configure on the backend. */
  readonly threads: number;
  /** Verified package metadata; tensor names come from here, never guessed. */
  readonly metadata: ModelMetadata;
}

/** One inference session, reusable across calls for the same model revision. */
export interface RuntimeSession {
  run(input: RuntimeInput): Promise<RuntimeOutput> | RuntimeOutput;
}

export interface Runtime {
  /** Stable runtime identity, surfaced by `extractor.info()`. */
  readonly name: string;
  /** Runtime version, surfaced by `extractor.info()`; null until resolved. */
  readonly version?: string | null;
  /**
   * Optional one-time backend preparation (e.g. loading the native module).
   * `WeSepExtractor.load()` awaits it once, before any session is created.
   */
  initialize?(): Promise<void>;
  /**
   * Optional session factory. Implementations MUST return the cached session for
   * a revision they have already created; the extractor calls it on every
   * `extract()`, so creation count is the lazy-loading signal.
   */
  createSession?(request: SessionRequest): Promise<RuntimeSession> | RuntimeSession;
  /** Stateless inference path; used when `createSession` is absent. */
  run(input: RuntimeInput): Promise<RuntimeOutput> | RuntimeOutput;
}
