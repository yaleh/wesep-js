#!/usr/bin/env node
/**
 * Multi-reference speaker-embedding fusion evaluation runner
 * (task `gap-wesep-multireference-embedding-eval`).
 *
 * This is a PRIVATE, offline experiment. It consumes:
 *
 *   --manifest     a frozen `wesep-multireference/manifest@1` describing each
 *                  target, its confirmed same-target reference candidates, a
 *                  wrong-speaker control and (optionally) the mixture sources
 *   --model        a verified full-graph model package (`WeSepExtractor.load`)
 *   --private-work a repo-EXTERNAL directory holding the private checkpoint /
 *                  config / source material, the split ONNX graphs and the
 *                  pre-registered parity report
 *   --audio-dir    a repo-EXTERNAL directory for derived audio (never committed)
 *   --out          the evidence JSON to write (repo-relative inside the checkout)
 *
 * The repo receives the JSON evidence ONLY: never audio samples, never an
 * embedding array (the runner calls `assertNoPrivatePayload` before writing).
 *
 * Fail-closed contract: the embedding-fusion arm is `not_evaluable` unless the
 * frontend / encoder / separator split graphs, the checkpoint / config / source
 * material and the pre-registered full-vs-split parity result are all present
 * and verified. Waveform concatenation is recorded as its own arm and is never
 * presented as an embedding-fusion result. A blocked experiment is a result,
 * not a failure: it exits 0 with `conclusion.status = "not_evaluable"` and
 * names every missing artifact.
 *
 * Usage:
 *   node tools/evidence/run-multireference.mjs \
 *     --manifest   /private/multireference/manifest.json \
 *     --model      /private/models/wesep-bsrnn-ecapa \
 *     --private-work /private/multireference/work \
 *     --out        evidence/cli/multireference-evaluation.json \
 *     --audio-dir  /private/multireference/audio
 *
 * Optional:
 *   --threads <n>   inference threads (default 1)
 *   --repeat <n>    run the experiment n times to prove reproducibility (default 1)
 *   --help          print this help and exit 0
 *
 * Exit codes:
 *   0  evidence written (whether the experiment ran or was not_evaluable)
 *   2  usage or identity refusal (stable "CAUSE=" line on stderr)
 *   1  unexpected failure
 */

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { decodeWav, encodeWav, WESEP_SAMPLE_RATE } from '../../src/audio.ts';
import { WeSepExtractor } from '../../src/extractor.ts';
import {
  MANIFEST_SCHEMA,
  REQUIRED_MATERIAL,
  SCHEMA,
  SPLIT_STAGES,
  WAVEFORM_CONCAT_MAX_SECONDS,
  WAVEFORM_CONCAT_MIN_SECONDS,
  assessSplitReadiness,
  assertNoPrivatePayload,
  buildConclusion,
  buildFusionArms,
  buildPerformanceArms,
  classifyReferenceGroups,
  fuseEmbeddings,
  isSha256Hex,
  summarizeReferenceGroups,
} from './multireference.mjs';
import {
  buildEqualRmsOverlap,
  buildSequential,
  siSdrDb,
  summarizeSequential,
  summarizeSyntheticOverlap,
  summarizeTargetAbsent,
} from './target_absent.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TASK_ID = 'gap-wesep-multireference-embedding-eval';
const SPLIT_CONTRACT_SCHEMA = 'wesep-split/contract@1';

const HELP = `Multi-reference speaker-embedding fusion evaluation runner (${TASK_ID})

Usage:
  node tools/evidence/run-multireference.mjs --manifest <file> --model <dir> --private-work <dir> --out <file> --audio-dir <dir>

Required arguments:
  --manifest <file>       frozen wesep-multireference/manifest@1 (repo-external)
  --model <dir>           verified full-graph model package directory (absolute)
  --private-work <dir>    repo-external working dir: checkpoint/config/source material,
                          split ONNX graphs, split.json contract and parity report
  --out <file>            evidence JSON to write (repo-relative inside this checkout is fine)
  --audio-dir <dir>       repo-external output dir for derived audio (never committed)

Optional arguments:
  --threads <n>           inference threads (default 1)
  --repeat <n>            run the experiment n times to prove reproducibility (default 1)
  --help                  print this help and exit 0

Arms:
  SINGLE_REFERENCE       each confirmed same-target reference scored on its own
  WAVEFORM_CONCAT        confirmed same-target references concatenated into one waveform
                         (${WAVEFORM_CONCAT_MIN_SECONDS}-${WAVEFORM_CONCAT_MAX_SECONDS} s reference window)
  EMBEDDING_FUSION       private encoder -> L2-normalized-mean embedding fusion -> separator
  WRONG_SPEAKER_CONTROL  a different speaker / unrelated reference; never a fusion candidate
  P0_C_ONLY              target presented alone
  P1_B_ONLY              target absent: false-keep / residual energy, NEVER SI-SDRi
  P2_B_TO_C              interferer -> silence gap -> target, sequentially
  P3_SYNTHETIC_OVERLAP   synthetic equal-RMS overlap (synthetic: true)

Fail-closed: if the split graphs, the checkpoint/config/source material or the
parity result are missing, the embedding-fusion arm is recorded as
not_evaluable and every missing artifact is named. The runner exits 0 with
conclusion.status = "not_evaluable" — it never fabricates a reading.

Exit codes:
  0  evidence written (ran or not_evaluable)
  2  usage or identity refusal (stable "CAUSE=" line on stderr)
  1  unexpected failure
`;

