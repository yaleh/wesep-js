/**
 * Model package parsing and integrity verification — docs/PLAN.md §4.3.
 *
 * A package is: `model.onnx`, `metadata.json`, `LICENSE`,
 * `THIRD_PARTY_NOTICES`, `sha256sums`. `sha256sums` is the authoritative
 * identity of the package: every listed file is re-hashed and a single mismatch
 * rejects the package. No network access and no implicit download happen here;
 * the caller installs the package and passes an absolute path.
 */

import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

import { WESEP_CHANNELS, WESEP_SAMPLE_RATE } from './audio.ts';
import { ModelIntegrityError, UnsupportedModelError } from './errors.ts';

/** Model families this runtime can execute. */
export const SUPPORTED_MODEL_FAMILIES = ['wesep-bsrnn-ecapa'] as const;

export type SupportedModelFamily = (typeof SUPPORTED_MODEL_FAMILIES)[number];

/** `metadata.json` schema (docs/PLAN.md §4.3), validated field by field. */
export interface ModelMetadata {
  readonly family: string;
  readonly sourceRevision: string;
  readonly checkpointSha256: string;
  readonly onnxSha256: string;
  readonly opset: number;
  readonly sampleRate: number;
  readonly channels: number;
  readonly referenceRequired: boolean;
  readonly referenceMinSeconds: number;
  readonly referenceMaxSeconds: number;
  readonly maxInputSeconds: number;
  readonly outputNormalization: string;
  readonly inputNames: { readonly mixture: string; readonly reference: string };
  readonly outputName: string;
}

/** A verified model package. Holding one means every hash matched. */
export interface ModelPackage {
  readonly modelDir: string;
  readonly metadataPath: string;
  readonly modelPath: string;
  readonly family: SupportedModelFamily;
  readonly metadata: ModelMetadata;
  /** Actual SHA-256 of every file listed in `sha256sums`. */
  readonly sha256: Readonly<Record<string, string>>;
}

const SHA256_HEX = /^[0-9a-f]{64}$/;
const SUMS_LINE = /^([0-9a-f]{64})[ \t]+\*?([^\r\n]+?)[ \t]*$/i;

/**
 * Load and verify a model package.
 *
 * @throws {ModelIntegrityError} package directory missing, required file
 *   missing, hash mismatch, malformed/absent `sha256sums`, or invalid metadata.
 * @throws {UnsupportedModelError} `family` outside {@link SUPPORTED_MODEL_FAMILIES}
 *   or an audio format other than 16 kHz mono.
 */
