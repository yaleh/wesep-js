/**
 * Browser entry point — `wesep-js/web` (docs/PLAN.md §4.2 / Phase C).
 *
 * This subpath is the independent browser surface: it exports the
 * `onnxruntime-web` (WASM) binding plus the environment-free pieces of the
 * library (error taxonomy, audio validation, metadata types).
 *
 * It deliberately does **not** export `WeSepExtractor`, `loadModelPackage` or
 * `NodeRuntime`: those rely on `node:fs` / `node:crypto` / a filesystem model
 * path, and the main `wesep-js` entry point keeps its Node semantics unchanged.
 * A browser caller verifies/loads the model itself and supplies the bytes
 * through `WebRuntimeOptions.loadModelBytes`; WASM assets come from the
 * installed package or an explicit `wasmPaths` — nothing is downloaded here.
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

export {
  WESEP_SAMPLE_RATE,
  WESEP_CHANNELS,
  validateAudio,
  decodeWav,
  encodeWav,
  durationSeconds,
} from './audio.ts';
export type { ValidateAudioOptions, WavAudio } from './audio.ts';

/**
 * Metadata types only: `model.ts` imports `node:crypto` / `node:fs`, so the
 * browser entry point never binds its runtime code (type-only exports are
 * erased at build time).
 */
export type { ModelMetadata, SupportedModelFamily } from './model.ts';

export {
  WebRuntime,
  createWebRuntime,
  DEFAULT_WEB_EXECUTION_PROVIDERS,
} from './runtime/web.ts';
export type {
  WebBackend,
  WebBackendSession,
  WebRuntimeOptions,
  WebTensor,
} from './runtime/web.ts';
export type {
  Runtime,
  RuntimeInput,
  RuntimeOutput,
  RuntimeSession,
  SessionRequest,
} from './runtime/types.ts';
