/**
 * `WeSepExtractor` — model loading + fail-closed extraction pipeline.
 *
 * Validation order (each failure rejects; nothing is truncated, swallowed or
 * replaced by the original mixture):
 *
 *   1. mixture/reference format           -> InvalidAudioError
 *   2. reference duration window          -> ReferenceLengthError
 *   3. mixture length <= maxInputSeconds  -> InputTooLongError (runtime never called)
 *   4. runtime.run(...) + output shape    -> InferenceError
 */

import { availableParallelism } from 'node:os';

import { WESEP_SAMPLE_RATE, durationSeconds, validateAudio } from './audio.ts';
import { InferenceError, InputTooLongError, ReferenceLengthError } from './errors.ts';
import { loadModelPackage, type ModelPackage, type SupportedModelFamily } from './model.ts';
import { analyzeSeparationQuality, type SeparationQuality } from './quality.ts';
import { NodeRuntime } from './runtime/node.ts';
import type { Runtime, RuntimeInput, RuntimeOutput } from './runtime/types.ts';

export interface LoadOptions {
  /** Absolute path to a verified model package (docs/PLAN.md §4.3). */
  readonly modelDir: string;
  /**
   * Inference backend. Defaults to the `onnxruntime-node` binding; tests and
   * embedders inject a deterministic fake instead.
   */
  readonly runtime?: Runtime;
  /** Requested thread count (default 1); read back by {@link ExtractorInfo}. */
  readonly threads?: number;
  /** Override the metadata reference window minimum. */
  readonly referenceMinSeconds?: number;
  /** Override the metadata reference window maximum. */
  readonly referenceMaxSeconds?: number;
  /** Override the metadata mixture length cap. */
  readonly maxInputSeconds?: number;
}

export interface ExtractOptions {
  /** 16 kHz mono mixture waveform. */
  readonly mixture: ArrayLike<number>;
  /** 16 kHz mono reference waveform, within the configured window. */
  readonly reference: ArrayLike<number>;
  /** Declared sample rate of both buffers (must be 16000). */
  readonly sampleRate?: number;
  /** Declared channel count of both buffers (must be 1). */
  readonly channels?: number;
}

export interface ExtractResult {
  /** Extracted target waveform (finite, same length as the mixture). */
  readonly audio: Float32Array;
  readonly sampleRate: number;
  readonly durationSeconds: number;
  /**
   * Versioned separation-quality diagnostics (output/input similarity, polarity
   * and target-presence state). These are evidence only: they never change
   * `audio`, and `targetPresence` is `'unknown'` unless a calibrated evaluator
   * is supplied — the default path never claims the target is present/absent.
   */
  readonly quality: SeparationQuality;
}

export interface ExtractorInfo {
  readonly modelDir: string;
  readonly family: SupportedModelFamily;
  readonly sourceRevision: string;
  readonly modelSha256: string;
  readonly opset: number;
  readonly outputNormalization: string;
  /** Effective thread count configured on the backend (<= `requestedThreads`). */
  readonly threads: number;
  /** Thread count the caller asked for. */
  readonly requestedThreads: number;
  readonly runtime: { readonly name: string; readonly version: string | null };
  readonly limits: {
    readonly referenceMinSeconds: number;
    readonly referenceMaxSeconds: number;
    readonly maxInputSeconds: number;
  };
}

interface ResolvedLimits {
  readonly referenceMinSeconds: number;
  readonly referenceMaxSeconds: number;
  readonly maxInputSeconds: number;
}

export class WeSepExtractor {
  readonly #pkg: ModelPackage;
  readonly #runtime: Runtime;
  readonly #requestedThreads: number;
  readonly #threads: number;
  readonly #limits: ResolvedLimits;

  private constructor(
    pkg: ModelPackage,
    runtime: Runtime,
    requestedThreads: number,
    threads: number,
    limits: ResolvedLimits,
  ) {
    this.#pkg = pkg;
    this.#runtime = runtime;
    this.#requestedThreads = requestedThreads;
    this.#threads = threads;
    this.#limits = limits;
  }