export async function loadModelPackage(modelDir: string): Promise<ModelPackage> {
  if (typeof modelDir !== 'string' || modelDir.length === 0) {
    throw new ModelIntegrityError(`modelDir must be a non-empty absolute path, got ${String(modelDir)}`, {
      details: { modelDir: String(modelDir) },
    });
  }
  if (!isAbsolute(modelDir)) {
    throw new ModelIntegrityError(`modelDir must be an absolute path, got ${modelDir}`, {
      details: { modelDir },
    });
  }

  const metadataPath = join(modelDir, 'metadata.json');
  const modelPath = join(modelDir, 'model.onnx');
  const sumsPath = join(modelDir, 'sha256sums');

  const dirInfo = await stat(modelDir).catch((cause: unknown) => {
    throw new ModelIntegrityError(`model package directory is missing or unreadable: ${modelDir}`, {
      cause,
      details: { modelDir },
    });
  });
  if (!dirInfo.isDirectory()) {
    throw new ModelIntegrityError(`model package path is not a directory: ${modelDir}`, {
      details: { modelDir },
    });
  }

  const sums = parseSha256Sums(await readPackageFile(modelDir, sumsPath, 'sha256sums'), sumsPath);
  const metadata = parseMetadata(await readPackageFile(modelDir, metadataPath, 'metadata.json'), metadataPath);

  const family = assertSupportedFamily(metadata, metadataPath);
  if (metadata.sampleRate !== WESEP_SAMPLE_RATE || metadata.channels !== WESEP_CHANNELS) {
    throw new UnsupportedModelError(
      `model ${metadata.family} declares an unsupported audio format: ` +
        `sampleRate=${metadata.sampleRate}, channels=${metadata.channels}` +
        ` (expected ${WESEP_SAMPLE_RATE} Hz mono)`,
      {
        details: {
          metadataPath,
          family: metadata.family,
          expectedSampleRate: WESEP_SAMPLE_RATE,
          sampleRate: metadata.sampleRate,
          expectedChannels: WESEP_CHANNELS,
          channels: metadata.channels,
        },
      },
    );
  }

  for (const required of ['model.onnx', 'metadata.json']) {
    if (sums[required] === undefined) {
      throw new ModelIntegrityError(`sha256sums does not pin ${required}: ${sumsPath}`, {
        details: { modelDir, sumsPath, missingEntry: required },
      });
    }
  }
  const pinnedModelHash = sums['model.onnx'];
  if (pinnedModelHash !== metadata.onnxSha256) {
    throw new ModelIntegrityError(
      `metadata.onnxSha256 does not match the pinned hash of model.onnx (metadata=${metadata.onnxSha256}, sums=${String(pinnedModelHash)})`,
      { details: { metadataPath, sumsPath, metadataHash: metadata.onnxSha256, pinnedHash: pinnedModelHash } },
    );
  }

  const actual: Record<string, string> = {};
  for (const [name, expected] of Object.entries(sums)) {
    const name2 = name;
    const expected2 = expected;
    let bytes: Buffer;
    try {
      bytes = await readFile(join(modelDir, name2));
    } catch (cause) {
      throw new ModelIntegrityError(`model package is incomplete: sha256sums pins ${name2} but it cannot be read`, {
        cause,
        details: { modelDir, file: name2 },
      });
    }
    if (name2 === 'model.onnx' && bytes.length === 0) {
      throw new ModelIntegrityError(`model package is corrupt: model.onnx is empty`, {
        details: { modelDir, modelPath },
      });
    }
    const digest = sha256Hex(bytes);
    if (digest !== expected2) {
      throw new ModelIntegrityError(
        `hash mismatch for ${name2}: sha256sums pins ${expected2}, file hashes to ${digest}`,
        { details: { modelDir, file: name2, expectedHash: expected2, actualHash: digest } },
      );
    }
    actual[name2] = digest;
  }

  return {
    modelDir,
    metadataPath,
    modelPath,
    family,
    metadata,
    sha256: Object.freeze(actual),
  };
}

/** SHA-256 of an in-memory buffer, lowercase hex. */
export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function readPackageFile(modelDir: string, path: string, label: string): Promise<Buffer> {
  try {
    return await readFile(path);
  } catch (cause) {
    throw new ModelIntegrityError(`model package is incomplete: cannot read ${label} in ${modelDir}`, {
      cause,
      details: { modelDir, file: label },
    });
  }
}

function parseSha256Sums(raw: Buffer, sumsPath: string): Record<string, string> {
  const sums: Record<string, string> = {};
  const lines = raw.toString('utf8').split(/\r?\n/);
  lines.forEach((line, index) => {
    if (line.trim() === '') return;
    const match = SUMS_LINE.exec(line);
    if (match === null) {
      throw new ModelIntegrityError(`sha256sums line ${index + 1} is malformed: ${sumsPath}`, {
        details: { sumsPath, line: index + 1, content: line },
      });
    }
    const hash = (match[1] ?? '').toLowerCase();
    const name = (match[2] ?? '').trim();
    if (!isSafeRelativeName(name)) {
      throw new ModelIntegrityError(`sha256sums line ${index + 1} names an unsafe path: ${name}`, {
        details: { sumsPath, line: index + 1, name },
      });
    }
    const previous = sums[name];
    if (previous !== undefined && previous !== hash) {
      throw new ModelIntegrityError(`sha256sums pins ${name} twice with different hashes`, {
        details: { sumsPath, name, first: previous, second: hash },
      });
    }
    sums[name] = hash;
  });
  if (Object.keys(sums).length === 0) {
    throw new ModelIntegrityError(`sha256sums is empty: ${sumsPath}`, { details: { sumsPath } });
  }
  return sums;
}