function fail(cause, message, code = 2) {
  console.error(`CAUSE=${cause} — ${message}`);
  process.exit(code);
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function sha256Float32(samples) {
  const copy = new Float32Array(samples.length);
  copy.set(samples);
  return sha256(Buffer.from(copy.buffer));
}

function isInsideRepo(path) {
  const rel = relative(REPO_ROOT, resolve(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function repoRelativeOrAbsolute(path) {
  const rel = relative(REPO_ROOT, resolve(path));
  return rel.startsWith('..') || isAbsolute(rel) ? resolve(path) : rel;
}

function resolvePrivate(privateWork, declared) {
  if (typeof declared !== 'string' || declared.length === 0) return null;
  return isAbsolute(declared) ? declared : join(privateWork, declared);
}

function parseOptions() {
  let values;
  try {
    ({ values } = parseArgs({
      allowPositionals: false,
      options: {
        manifest: { type: 'string' },
        model: { type: 'string' },
        'private-work': { type: 'string' },
        out: { type: 'string' },
        'audio-dir': { type: 'string' },
        threads: { type: 'string', default: '1' },
        repeat: { type: 'string', default: '1' },
        help: { type: 'boolean', default: false },
      },
    }));
  } catch (error) {
    fail('unknown-argument', error instanceof Error ? error.message : String(error));
  }
  if (values.help) {
    process.stdout.write(HELP);
    process.exit(0);
  }
  const required = [
    ['manifest', '--manifest'],
    ['model', '--model'],
    ['private-work', '--private-work'],
    ['out', '--out'],
    ['audio-dir', '--audio-dir'],
  ];
  for (const [key, flag] of required) {
    if (typeof values[key] !== 'string' || values[key].length === 0) {
      fail('missing-argument', `${flag} is required`);
    }
  }
  const threads = Number.parseInt(values.threads, 10);
  if (!Number.isInteger(threads) || threads <= 0) {
    fail('invalid-argument', `--threads must be a positive integer, got ${values.threads}`);
  }
  const repeat = Number.parseInt(values.repeat, 10);
  if (!Number.isInteger(repeat) || repeat <= 0) {
    fail('invalid-argument', `--repeat must be a positive integer, got ${values.repeat}`);
  }
  if (!isAbsolute(values.model)) {
    fail('model-not-absolute', `--model must be an absolute path, got ${values.model}`);
  }
  return { values, threads, repeat };
}

async function loadManifest(manifestPath) {
  const absolute = resolve(manifestPath);
  if (!existsSync(absolute)) {
    fail('manifest-missing', absolute);
  }
  const bytes = await readFile(absolute);
  const manifestSha256 = sha256(bytes);
  let manifest;
  try {
    manifest = JSON.parse(bytes.toString('utf8'));
  } catch (error) {
    fail('manifest-unparsable', `${absolute}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (manifest.schema !== MANIFEST_SCHEMA) {
    fail('manifest-schema-unsupported', `${absolute}: schema=${String(manifest.schema)}, expected ${MANIFEST_SCHEMA}`);
  }
  if (!Array.isArray(manifest.targets) || manifest.targets.length === 0) {
    fail('manifest-targets-shape', `${absolute}: targets must be a non-empty array`);
  }
  return { manifest, absolute, manifestSha256 };
}

function isInsidePrivate(privateWork, path) {
  const rel = relative(privateWork, resolve(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * Verify every declared reference WAV on disk. A mismatch or a file outside
 * the private work directory is an identity refusal (exit 2) — the reference
 * set is frozen and cannot be silently substituted.
 */
async function verifyReferences({ manifest, privateWork }) {
  const references = [];
  const summaries = [];
  for (const target of manifest.targets) {
    const summary = classifyReferenceGroups(target);
    summaries.push(summary);
    for (const entry of target.references) {
      const absolute = resolvePrivate(privateWork, entry.path);
      if (absolute === null) {
        fail('reference-path-missing', `target ${target.targetId}: reference path is empty`);
      }
      if (!isInsidePrivate(privateWork, absolute)) {
        fail('reference-outside-private-work', `${absolute} is not inside --private-work ${privateWork}`);
      }
      if (!existsSync(absolute)) {
        fail('reference-missing', `${absolute} (target ${target.targetId})`);
      }
      const bytes = await readFile(absolute);
      const actualSha256 = sha256(bytes);
      if (actualSha256 !== entry.sha256) {
        fail(
          'reference-sha-mismatch',
          `${absolute}: declared ${String(entry.sha256)}, disk ${actualSha256}`,
        );
      }
      const audio = decodeReference(bytes, absolute);
      if (audio.sampleRate !== WESEP_SAMPLE_RATE) {
        fail('reference-format', `${absolute}: sampleRate=${audio.sampleRate}, expected ${WESEP_SAMPLE_RATE}`);
      }
      references.push({
        targetId: target.targetId,
        path: repoRelativeOrAbsolute(absolute),
        declaredSha256: entry.sha256,
        actualSha256,
        verified: true,
        group: entry.group,
        language: entry.language,
        session: entry.session,
        sameTargetConfirmed: entry.sameTargetConfirmed === true,
        durationSeconds: audio.samples.length / WESEP_SAMPLE_RATE,
      });
    }
  }
  return { references, summaries };
}

function decodeReference(bytes, path) {
  try {
    return decodeWav(new Uint8Array(bytes));
  } catch (error) {
    fail('reference-decode-failed', `${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Read and verify the private material / split / parity declarations. */
async function assessPrivateAssets({ manifest, privateWork }) {
  const split = manifest.split ?? {};
  const files = split.files ?? {};
  const stages = [];
  for (const stage of SPLIT_STAGES) {
    const declared = files[stage];
    if (declared === undefined) continue;
    const absolute = resolvePrivate(privateWork, declared.file);
    const exists = absolute !== null && existsSync(absolute);
    const actualSha256 = exists ? sha256(await readFile(absolute)) : null;
    stages.push({
      stage,
      file: absolute === null ? null : repoRelativeOrAbsolute(absolute),
      declaredSha256: typeof declared.sha256 === 'string' ? declared.sha256 : null,
      exists,
      actualSha256,
    });
  }

  const materialDecl = manifest.material ?? {};
  const material = [];
  for (const name of REQUIRED_MATERIAL) {
    const declared = materialDecl[name] ?? {};
    const absolute = resolvePrivate(privateWork, declared.path);
    const exists = absolute !== null && existsSync(absolute);
    const actualSha256 = exists ? sha256(await readFile(absolute)) : null;
    material.push({
      name,
      path: absolute === null ? null : repoRelativeOrAbsolute(absolute),
      exists,
      declaredSha256: typeof declared.sha256 === 'string' ? declared.sha256 : null,
      actualSha256,
    });
  }

  let parity = null;
  if (split.parity !== undefined && split.parity !== null) {
    const declared = split.parity;
    let report = null;
    if (typeof declared.report === 'string') {
      const reportPath = resolvePrivate(privateWork, declared.report);
      if (reportPath !== null && existsSync(reportPath)) {
        const bytes = await readFile(reportPath);
        const reportSha256 = sha256(bytes);
        if (isSha256Hex(declared.sha256) && reportSha256 !== declared.sha256) {
          fail('parity-report-sha-mismatch', `${reportPath}: declared ${declared.sha256}, disk ${reportSha256}`);
        }
        try {
          report = JSON.parse(bytes.toString('utf8'));
        } catch (error) {
          fail('parity-report-unparsable', `${reportPath}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    parity = {
      status: typeof declared.status === 'string' ? declared.status : report?.status ?? 'not_evaluable',
      thresholds: declared.thresholds ?? report?.thresholds ?? null,
      detail: declared.detail ?? report?.detail ?? null,
    };
  }

  const readiness = assessSplitReadiness({ stages, material, parity });
  return { stages, material, parity, readiness };
}

async function loadModelIdentity(modelDir, threads) {
  let extractor;
  try {
    extractor = await WeSepExtractor.load({ modelDir, threads });
  } catch (error) {
    fail('model-identity-mismatch', error instanceof Error ? error.message : String(error));
  }
  const info = extractor.info();
  const [metadataBytes, sumsBytes, onnxBytes] = await Promise.all([
    readFile(join(modelDir, 'metadata.json')),
    readFile(join(modelDir, 'sha256sums')),
    readFile(join(modelDir, 'model.onnx')),
  ]);
  const model = {
    modelDir: repoRelativeOrAbsolute(modelDir),
    family: info.family,
    sourceRevision: info.sourceRevision,
    onnxSha256: info.modelSha256,
    onnxBytes: onnxBytes.byteLength,
    metadataSha256: sha256(metadataBytes),
    sha256sumsSha256: sha256(sumsBytes),
    opset: info.opset,
    outputNormalization: info.outputNormalization,
    runtime: info.runtime,
    threads: info.threads,
    requestedThreads: info.requestedThreads,
    limits: info.limits,
    verified: true,
  };
  return { extractor, model };
}

/**
 * Private split-graph runner: frontend -> encoder -> separator, driven by the
 * `split.json` tensor contract. Only constructed when readiness is `ready`.
 */
async function createSplitRunner({ privateWork, manifestSplit }) {
  const contractDecl = manifestSplit?.contract;
  if (contractDecl === undefined) {
    throw new Error('split contract is not declared (manifest.split.contract)');
  }
  const contractPath = resolvePrivate(privateWork, contractDecl.file);
  if (contractPath === null || !existsSync(contractPath)) {
    throw new Error(`split contract file is missing: ${String(contractPath)}`);
  }
  const contractBytes = await readFile(contractPath);
  if (isSha256Hex(contractDecl.sha256) && sha256(contractBytes) !== contractDecl.sha256) {
    throw new Error(`split contract sha mismatch: declared ${contractDecl.sha256}`);
  }
  const contract = JSON.parse(contractBytes.toString('utf8'));
  if (contract.schema !== SPLIT_CONTRACT_SCHEMA) {
    throw new Error(`split contract schema must be ${SPLIT_CONTRACT_SCHEMA}, got ${String(contract.schema)}`);
  }
  const ort = await import('onnxruntime-node');
  const loadStage = async (stage) => {
    const declared = manifestSplit.files?.[stage];
    if (declared === undefined) throw new Error(`split stage ${stage} is not declared in the manifest`);
    const modelPath = resolvePrivate(privateWork, declared.file);
    if (modelPath === null || !existsSync(modelPath)) {
      throw new Error(`split stage ${stage} artifact is missing: ${String(modelPath)}`);
    }
    return { session: await ort.InferenceSession.create(modelPath), contract: contract[stage] };
  };
  const frontend = await loadStage('frontend');
  const encoder = await loadStage('encoder');
  const separator = await loadStage('separator');

  const flatten = (tensor) => {
    const data = tensor.data;
    if (!(data instanceof Float32Array)) {
      throw new Error('split graph returned a non-float32 tensor');
    }
    return data;
  };

  return {
    async encodeReference(reference) {
      const frontendInput = new ort.Tensor('float32', Float32Array.from(reference), [1, reference.length]);
      const frontendOut = await frontend.session.run({ [frontend.contract.input]: frontendInput });
      const features = frontendOut[frontend.contract.output];
      if (features === undefined) throw new Error('frontend graph produced no features tensor');
      const encoderOut = await encoder.session.run({ [encoder.contract.input]: features });
      const embedding = encoderOut[encoder.contract.output];
      if (embedding === undefined) throw new Error('encoder graph produced no embedding tensor');
      return embedding;
    },
    async separate(mixture, embeddingTensor) {
      const separatorInputs = {
        [separator.contract.mixtureInput]: new ort.Tensor('float32', Float32Array.from(mixture), [1, mixture.length]),
        [separator.contract.embeddingInput]: embeddingTensor,
      };
      const output = await separator.session.run(separatorInputs);
      const target = output[separator.contract.output];
      if (target === undefined) throw new Error('separator graph produced no target tensor');
      const samples = flatten(target);
      if (samples.length !== mixture.length) {
        throw new Error(`separator returned ${samples.length} samples for a ${mixture.length}-sample mixture`);
      }
      return samples;
    },
    /** Flatten an embedding tensor to a plain number[] for the fusion math. */
    embeddingVector(embeddingTensor) {
      const data = flatten(embeddingTensor);
      return Array.from(data);
    },
    /** Rebuild a separator-shaped embedding tensor from a fused plain vector. */
    tensorFromVector(vector, template) {
      return new ort.Tensor('float32', Float32Array.from(vector), template.dims);
    },
  };
}

async function decodePrivateWav(privateWork, declared, cause, { requireSampleRate = true } = {}) {
  const absolute = resolvePrivate(privateWork, declared?.path);
  if (absolute === null || !existsSync(absolute)) {
    throw new Error(`${cause}: missing ${String(absolute)}`);
  }
  const bytes = await readFile(absolute);
  const actualSha256 = sha256(bytes);
  if (!isSha256Hex(declared?.sha256)) {
    throw new Error(`${cause}: no declared sha256 identity for ${absolute}`);
  }
  if (actualSha256 !== declared.sha256) {
    throw new Error(`${cause}: ${absolute} declared ${declared.sha256}, disk ${actualSha256}`);
  }
  const audio = decodeWav(new Uint8Array(bytes));
  if (requireSampleRate && audio.sampleRate !== WESEP_SAMPLE_RATE) {
    throw new Error(`${cause}: ${absolute} sampleRate=${audio.sampleRate}, expected ${WESEP_SAMPLE_RATE}`);
  }
  return { samples: audio.samples, sampleRate: audio.sampleRate, sha256: actualSha256, path: absolute };
}

/**
 * Run the private embedding-fusion experiment. Any missing declaration or
 * runtime failure throws; the caller downgrades the conclusion to
 * `not_evaluable` (never to a fabricated `evaluated`).
 */
async function runExperiment({ manifest, privateWork, audioDir, splitRunner, repeat, referencesByTarget }) {
  const failures = [];
  const targetResults = [];
  for (const target of manifest.targets) {
    const summary = referencesByTarget.get(target.targetId);
    if (summary === undefined) throw new Error(`target ${target.targetId} has no reference summary`);
    const clean = await decodePrivateWav(privateWork, target.clean, `target ${target.targetId} clean`);
    const mixture = target.mixture
      ? await decodePrivateWav(privateWork, target.mixture, `target ${target.targetId} mixture`)
      : clean;
    const evaluationSamples = Number.isFinite(target.evaluationSeconds)
      ? Math.round(target.evaluationSeconds * WESEP_SAMPLE_RATE)
      : mixture.samples.length;
    const mixtureSamples = mixture.samples.subarray(0, Math.min(evaluationSamples, mixture.samples.length));
    const cleanSamples = clean.samples.subarray(0, mixtureSamples.length);
    if (mixtureSamples.length < Math.round(WAVEFORM_CONCAT_MIN_SECONDS * WESEP_SAMPLE_RATE)) {
      throw new Error(`target ${target.targetId}: mixture is shorter than the ${WAVEFORM_CONCAT_MIN_SECONDS} s floor`);
    }

    const candidateRefs = [];
    for (const reference of summary.fusionCandidates) {
      const audio = await decodePrivateWav(privateWork, { path: reference.path, sha256: reference.sha256 }, 'reference');
      candidateRefs.push({ reference, samples: audio.samples, sha256: audio.sha256 });
    }
    if (candidateRefs.length === 0) {
      throw new Error(`target ${target.targetId}: no confirmed same-target fusion candidates`);
    }

    const candidateEmbeddings = [];
    for (const candidate of candidateRefs) {
      const tensor = await splitRunner.encodeReference(candidate.samples);
      candidateEmbeddings.push({ tensor, vector: splitRunner.embeddingVector(tensor) });
    }
    const fused = fuseEmbeddings(candidateEmbeddings.map((entry) => entry.vector));
    const template = candidateEmbeddings[0].tensor;
    const fusedTensor = splitRunner.tensorFromVector(fused.vector, template);

    const siSdrAgainstClean = (samples) => siSdrDb(samples, cleanSamples);
    const runRepeat = async (label, embeddingTensor) => {
      const readings = [];
      const outputShas = [];
      for (let index = 0; index < repeat; index += 1) {
        const output = await splitRunner.separate(mixtureSamples, embeddingTensor);
        readings.push(siSdrAgainstClean(output));
        outputShas.push(sha256Float32(output));
        const directory = join(audioDir, `run-${index + 1}`, target.targetId);
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const file = join(directory, `${label}.wav`);
        await writeFile(file, encodeWav(output, { label: `${label} output` }), { mode: 0o600 });
      }
      return {
        siSdrDb: readings[0] ?? null,
        outputFloat32Sha256: outputShas[0] ?? null,
        reproducible: outputShas.length < 2 ? null : outputShas.every((value) => value === outputShas[0]),
      };
    };

    const singlePerReference = [];
    for (let index = 0; index < candidateEmbeddings.length; index += 1) {
      const reading = await runRepeat(`single-ref-${index}`, candidateEmbeddings[index].tensor);
      singlePerReference.push({
        reference: repoRelativeOrAbsolute(resolvePrivate(privateWork, candidateRefs[index].reference.path)),
        referenceSha256: candidateRefs[index].sha256,
        siSdrDb: reading.siSdrDb,
        outputFloat32Sha256: reading.outputFloat32Sha256,
      });
    }
    const singleValues = singlePerReference.map((entry) => entry.siSdrDb).filter((value) => value !== null);
    const bestSingle = singleValues.length === 0 ? null : Math.max(...singleValues);

    // Waveform concatenation: pre-registered window [3, 10] s.
    const concatLimitSamples = WAVEFORM_CONCAT_MAX_SECONDS * WESEP_SAMPLE_RATE;
    const concatParts = [];
    let concatSamples = 0;
    for (const candidate of candidateRefs) {
      if (concatSamples >= concatLimitSamples) break;
      const remaining = concatLimitSamples - concatSamples;
      const take = Math.min(candidate.samples.length, remaining);
      concatParts.push(candidate.samples.subarray(0, take));
      concatSamples += take;
    }
    let concatReading = null;
    if (concatSamples >= WAVEFORM_CONCAT_MIN_SECONDS * WESEP_SAMPLE_RATE) {
      const concatenated = new Float32Array(concatSamples);
      let offset = 0;
      for (const part of concatParts) {
        concatenated.set(part, offset);
        offset += part.length;
      }
      const concatTensor = await splitRunner.encodeReference(concatenated);
      concatReading = {
        seconds: concatSamples / WESEP_SAMPLE_RATE,
        ...(await runRepeat('waveform-concat', concatTensor)),
      };
    }

    const fusionReading = await runRepeat('embedding-fusion', fusedTensor);

    let controlReading = null;
    if (summary.controls.length > 0) {
      const control = await decodePrivateWav(
        privateWork,
        { path: summary.controls[0].path, sha256: summary.controls[0].sha256 },
        'wrong-speaker control',
      );
      const controlTensor = await splitRunner.encodeReference(control.samples);
      controlReading = await runRepeat('wrong-speaker-control', controlTensor);
    }

    // P0–P3 for the fused embedding (the task's subject strategy).
    const performance = await runPerformanceArms({
      splitRunner,
      mixtureSamples,
      cleanSamples,
      interfererDecl: target.interferer,
      privateWork,
      fusedTensor,
    });

    targetResults.push({
      targetId: target.targetId,
      language: target.language ?? null,
      fusionCandidateCount: candidateRefs.length,
      embedding: { dimensions: fused.dimensions, count: fused.count, fusedNorm: fused.fusedNorm },
      single: { perReference: singlePerReference, bestSiSdrDb: bestSingle },
      waveformConcat: concatReading,
      embeddingFusion: { ...fusionReading, algorithm: fused.algorithm },
      wrongSpeakerControl: controlReading,
      performance,
    });
  }
  return { targets: targetResults, failures };
}

async function runPerformanceArms({ splitRunner, mixtureSamples, cleanSamples, interfererDecl, privateWork, fusedTensor }) {
  const arms = buildPerformanceArms({ status: 'evaluated', reason: null });
  const byId = new Map(arms.map((arm) => [arm.id, arm]));

  const p0 = await splitRunner.separate(cleanSamples, fusedTensor);
  Object.assign(byId.get('P0_C_ONLY'), {
    sampleCount: 1,
    readings: {
      outputRms: rmsOf(p0),
      targetSiSdrDb: siSdrDb(p0, cleanSamples),
    },
  });

  if (interfererDecl !== undefined) {
    const interferer = await decodePrivateWav(privateWork, interfererDecl, 'interferer');
    const start = Number.isInteger(interfererDecl.windowStartSample) ? interfererDecl.windowStartSample : 0;
    const length = mixtureSamples.length;
    if (start < 0 || start + length > interferer.samples.length) {
      throw new Error('interferer window overruns its source file');
    }
    const gain = Number.isFinite(interfererDecl.gain) ? interfererDecl.gain : 1;
    const interfererSamples = new Float32Array(length);
    for (let index = 0; index < length; index += 1) {
      interfererSamples[index] = interferer.samples[start + index] * gain;
    }

    const p1 = await splitRunner.separate(interfererSamples, fusedTensor);
    Object.assign(byId.get('P1_B_ONLY'), {
      sampleCount: 1,
      readings: summarizeTargetAbsent({ output: p1, input: interfererSamples }),
    });

    const sequential = buildSequential({
      interferer: interfererSamples,
      target: cleanSamples,
      sampleRate: WESEP_SAMPLE_RATE,
    });
    const p2 = await splitRunner.separate(sequential.samples, fusedTensor);
    Object.assign(byId.get('P2_B_TO_C'), {
      sampleCount: 1,
      construction: { rule: sequential.rule, partition: sequential.partition },
      readings: summarizeSequential({
        output: p2,
        interferer: interfererSamples,
        target: cleanSamples,
        partition: sequential.partition,
      }),
    });

    const overlap = buildEqualRmsOverlap({
      target: cleanSamples,
      interferer: interfererSamples,
      sampleRate: WESEP_SAMPLE_RATE,
    });
    const p3 = await splitRunner.separate(overlap.samples, fusedTensor);
    Object.assign(byId.get('P3_SYNTHETIC_OVERLAP'), {
      sampleCount: 1,
      construction: {
        synthetic: true,
        rule: overlap.rule,
        equalRmsLevel: overlap.targetRms,
        targetGain: overlap.target.gain,
        interfererGain: overlap.interferer.gain,
      },
      readings: summarizeSyntheticOverlap({
        output: p3,
        mixture: overlap.samples,
        target: cleanSamples,
        interferer: interfererSamples,
        construction: overlap,
      }),
    });
  }
  return arms;
}

function rmsOf(samples) {
  let sum = 0;
  for (let index = 0; index < samples.length; index += 1) sum += samples[index] * samples[index];
  return samples.length === 0 ? 0 : Math.sqrt(sum / samples.length);
}

function fusionComparison(targetResults) {
  const rows = [];
  for (const target of targetResults) {
    const fusion = target.embeddingFusion?.siSdrDb ?? null;
    const bestSingle = target.single?.bestSiSdrDb ?? null;
    const concat = target.waveformConcat?.siSdrDb ?? null;
    rows.push({
      targetId: target.targetId,
      fusionSiSdrDb: fusion,
      bestSingleSiSdrDb: bestSingle,
      waveformConcatSiSdrDb: concat,
      fusionMinusBestSingleDb: fusion === null || bestSingle === null ? null : fusion - bestSingle,
    });
  }
  const comparable = rows.filter((row) => row.fusionMinusBestSingleDb !== null);
  const deltaValues = comparable.map((row) => row.fusionMinusBestSingleDb);
  return {
    rows,
    comparableTargets: comparable.length,
    meanFusionMinusBestSingleDb:
      deltaValues.length === 0 ? null : deltaValues.reduce((sum, value) => sum + value, 0) / deltaValues.length,
    fusionBetterThanBestSingle:
      deltaValues.length === 0 ? null : deltaValues.every((value) => value > 0),
  };
}

async function main() {
  const { values, threads, repeat } = parseOptions();

  const privateWork = resolve(values['private-work']);
  const audioDir = resolve(values['audio-dir']);
  if (isInsideRepo(privateWork)) {
    fail('private-work-inside-repo', `${privateWork} resolves inside ${REPO_ROOT}; the private work dir must be outside`);
  }
  if (isInsideRepo(audioDir)) {
    fail('audio-dir-inside-repo', `${audioDir} resolves inside ${REPO_ROOT}; derived audio must be outside the repo`);
  }
  await mkdir(privateWork, { recursive: true, mode: 0o700 });
  await mkdir(audioDir, { recursive: true, mode: 0o700 });

  const modelDir = resolve(values.model);
  if (!existsSync(modelDir)) {
    fail('model-missing', modelDir);
  }

  const { manifest, absolute: manifestPath, manifestSha256 } = await loadManifest(values.manifest);
  const { references, summaries } = await verifyReferences({ manifest, privateWork });
  const { extractor: _extractor, model } = await loadModelIdentity(modelDir, threads);
  const { stages, material, parity, readiness } = await assessPrivateAssets({ manifest, privateWork });

  const referencesByTarget = new Map(summaries.map((summary) => [summary.targetId, summary]));
  const referenceGroups = summarizeReferenceGroups(summaries);

  let performanceArms = buildPerformanceArms({
    status: 'not_evaluable',
    reason: 'private embedding-fusion experiment did not run',
  });
  const fusionArms = buildFusionArms({ readiness, referenceGroups: summaries });
  let conclusion;
  let experiment = null;
  let experimentError = null;

  if (readiness.status === 'ready') {
    try {
      const splitRunner = await createSplitRunner({ privateWork, manifestSplit: manifest.split });
      experiment = await runExperiment({
        manifest,
        privateWork,
        audioDir,
        splitRunner,
        repeat,
        referencesByTarget,
      });
      const comparison = fusionComparison(experiment.targets);
      const reproduced =
        repeat < 2
          ? { repeats: repeat, compared: false, consistent: null }
          : {
              repeats: repeat,
              compared: true,
              consistent: experiment.targets.every((target) => target.embeddingFusion?.reproducible !== false),
            };
      conclusion = {
        ...buildConclusion({ readiness, fusionArms, statusOverride: 'evaluated' }),
        comparedToBestSingleReference: comparison,
        reproducibility: reproduced,
      };
      const evaluatedTarget = experiment.targets[0];
      if (evaluatedTarget?.performance !== undefined) {
        performanceArms = evaluatedTarget.performance.map((arm) => ({
          ...arm,
          evaluatedTargetId: evaluatedTarget.targetId,
        }));
      }
    } catch (error) {
      experimentError = error instanceof Error ? error.message : String(error);
      readiness.missingArtifacts.push('experiment:failed');
      readiness.reasons.push(`private experiment failed: ${experimentError}`);
      readiness.status = 'not_evaluable';
      conclusion = buildConclusion({ readiness, fusionArms });
    }
  } else {
    conclusion = buildConclusion({ readiness, fusionArms });
  }

  const arms = [...performanceArms, ...fusionArms];

  const evidence = {
    schema: SCHEMA,
    task: TASK_ID,
    generatedAt: new Date().toISOString(),
    identity: {
      manifest: {
        path: repoRelativeOrAbsolute(manifestPath),
        sha256: manifestSha256,
        schema: manifest.schema,
        sampleRate: manifest.sampleRate ?? null,
      },
      model,
      checkpoint: recordMaterial(material, 'checkpoint', manifest.model?.checkpointSha256),
      config: recordMaterial(material, 'config', manifest.model?.configSha256),
      source: recordMaterial(material, 'source', manifest.model?.sourceRevision),
      references,
      split: {
        stages: stages.map((stage) => ({
          stage: stage.stage,
          file: stage.file,
          declaredSha256: stage.declaredSha256,
          actualSha256: stage.actualSha256,
          present: stage.exists,
        })),
        parity: readiness.parity,
      },
      outputs:
        experiment === null
          ? []
          : experiment.targets.map((target) => ({
              targetId: target.targetId,
              embeddingFusionFloat32Sha256: target.embeddingFusion?.outputFloat32Sha256 ?? null,
              waveformConcatFloat32Sha256: target.waveformConcat?.outputFloat32Sha256 ?? null,
            })),
    },
    referenceGroups,
    fusion: {
      algorithm: 'l2-normalized-mean',
      normalization: 'l2-normalize-each-embedding',
      aggregation: 'arithmetic-mean',
      renormalize: true,
      embeddingDimensions: experiment?.targets?.[0]?.embedding?.dimensions ?? null,
    },
    parity: readiness.parity,
    readiness: {
      status: readiness.status,
      missingArtifacts: readiness.missingArtifacts,
      reasons: readiness.reasons,
    },
    arms,
    conclusion,
    definitions: {
      fusionCandidates:
        'Only references explicitly confirmed (sameTargetConfirmed=true) to belong to the SAME target speaker are ' +
        'fusion candidates. A wrong-speaker / unrelated reference is a control and is never fused.',
      waveformConcat:
        `Waveform concatenation is its own arm; references are concatenated in declared order up to ` +
        `${WAVEFORM_CONCAT_MAX_SECONDS} s and require at least ${WAVEFORM_CONCAT_MIN_SECONDS} s. It is never ` +
        'presented as an embedding-fusion result.',
      p1NoSiSdri:
        'P1 (target absent) never computes SI-SDRi: an SI-SDR against an absent target is undefined. siSdriDb is null.',
      p3Synthetic:
        'P3 scales target and interferer each to the same RMS before summing; it is synthetic and is NOT a round1 ' +
        'corpus mixture.',
      notEvaluable:
        'The private embedding-fusion experiment is fail-closed: missing split graphs, checkpoint/config/source ' +
        'material or a pre-registered parity pass makes the fusion arm not_evaluable. No improvement or ' +
        'degradation is claimed in that state.',
    },
    experimentReproducibility: {
      requestedRepeats: repeat,
      ran: experiment !== null,
      error: experimentError,
    },
  };

  assertNoPrivatePayload(evidence);

  const outPath = resolve(values.out);
  await mkdir(dirname(outPath), { recursive: true });
  const temporary = `${outPath}.tmp-${process.pid}`;
  await writeFile(temporary, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  await rename(temporary, outPath);

  console.log(
    `multireference evidence: ${manifest.targets.length} targets, ${references.length} references, ` +
      `readiness=${readiness.status}, conclusion=${conclusion.status}`,
  );
  if (readiness.missingArtifacts.length > 0) {
    console.log(`missing artifacts: ${readiness.missingArtifacts.join(', ')}`);
  }
  console.log(`wrote ${repoRelativeOrAbsolute(outPath)} (${basename(outPath)})`);
}

function recordMaterial(material, name, declaredSha256) {
  const entry = material.find((candidate) => candidate.name === name);
  return {
    name,
    declaredSha256: typeof declaredSha256 === 'string' ? declaredSha256 : null,
    declaredPath: entry?.path ?? null,
    present: entry?.exists === true,
    actualSha256: entry?.actualSha256 ?? null,
  };
}

main().catch((error) => {
  fail('runner-failed', error instanceof Error ? error.stack ?? error.message : String(error), 1);
});
