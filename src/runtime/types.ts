/**
 * Inference runtime interface (docs/PLAN.md §4.2).
 *
 * The production binding (`runtime/node.ts`, onnxruntime-node) lands with the
 * parity milestone; tests inject a deterministic fake runtime so that failure
 * and malformed-output paths are exercised without a model download.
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
}

export interface RuntimeOutput {
  /** Extracted target waveform; must be finite and match the mixture length. */
  readonly audio: ArrayLike<number>;
  /** Optional declared sample rate; when present it must be 16 kHz. */
  readonly sampleRate?: number;
}

export interface Runtime {
  /** Stable runtime identity, surfaced by `extractor.info()`. */
  readonly name: string;
  /** Runtime version, surfaced by `extractor.info()`. */
  readonly version?: string;
  run(input: RuntimeInput): Promise<RuntimeOutput> | RuntimeOutput;
}