function isSafeRelativeName(name: string): boolean {
  if (name === '' || isAbsolute(name) || name.includes('\\')) return false;
  return name.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

function assertSupportedFamily(metadata: ModelMetadata, metadataPath: string): SupportedModelFamily {
  const family = SUPPORTED_MODEL_FAMILIES.find((candidate) => candidate === metadata.family);
  if (family === undefined) {
    throw new UnsupportedModelError(
      `unsupported model family ${JSON.stringify(metadata.family)}; supported: ${SUPPORTED_MODEL_FAMILIES.join(', ')}`,
      {
        details: { metadataPath, family: metadata.family, supportedFamilies: [...SUPPORTED_MODEL_FAMILIES] },
      },
    );
  }
  return family;
}

function parseMetadata(raw: Buffer, metadataPath: string): ModelMetadata {
  const text = raw.toString('utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    throw new ModelIntegrityError(`metadata.json is not valid JSON: ${metadataPath}`, {
      cause,
      details: { metadataPath },
    });
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new ModelIntegrityError(`metadata.json must be a JSON object: ${metadataPath}`, {
      details: { metadataPath },
    });
  }
  const obj = parsed as Record<string, unknown>;

  const metadata: ModelMetadata = {
    family: requireString(obj, 'family', metadataPath),
    sourceRevision: requireString(obj, 'sourceRevision', metadataPath),
    checkpointSha256: requireSha256(obj, 'checkpointSha256', metadataPath),
    onnxSha256: requireSha256(obj, 'onnxSha256', metadataPath),
    opset: requirePositiveInteger(obj, 'opset', metadataPath),
    sampleRate: requirePositiveNumber(obj, 'sampleRate', metadataPath),
    channels: requirePositiveInteger(obj, 'channels', metadataPath),
    referenceRequired: requireBoolean(obj, 'referenceRequired', metadataPath),
    referenceMinSeconds: requirePositiveNumber(obj, 'referenceMinSeconds', metadataPath),
    referenceMaxSeconds: requirePositiveNumber(obj, 'referenceMaxSeconds', metadataPath),
    maxInputSeconds: requirePositiveNumber(obj, 'maxInputSeconds', metadataPath),
    outputNormalization: requireString(obj, 'outputNormalization', metadataPath),
    inputNames: requireInputNames(obj, metadataPath),
    outputName: requireString(obj, 'outputName', metadataPath),
  };

  if (metadata.referenceMinSeconds > metadata.referenceMaxSeconds) {
    throw new ModelIntegrityError(
      `metadata.referenceMinSeconds (${metadata.referenceMinSeconds}) exceeds referenceMaxSeconds (${metadata.referenceMaxSeconds})`,
      { details: { metadataPath } },
    );
  }

  return metadata;
}

function fieldError(metadataPath: string, field: string, expectation: string, value: unknown): ModelIntegrityError {
  return new ModelIntegrityError(`metadata.json field ${field} ${expectation} (got ${String(value)})`, {
    details: { metadataPath, field, value: value === undefined ? 'undefined' : String(value) },
  });
}

function requireString(obj: Record<string, unknown>, field: string, metadataPath: string): string {
  const value = obj[field];
  if (typeof value !== 'string' || value.length === 0) {
    throw fieldError(metadataPath, field, 'must be a non-empty string', value);
  }
  return value;
}

function requireBoolean(obj: Record<string, unknown>, field: string, metadataPath: string): boolean {
  const value = obj[field];
  if (typeof value !== 'boolean') {
    throw fieldError(metadataPath, field, 'must be a boolean', value);
  }
  return value;
}

function requirePositiveNumber(obj: Record<string, unknown>, field: string, metadataPath: string): number {
  const value = obj[field];
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw fieldError(metadataPath, field, 'must be a positive finite number', value);
  }
  return value;
}

function requirePositiveInteger(obj: Record<string, unknown>, field: string, metadataPath: string): number {
  const value = requirePositiveNumber(obj, field, metadataPath);
  if (!Number.isInteger(value)) {
    throw fieldError(metadataPath, field, 'must be an integer', value);
  }
  return value;
}

function requireSha256(obj: Record<string, unknown>, field: string, metadataPath: string): string {
  const value = requireString(obj, field, metadataPath).toLowerCase();
  if (!SHA256_HEX.test(value)) {
    throw fieldError(metadataPath, field, 'must be a 64-character lowercase hex SHA-256', value);
  }
  return value;
}

function requireInputNames(obj: Record<string, unknown>, metadataPath: string): { mixture: string; reference: string } {
  const value = obj['inputNames'];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw fieldError(metadataPath, 'inputNames', 'must be an object with mixture/reference names', value);
  }
  const names = value as Record<string, unknown>;
  return {
    mixture: requireString(names, 'mixture', metadataPath),
    reference: requireString(names, 'reference', metadataPath),
  };
}