  /** Verify the model package and bind a runtime. Never downloads anything. */
  static async load(options: LoadOptions): Promise<WeSepExtractor> {
    if (typeof options !== 'object' || options === null) {
      // A call-shape error, not a data error: reported as a plain TypeError so
      // the six-class taxonomy stays reserved for domain failures.
      throw new TypeError('WeSepExtractor.load requires { modelDir } and an optional runtime');
    }
    const pkg = await loadModelPackage(options.modelDir);
    const runtime = options.runtime ?? new NodeRuntime();
    if (typeof runtime !== 'object' || runtime === null || typeof runtime.run !== 'function') {
      throw new InferenceError('runtime must implement run(input); no inference can be performed', {
        details: { modelDir: options.modelDir },
      });
    }
    const requestedThreads = options.threads ?? 1;
    if (!Number.isInteger(requestedThreads) || requestedThreads <= 0) {
      throw new InferenceError(`threads must be a positive integer, got ${String(options.threads)}`, {
        details: { threads: String(options.threads) },
      });
    }
    // The effective value is what the backend is actually configured with; it
    // never exceeds the request and is always at least one thread.
    const threads = Math.max(1, Math.min(requestedThreads, availableParallelism()));
    if (typeof runtime.initialize === 'function') {
      await runtime.initialize();
    }
    const metadata = pkg.metadata;
    const limits: ResolvedLimits = {
      referenceMinSeconds: options.referenceMinSeconds ?? metadata.referenceMinSeconds,
      referenceMaxSeconds: options.referenceMaxSeconds ?? metadata.referenceMaxSeconds,
      maxInputSeconds: options.maxInputSeconds ?? metadata.maxInputSeconds,
    };
    if (limits.referenceMinSeconds > limits.referenceMaxSeconds) {
      throw new ReferenceLengthError(
        `configured reference window is empty: [${limits.referenceMinSeconds}, ${limits.referenceMaxSeconds}] s`,
        { details: { ...limits } },
      );
    }
    if (!(limits.maxInputSeconds > 0) || !Number.isFinite(limits.maxInputSeconds)) {
      throw new InputTooLongError(`configured maxInputSeconds must be a positive number, got ${limits.maxInputSeconds}`, {
        details: { maxInputSeconds: limits.maxInputSeconds },
      });
    }
    return new WeSepExtractor(pkg, runtime, requestedThreads, threads, limits);
  }

