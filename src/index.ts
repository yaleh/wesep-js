/**
 * Public API (docs/PLAN.md §5).
 *
 * Error taxonomy — six classes, mutually exclusive, discriminated by `code`:
 *   ModelIntegrityError, UnsupportedModelError, InvalidAudioError,
 *   ReferenceLengthError, InputTooLongError, InferenceError
 */

export {
  ModelIntegrityError,
  UnsupportedModelError,
  InvalidAudioError,
  ReferenceLengthError,
  InputTooLongError,
  InferenceError,
} from './errors.ts';
export type { WeSepErrorCode, WeSepErrorOptions } from './errors.ts';

export { WESEP_SAMPLE_RATE, WESEP_CHANNELS, validateAudio, durationSeconds } from './audio.ts';
export type { ValidateAudioOptions } from './audio.ts';

export { loadModelPackage, sha256Hex, SUPPORTED_MODEL_FAMILIES } from './model.ts';
export type { ModelMetadata, ModelPackage, SupportedModelFamily } from './model.ts';

export { WeSepExtractor } from './extractor.ts';
export type { LoadOptions, ExtractOptions, ExtractResult, ExtractorInfo } from './extractor.ts';

export {
  analyzeSeparationQuality,
  SEPARATION_QUALITY_VERSION,
  SILENT_RMS,
  ATTENUATION_RATIO,
  NO_OP_RESIDUAL_FRACTION,
  POLARITY_EPS,
  DEFAULT_PRESENCE_BASIS,
} from './quality.ts';
export type {
  SeparationQuality,
  SeparationEvidence,
  SimilarityReading,
  TargetPresence,
  OutputPolarity,
  PresenceEvaluation,
  PresenceEvaluator,
  QualityOptions,
} from './quality.ts';

export { NodeRuntime, createNodeRuntime, DEFAULT_EXECUTION_PROVIDERS } from './runtime/node.ts';
export type { NodeRuntimeOptions } from './runtime/node.ts';
export type {
  Runtime,
  RuntimeInput,
  RuntimeOutput,
  RuntimeSession,
  SessionRequest,
} from './runtime/types.ts';
