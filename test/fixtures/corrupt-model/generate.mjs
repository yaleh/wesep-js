#!/usr/bin/env node
/**
 * Regenerate the deliberately corrupted model package fixture.
 *
 * The package is internally inconsistent on purpose: `sha256sums` and
 * `metadata.onnxSha256` pin the pristine bytes, while the committed
 * `model.onnx` has exactly one byte flipped. Loading it through the public API
 * must therefore reject with `ModelIntegrityError` (`details.file ===
 * 'model.onnx'`) before any inference session is created.
 *
 * Deterministic: running this script twice writes byte-identical files, so the
 * committed fixture can be regenerated and diffed rather than hand-edited.
 * The fixture contains no model weights and is never executed by a runtime.
 *
 * Usage (from the repo root): node test/fixtures/corrupt-model/generate.mjs
 */

import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Bytes the package *claims* to contain; never written to `model.onnx` as-is. */
const PRISTINE_MODEL = Buffer.from(
  'wesep corrupt-model fixture — pristine bytes that are never executed\n',
);

const metadata = {
  family: 'wesep-bsrnn-ecapa',
  sourceRevision: 'fixture-corrupt-0001',
  checkpointSha256: 'f'.repeat(64),
  onnxSha256: sha256(PRISTINE_MODEL),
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

const metadataBytes = Buffer.from(`${JSON.stringify(metadata, null, 2)}\n`);

// Exactly one tampered byte: the package identity no longer matches its bytes.
const corrupted = Buffer.from(PRISTINE_MODEL);
corrupted[corrupted.length - 1] ^= 0xff;

const sums = [
  `${sha256(PRISTINE_MODEL)}  model.onnx`,
  `${sha256(metadataBytes)}  metadata.json`,
].join('\n');

writeFileSync(join(here, 'metadata.json'), metadataBytes);
writeFileSync(join(here, 'sha256sums'), `${sums}\n`);
writeFileSync(join(here, 'model.onnx'), corrupted);

process.stdout.write(
  `corrupt-model fixture written: model.onnx is not its pinned sha256 ` +
    `(${sha256(PRISTINE_MODEL)})\n`,
);