  /** Actual runtime identity, as required by docs/PLAN.md §5 (`info()`). */
  info(): ExtractorInfo {
    return {
      modelDir: this.#pkg.modelDir,
      family: this.#pkg.family,
      sourceRevision: this.#pkg.metadata.sourceRevision,
      modelSha256: this.#pkg.sha256['model.onnx'] ?? this.#pkg.metadata.onnxSha256,
      opset: this.#pkg.metadata.opset,
      outputNormalization: this.#pkg.metadata.outputNormalization,
      threads: this.#threads,
      requestedThreads: this.#requestedThreads,
      runtime: { name: this.#runtime.name, version: this.#runtime.version ?? null },
      limits: { ...this.#limits },
    };
  }

  /**
   * Extract the target speaker.
   *
   * Rejects with a structured error on any invalid input or unusable runtime
   * output; never resolves with the input mixture as a fallback.
   */
  async extract(options: ExtractOptions): Promise<ExtractResult> {
    if (typeof options !== 'object' || options === null) {
      throw new TypeError('extract requires { mixture, reference }');
    }
    const sampleRate = options.sampleRate ?? WESEP_SAMPLE_RATE;
    const channels = options.channels ?? 1;

    const mixture = validateAudio(options.mixture, { sampleRate, channels, label: 'mixture' });
    const reference = validateAudio(options.reference, { sampleRate, channels, label: 'reference' });

    const referenceSeconds = durationSeconds(reference.length);
    if (
      referenceSeconds < this.#limits.referenceMinSeconds ||
      referenceSeconds > this.#limits.referenceMaxSeconds
    ) {
      throw new ReferenceLengthError(
        `reference is ${referenceSeconds.toFixed(3)} s; must be within ` +
          `[${this.#limits.referenceMinSeconds}, ${this.#limits.referenceMaxSeconds}] s`,
        {
          details: {
            referenceSeconds,
            referenceSamples: reference.length,
            referenceMinSeconds: this.#limits.referenceMinSeconds,
            referenceMaxSeconds: this.#limits.referenceMaxSeconds,
          },
        },
      );
    }

    const maxMixtureSamples = Math.floor(this.#limits.maxInputSeconds * WESEP_SAMPLE_RATE);
    if (mixture.length > maxMixtureSamples) {
      throw new InputTooLongError(
        `mixture is ${durationSeconds(mixture.length).toFixed(3)} s (${mixture.length} samples); ` +
          `maxInputSeconds=${this.#limits.maxInputSeconds} (${maxMixtureSamples} samples). ` +
          `Slicing is the caller's responsibility; this library never truncates.`,
        {
          details: {
            mixtureSeconds: durationSeconds(mixture.length),
            mixtureSamples: mixture.length,
            maxInputSeconds: this.#limits.maxInputSeconds,
            maxMixtureSamples,
          },
        },
      );
    }

    const input: RuntimeInput = {
      mixture,
      reference,
      sampleRate: WESEP_SAMPLE_RATE,
      metadata: this.#pkg.metadata,
      threads: this.#threads,
      modelPath: this.#pkg.modelPath,
      revision: this.#pkg.metadata.sourceRevision,
    };

    let output: RuntimeOutput;
    try {
      // Session-backed runtimes create their InferenceSession lazily and cache it
      // per model revision; runtimes without a session factory are called directly.
      if (typeof this.#runtime.createSession === 'function') {
        const session = await this.#runtime.createSession({
          modelPath: input.modelPath,
          revision: input.revision,
          threads: input.threads,
          metadata: input.metadata,
        });
        if (typeof session !== 'object' || session === null || typeof session.run !== 'function') {
          throw new InferenceError(`runtime ${this.#runtime.name} returned an invalid session`, {
            details: { runtime: this.#runtime.name, revision: input.revision },
          });
        }
        output = await session.run(input);
      } else {
        output = await this.#runtime.run(input);
      }
    } catch (cause) {
      if (cause instanceof InferenceError) {
        throw cause;
      }
      throw new InferenceError(
        `runtime ${this.#runtime.name} failed: ${cause instanceof Error ? cause.message : String(cause)}`,
        { cause, details: { runtime: this.#runtime.name, mixtureSamples: mixture.length } },
      );
    }

    return this.#toResult(output, mixture);
  }

  #toResult(output: RuntimeOutput, mixture: Float32Array): ExtractResult {
    const expectedSamples = mixture.length;
    const runtimeName = this.#runtime.name;
    if (typeof output !== 'object' || output === null) {
      throw new InferenceError(`runtime ${runtimeName} returned no output object`, {
        details: { runtime: runtimeName },
      });
    }
    const audio = output.audio;
    if (audio === null || audio === undefined || typeof (audio as ArrayLike<number>).length !== 'number') {
      throw new InferenceError(`runtime ${runtimeName} returned no audio buffer`, {
        details: { runtime: runtimeName },
      });
    }
    const declaredRate = output.sampleRate;
    if (declaredRate !== undefined && declaredRate !== WESEP_SAMPLE_RATE) {
      throw new InferenceError(
        `runtime ${runtimeName} returned sampleRate=${String(declaredRate)}, expected ${WESEP_SAMPLE_RATE}`,
        { details: { runtime: runtimeName, sampleRate: String(declaredRate) } },
      );
    }
    if (audio.length !== expectedSamples) {
      throw new InferenceError(
        `runtime ${runtimeName} returned ${audio.length} samples for a ${expectedSamples}-sample mixture`,
        { details: { runtime: runtimeName, expectedSamples, actualSamples: audio.length } },
      );
    }
    const result = new Float32Array(expectedSamples);
    for (let i = 0; i < expectedSamples; i += 1) {
      const value = audio[i];
      if (value === undefined || typeof value !== 'number' || !Number.isFinite(value)) {
        throw new InferenceError(
          `runtime ${runtimeName} returned a non-finite sample at index ${i} (${String(value)})`,
          { details: { runtime: runtimeName, index: i, value: value === undefined ? 'undefined' : String(value) } },
        );
      }
      result[i] = value;
    }
    // Diagnostics are computed from the already-validated mixture and output:
    // `analyzeSeparationQuality` is a pure function over finite equal-length
    // buffers, so it cannot change the raw audio or reclassify an inference
    // failure. `targetPresence` stays `'unknown'` by default (no calibrated
    // evaluator is bundled), so amplitude alone is never presented as a
    // presence/absence verdict.
    const quality = analyzeSeparationQuality(mixture, result);
    return {
      audio: result,
      sampleRate: WESEP_SAMPLE_RATE,
      durationSeconds: durationSeconds(expectedSamples),
      quality,
    };
  }
}
