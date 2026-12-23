#!/usr/bin/env node
/**
 * P0–P3 target-absence / overlap evidence runner
 * (task `gap-p0-p3-evidence-runner`).
 *
 * Runs the REAL `WeSepExtractor` over a private, repo-external manifest and a
 * verified model package, producing one JSON evidence file with four arms:
 *
 *   P0_C_ONLY            target (C) alone
 *   P1_B_ONLY            interferer (B) alone, target absent — false-keep /
 *                        residual energy only, never SI-SDRi
 *   P2_B_TO_C            B -> silence gap -> C, sequentially
 *   P3_SYNTHETIC_OVERLAP equal-RMS B+C sum, explicitly synthetic
 *
 * Identity is fail-closed: the manifest, every source/reference WAV and the
 * model package are re-hashed on disk and compared with what the manifest and
 * `sha256sums` declare. Missing identity is a refusal, not a warning. Audio is
 * only ever written to the caller's private `--audio-dir` (which must be
 * outside this repository); the repository receives only this JSON evidence.
 *
 * Usage:
 *   node tools/evidence/run-target-absent.mjs \
 *     --manifest /private/voice-tse-round1/manifest.json \
 *     --model    /private/models/wesep-bsrnn-ecapa \
 *     --out      evidence/cli/target-absent-evaluation.json \
 *     --audio-dir /private/wesep-target-absent-audio
 *
 * Optional:
 *   --reference <wav> --reference-sha256 <hex>   override the per-sample enrollment reference
 *   --threads <n>                                inference threads (default 1)
 *   --repeat <n>                                 run the whole arm set n times (default 1)
 *   --limit <n>                                  evaluate only the first n targets (smoke only)
 *   --help                                       print this help and exit 0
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
  ARM_IDS,
  SCHEMA,
  SEQUENTIAL_GAP_SECONDS,
  SEQUENTIAL_SEGMENT_SECONDS,
  buildEqualRmsOverlap,
  buildSequential,
  isSha256Hex,
  mean,
  polaritySummary,
  rms,
  siSdrDb,
  similarity,
  summarizeSequential,
  summarizeSyntheticOverlap,
  summarizeTargetAbsent,
} from './target_absent.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SUPPORTED_MANIFEST_SCHEMA = /^voice-tse-round1\/manifest@\d+$/;

const HELP = `P0-P3 target-absent / overlap evidence runner

Usage:
  node tools/evidence/run-target-absent.mjs --manifest <file> --model <dir> --out <file> --audio-dir <dir>

Required arguments:
  --manifest <file>     private voice-tse-round1 manifest (repo-external)
  --model <dir>         verified model package directory (absolute; sha256sums checked)
  --out <file>          evidence JSON to write (repo-relative inside this checkout is fine)
  --audio-dir <dir>     private output directory for arm audio; MUST be outside the repo

Optional arguments:
  --reference <wav>           override the per-sample enrollment reference
  --reference-sha256 <hex>    identity of --reference (required with --reference)
  --threads <n>               inference threads (default 1)
  --repeat <n>                run the whole arm set n times to prove reproducibility (default 1)
  --limit <n>                 evaluate only the first n eligible targets (smoke runs)
  --help                      print this help and exit 0

Arms:
  P0_C_ONLY             target presented alone (retention / polarity / no-op)
  P1_B_ONLY             interferer alone, target ABSENT (false-keep / residual energy; NO SI-SDRi)
  P2_B_TO_C             interferer, silence gap, target sequentially (B suppression / C retention / gap)
  P3_SYNTHETIC_OVERLAP  equal-RMS interferer+target sum (synthetic: true; SI-SDRi / retention / leakage / polarity)

Exit codes:
  0  evidence written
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

function repoRelativeOrAbsolute(path) {
  const rel = relative(REPO_ROOT, resolve(path));
  return rel.startsWith('..') || isAbsolute(rel) ? resolve(path) : rel;
}

function toWav(bytes, path) {
  try {
    return decodeWav(new Uint8Array(bytes));
  } catch (error) {
    fail('audio-decode-failed', `${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function isInsideRepo(path) {
  const rel = relative(REPO_ROOT, resolve(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

async function readVerifiedWav(path, declaredSha256, cause) {
  if (!existsSync(path)) {
    fail(cause, `missing file ${path}`);
  }
  const bytes = await readFile(path);
  const actual = sha256(bytes);
  if (!isSha256Hex(declaredSha256)) {
    fail('identity-sha-missing', `${path}: no declared sha256 identity in the manifest`);
  }
  if (actual !== declaredSha256) {
    fail(cause, `${path}: declared ${declaredSha256}, disk ${actual}`);
  }
  const audio = toWav(bytes, path);
  return { bytes, actualSha256: actual, wavSha256: actual, audio };
}

function parseOptions() {
  let values;
  try {
    ({ values } = parseArgs({
      allowPositionals: false,
      options: {
        manifest: { type: 'string' },
        model: { type: 'string' },
        reference: { type: 'string' },
        'reference-sha256': { type: 'string' },
        out: { type: 'string' },
        'audio-dir': { type: 'string' },
        threads: { type: 'string', default: '1' },
        repeat: { type: 'string', default: '1' },
        limit: { type: 'string' },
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
  let limit = null;
  if (values.limit !== undefined) {
    limit = Number.parseInt(values.limit, 10);
    if (!Number.isInteger(limit) || limit <= 0) {
      fail('invalid-argument', `--limit must be a positive integer, got ${values.limit}`);
    }
  }
  if (values.reference !== undefined) {
    if (!isSha256Hex(values['reference-sha256'])) {
      fail('reference-sha-missing', '--reference requires --reference-sha256 (64 lowercase hex)');
    }
  } else if (values['reference-sha256'] !== undefined) {
    fail('invalid-argument', '--reference-sha256 is only meaningful with --reference');
  }
  return { values, threads, repeat, limit };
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
  if (typeof manifest.schema !== 'string' || !SUPPORTED_MANIFEST_SCHEMA.test(manifest.schema)) {
    fail(
      'manifest-schema-unsupported',
      `${absolute}: schema=${String(manifest.schema)} (expected voice-tse-round1/manifest@N)`,
    );
  }
  if (!Array.isArray(manifest.samples) || manifest.samples.length === 0) {
    fail('manifest-samples-shape', `${absolute}: samples must be a non-empty array`);
  }
  return { manifest, absolute, manifestSha256 };
}

function referencePathFor(sample, manifestDir) {
  const prefix = String(sample.item_id).split('-')[0];
  return join(manifestDir, 'audio', 'enrollment', `${prefix}-reference__3s.wav`);
}

/**
 * Resolve every target's clean WAV, reference WAV and per-mixture interferer
 * window, verifying each declared sha256 before anything is scored. Targets
 * whose reference cannot be independently reproduced are excluded and named.
 */
async function prepareTargets({ manifest, manifestDir, overrideReference, limit }) {
  const excluded = [];
  const targets = [];
  for (const sample of manifest.samples) {
    const itemId = String(sample.item_id ?? '');
    if (itemId.length === 0) {
      excluded.push({ itemId: '<unnamed>', reason: 'manifest sample has no item_id' });
      continue;
    }
    const enrollment = sample.enrollment ?? {};
    const isSameRecording = enrollment.mode === 'same_recording';
    const referencePath = overrideReference === null ? referencePathFor(sample, manifestDir) : overrideReference.path;
    if (!isSameRecording && overrideReference === null && !existsSync(referencePath)) {
      excluded.push({ itemId, reason: `enrollment reference WAV missing: ${referencePath}` });
      continue;
    }
    if (isSameRecording && overrideReference === null) {
      excluded.push({
        itemId,
        reason: 'same-recording target: no independent reference WAV is published in the manifest',
      });
      continue;
    }
    const seconds = Number(sample.evaluation_seconds);
    const mixtureList = Array.isArray(sample.mixtures) ? sample.mixtures : [];
    if (!(seconds > SEQUENTIAL_SEGMENT_SECONDS)) {
      excluded.push({ itemId, reason: `evaluation_seconds=${String(sample.evaluation_seconds)} is too short for P2` });
      continue;
    }
    const usableMixtures = mixtureList.filter(
      (mixture) =>
        mixture?.interferer?.path !== undefined &&
        Number.isInteger(mixture.interferer.window_start_sample) &&
        typeof mixture.interferer_gain === 'number' &&
        Number.isFinite(mixture.interferer_gain),
    );
    if (usableMixtures.length === 0) {
      excluded.push({ itemId, reason: 'no mixture carries an interferer window with gain' });
      continue;
    }

    const clean = sample.clean;
    if (clean?.path === undefined || !isSha256Hex(clean.sha256)) {
      excluded.push({ itemId, reason: 'clean artifact has no path/sha256 identity' });
      continue;
    }
    const cleanPath = resolve(manifestDir, clean.path);
    const cleanRead = await readVerifiedWav(cleanPath, clean.sha256, 'source-sha-mismatch');
    if (cleanRead.audio.sampleRate !== WESEP_SAMPLE_RATE) {
      fail('source-format', `${cleanPath}: sampleRate=${cleanRead.audio.sampleRate}, expected ${WESEP_SAMPLE_RATE}`);
    }
    const evaluationSamples = Math.round(seconds * WESEP_SAMPLE_RATE);
    if (cleanRead.audio.samples.length < evaluationSamples) {
      excluded.push({
        itemId,
        reason: `clean WAV has ${cleanRead.audio.samples.length} samples, needs ${evaluationSamples}`,
      });
      continue;
    }
    const targetSegment = cleanRead.audio.samples.subarray(0, evaluationSamples);

    let reference;
    if (overrideReference !== null) {
      reference = overrideReference;
    } else {
      const declaredSampleSha256 = enrollment.sample_sha256;
      if (!isSha256Hex(declaredSampleSha256)) {
        excluded.push({ itemId, reason: 'enrollment declares no sample_sha256 reference identity' });
        continue;
      }
      const referenceBytes = await readFile(referencePath);
      const referenceAudio = toWav(referenceBytes, referencePath);
      const actualSampleSha256 = sha256Float32(referenceAudio.samples);
      if (actualSampleSha256 !== declaredSampleSha256) {
        fail(
          'reference-sample-sha-mismatch',
          `${referencePath}: observed float32 sample sha256 ${actualSampleSha256}, manifest ${declaredSampleSha256}`,
        );
      }
      reference = {
        path: referencePath,
        repoPath: repoRelativeOrAbsolute(referencePath),
        source: 'manifest-enrollment',
        wavSha256: sha256(referenceBytes),
        sampleSha256: actualSampleSha256,
        declaredSampleSha256,
        samples: referenceAudio.samples,
      };
    }

    const mixtures = [];
    for (const mixture of usableMixtures) {
      const sourcePath = resolve(mixture.interferer.path);
      const sourceRead = await readVerifiedWav(sourcePath, mixture.interferer.sha256, 'source-sha-mismatch');
      if (sourceRead.audio.sampleRate !== WESEP_SAMPLE_RATE) {
        fail('source-format', `${sourcePath}: sampleRate=${sourceRead.audio.sampleRate}, expected ${WESEP_SAMPLE_RATE}`);
      }
      const start = mixture.interferer.window_start_sample;
      if (start < 0 || start + evaluationSamples > sourceRead.audio.samples.length) {
        excluded.push({
          itemId,
          reason:
            `mixture ${String(mixture.sample_id)}: interferer window ${start}..${start + evaluationSamples} ` +
            `overruns ${sourceRead.audio.samples.length} samples`,
        });
        continue;
      }
      const interfererSamples = new Float32Array(evaluationSamples);
      for (let index = 0; index < evaluationSamples; index += 1) {
        interfererSamples[index] = sourceRead.audio.samples[start + index] * mixture.interferer_gain;
      }
      mixtures.push({
        sampleId: String(mixture.sample_id ?? `${itemId}/${mixture.snr_db}`),
        snrDb: typeof mixture.snr_db === 'number' ? mixture.snr_db : null,
        declaredMeasuredSnrDb: typeof mixture.measured_snr_db === 'number' ? mixture.measured_snr_db : null,
        identity: {
          path: repoRelativeOrAbsolute(sourcePath),
          sha256: sourceRead.actualSha256,
          windowStartSample: start,
          windowSamples: evaluationSamples,
          gain: mixture.interferer_gain,
        },
        samples: interfererSamples,
      });
    }
    if (mixtures.length === 0) {
      excluded.push({ itemId, reason: 'all interferer windows overrun their source file' });
      continue;
    }
    mixtures.sort((left, right) => {
      const leftKey = left.snrDb ?? Number.POSITIVE_INFINITY;
      const rightKey = right.snrDb ?? Number.POSITIVE_INFINITY;
      return leftKey === rightKey ? left.sampleId.localeCompare(right.sampleId) : leftKey - rightKey;
    });

    targets.push({
      itemId,
      shortId: itemId.split('-')[0],
      evaluationSeconds: seconds,
      clean: {
        path: repoRelativeOrAbsolute(cleanPath),
        sha256: cleanRead.actualSha256,
        seconds: seconds,
        samples: targetSegment,
      },
      reference,
      mixtures,
    });
  }
  targets.sort((left, right) => left.itemId.localeCompare(right.itemId));
  const selected = limit === null ? targets : targets.slice(0, limit);
  if (selected.length === 0) {
    fail('no-eligible-samples', `manifest yielded no eligible targets (excluded=${JSON.stringify(excluded)})`);
  }
  return { targets: selected, excluded };
}

function selectedMixtureForP2(target) {
  const zeroDb = target.mixtures.find((mixture) => mixture.snrDb === 0);
  return zeroDb ?? target.mixtures[0];
}

function mixtureIdentityFor(arm, target, mixture, mixtureSamples) {
  return {
    targetId: target.itemId,
    mixtureId: mixture === null ? null : mixture.sampleId,
    source: {
      cleanSha256: target.clean.sha256,
      interfererPath: mixture === null ? null : mixture.identity.path,
      interfererSha256: mixture === null ? null : mixture.identity.sha256,
      interfererWindowStartSample: mixture === null ? null : mixture.identity.windowStartSample,
      interfererWindowSamples: mixture === null ? null : mixture.identity.windowSamples,
      interfererGain: mixture === null ? null : mixture.identity.gain,
      referenceWavSha256: target.reference.wavSha256,
      referenceSampleSha256: target.reference.sampleSha256,
      referenceSource: target.reference.source,
      armMixtureFloat32Sha256: sha256Float32(mixtureSamples),
    },
    arm,
  };
}

/** Execute every arm once; `runIndex` only names the output directory. */
async function evaluateOnce({ extractor, targets, audioDir, runIndex }) {
  const records = [];
  const writeAudio = async (record, output) => {
    const directory = join(audioDir, `run-${runIndex}`, record.arm);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const fileName = `${record.sampleKey.replace(/[^A-Za-z0-9._-]+/g, '_')}.wav`;
    const wavPath = join(directory, fileName);
    const wavBytes = encodeWav(output, { label: `${record.arm} output` });
    await writeFile(wavPath, wavBytes, { mode: 0o600 });
    record.output = {
      wavFile: relative(audioDir, wavPath),
      wavSha256: sha256(Buffer.from(wavBytes)),
      float32Sha256: sha256Float32(output),
      samples: output.length,
    };
  };

  for (const target of targets) {
    // P0 — target (C) alone.
    {
      const mixture = target.clean.samples;
      const result = await extractor.extract({ mixture, reference: target.reference.samples });
      const record = {
        arm: 'P0_C_ONLY',
        sampleKey: `${target.shortId}__p0`,
        targetId: target.itemId,
        mixtureId: null,
        identity: mixtureIdentityFor('P0_C_ONLY', target, null, mixture),
        inputRms: rms(mixture),
        reading: {
          outputRms: rms(result.audio),
          outputInputSimilarity: similarity(result.audio, mixture),
          targetSiSdrDb: siSdrDb(result.audio, mixture),
        },
      };
      await writeAudio(record, result.audio);
      records.push(record);
    }

    // P2 — sequential B -> gap -> C (selected mixture, one per target).
    {
      const mixture = selectedMixtureForP2(target);
      const sequential = buildSequential({
        interferer: mixture.samples,
        target: target.clean.samples,
        sampleRate: WESEP_SAMPLE_RATE,
        seconds: SEQUENTIAL_SEGMENT_SECONDS,
        gapSeconds: SEQUENTIAL_GAP_SECONDS,
      });
      const result = await extractor.extract({
        mixture: sequential.samples,
        reference: target.reference.samples,
      });
      const record = {
        arm: 'P2_B_TO_C',
        sampleKey: `${target.shortId}__p2__${mixture.sampleId}`,
        targetId: target.itemId,
        mixtureId: mixture.sampleId,
        identity: mixtureIdentityFor('P2_B_TO_C', target, mixture, sequential.samples),
        construction: { rule: sequential.rule, partition: sequential.partition, seconds: sequential.seconds },
        reading: summarizeSequential({
          output: result.audio,
          interferer: mixture.samples,
          target: target.clean.samples,
          partition: sequential.partition,
        }),
      };
      await writeAudio(record, result.audio);
      records.push(record);
    }

    for (const mixture of target.mixtures) {
      // P1 — interferer (B) alone, target absent. No SI-SDRi is computed.
      {
        const result = await extractor.extract({ mixture: mixture.samples, reference: target.reference.samples });
        const record = {
          arm: 'P1_B_ONLY',
          sampleKey: `${target.shortId}__p1__${mixture.sampleId}`,
          targetId: target.itemId,
          mixtureId: mixture.sampleId,
          identity: mixtureIdentityFor('P1_B_ONLY', target, mixture, mixture.samples),
          reading: summarizeTargetAbsent({ output: result.audio, input: mixture.samples }),
        };
        await writeAudio(record, result.audio);
        records.push(record);
      }

      // P3 — synthetic equal-RMS overlap of B and C.
      {
        const overlap = buildEqualRmsOverlap({
          target: target.clean.samples,
          interferer: mixture.samples,
          sampleRate: WESEP_SAMPLE_RATE,
        });
        const result = await extractor.extract({ mixture: overlap.samples, reference: target.reference.samples });
        const record = {
          arm: 'P3_SYNTHETIC_OVERLAP',
          sampleKey: `${target.shortId}__p3__${mixture.sampleId}`,
          targetId: target.itemId,
          mixtureId: mixture.sampleId,
          identity: mixtureIdentityFor('P3_SYNTHETIC_OVERLAP', target, mixture, overlap.samples),
          construction: {
            synthetic: true,
            rule: overlap.rule,
            targetGain: overlap.target.gain,
            interfererGain: overlap.interferer.gain,
            targetSourceRms: overlap.target.sourceRms,
            interfererSourceRms: overlap.interferer.sourceRms,
            targetCrest: overlap.target.crest,
            interfererCrest: overlap.interferer.crest,
            equalRmsLevel: overlap.targetRms,
            requestedEqualRmsLevel: overlap.requestedTargetRms,
            peakCeiling: overlap.peakCeiling,
            peakSafeLevel: overlap.peakSafeLevel,
            mixtureRms: overlap.mixtureRms,
            mixturePeak: overlap.mixturePeak,
          },
          reading: summarizeSyntheticOverlap({
            output: result.audio,
            mixture: overlap.samples,
            target: target.clean.samples,
            interferer: mixture.samples,
            construction: overlap,
          }),
        };
        await writeAudio(record, result.audio);
        records.push(record);
      }
    }
  }
  return records;
}

function recordsFor(records, arm) {
  return records.filter((record) => record.arm === arm);
}

function assembleArms(records) {
  const p0 = recordsFor(records, 'P0_C_ONLY');
  const p1 = recordsFor(records, 'P1_B_ONLY');
  const p2 = recordsFor(records, 'P2_B_TO_C');
  const p3 = recordsFor(records, 'P3_SYNTHETIC_OVERLAP');

  const p0Similarities = p0.map((record) => record.reading.outputInputSimilarity);
  const p1Similarities = p1.map((record) => record.reading.outputInputSimilarity);
  const p1FalseKeeps = p1.filter((record) => record.reading.falseKeep === true);

  return {
    P0_C_ONLY: {
      description: 'target (C) presented alone; retention, polarity and no-op diagnostics',
      samples: p0,
      sampleCount: p0.length,
      targetSiSdrDbMean: mean(p0.map((record) => record.reading.targetSiSdrDb)),
      outputInputPearsonMean: mean(p0Similarities.map((reading) => reading.pearson)),
      outputInputCosineMean: mean(p0Similarities.map((reading) => reading.cosine)),
      leastSquaresGainMean: mean(p0Similarities.map((reading) => reading.leastSquaresGain)),
      outputRmsMean: mean(p0.map((record) => record.reading.outputRms)),
      inputRmsMean: mean(p0.map((record) => record.reading.inputRms)),
      polarity: polaritySummary(p0Similarities.map((reading) => reading.polarity)),
    },
    P1_B_ONLY: {
      description:
        'interferer (B) alone with the enrolled target absent; verdict is false-keep / residual energy, never SI-SDRi',
      samples: p1,
      sampleCount: p1.length,
      falseKeep: p1FalseKeeps.length > 0,
      falseKeepCount: p1FalseKeeps.length,
      falseKeepRate: p1.length === 0 ? null : p1FalseKeeps.length / p1.length,
      falseKeepThreshold: p1.length === 0 ? null : p1[0].reading.falseKeepThreshold,
      falseKeptMixtures: p1FalseKeeps.map((record) => record.mixtureId),
      residualEnergyRatioMean: mean(p1.map((record) => record.reading.residualEnergyRatio)),
      residualEnergyRatioMax: p1.length === 0 ? null : Math.max(...p1.map((record) => record.reading.residualEnergyRatio)),
      suppressionDbMean: mean(p1.map((record) => record.reading.suppressionDb)),
      outputInputPearsonMean: mean(p1Similarities.map((reading) => reading.pearson)),
      polarity: polaritySummary(p1Similarities.map((reading) => reading.polarity)),
      siSdriDb: null,
      siSdriPolicy: 'not-computed-target-absent',
    },
    P2_B_TO_C: {
      description: 'interferer -> silence gap -> target, sequentially; B suppression, C retention, partition, gap/boundary',
      samples: p2,
      sampleCount: p2.length,
      bSuppressionDbMean: mean(p2.map((record) => record.reading.bSuppressionDb)),
      bResidualEnergyRatioMean: mean(p2.map((record) => record.reading.bResidualEnergyRatio)),
      cRetentionPearsonMean: mean(
        p2.map((record) => record.reading.cRetention.similarity.pearson),
      ),
      cRetentionSiSdrDbMean: mean(p2.map((record) => record.reading.cRetention.siSdrDb)),
      gapEnergyFractionMean: mean(
        p2.map((record) => record.reading.partition.regions.gap.energyFraction),
      ),
      bEnergyFractionMean: mean(
        p2.map((record) => record.reading.partition.regions.b.energyFraction),
      ),
      cEnergyFractionMean: mean(
        p2.map((record) => record.reading.partition.regions.c.energyFraction),
      ),
      gapRmsMean: mean(p2.map((record) => record.reading.partition.gapRms)),
      bToGapStepMean: mean(p2.map((record) => record.reading.partition.boundary.bToGapStep)),
      gapToCStepMean: mean(p2.map((record) => record.reading.partition.boundary.gapToCStep)),
      polarity: polaritySummary(
        p2.map((record) => record.reading.cRetention.similarity.polarity),
      ),
    },
    P3_SYNTHETIC_OVERLAP: {
      description:
        'synthetic equal-RMS interferer+target overlap; explicitly NOT the round1 corpus mixtures (which use pre-registered SNR levels)',
      synthetic: true,
      scalingRule:
        p3.length === 0 ? 'synthetic equal-rms: both components scaled to the same RMS before summing' : p3[0].construction.rule,
      samples: p3,
      sampleCount: p3.length,
      targetSiSdriDbMean: mean(p3.map((record) => record.reading.targetSiSdriDb)),
      targetRetentionPearsonMean: mean(
        p3.map((record) => record.reading.targetRetention.similarity.pearson),
      ),
      interferenceLeakageMean: mean(p3.map((record) => record.reading.interferenceLeakage.cosine)),
      interferenceLeakageDbMean: mean(p3.map((record) => record.reading.interferenceLeakage.db)),
      polarity: polaritySummary(p3.map((record) => record.reading.polarity)),
    },
  };
}

function compareRuns(runRecords) {
  if (runRecords.length < 2) {
    return { repeats: runRecords.length, compared: false, float32ShaMatch: null, keyMetricsMatch: null, mismatches: [] };
  }
  const first = new Map(runRecords[0].map((record) => [record.sampleKey, record]));
  const mismatches = [];
  for (let index = 1; index < runRecords.length; index += 1) {
    for (const record of runRecords[index]) {
      const baseline = first.get(record.sampleKey);
      if (baseline === undefined) {
        mismatches.push({ sampleKey: record.sampleKey, reason: 'sample missing from run 1' });
        continue;
      }
      if (baseline.output.float32Sha256 !== record.output.float32Sha256) {
        mismatches.push({
          sampleKey: record.sampleKey,
          run: index + 1,
          reason: 'output float32 sha256 differs',
          expected: baseline.output.float32Sha256,
          actual: record.output.float32Sha256,
        });
      }
      if (JSON.stringify(baseline.reading) !== JSON.stringify(record.reading)) {
        mismatches.push({ sampleKey: record.sampleKey, run: index + 1, reason: 'key metrics differ' });
      }
    }
  }
  return {
    repeats: runRecords.length,
    compared: true,
    float32ShaMatch: mismatches.every((mismatch) => mismatch.reason !== 'output float32 sha256 differs'),
    keyMetricsMatch: mismatches.every((mismatch) => mismatch.reason !== 'key metrics differ'),
    mismatches,
  };
}

async function main() {
  const { values, threads, repeat, limit } = parseOptions();

  const audioDir = resolve(values['audio-dir']);
  if (isInsideRepo(audioDir)) {
    fail(
      'audio-dir-inside-repo',
      `${audioDir} resolves inside ${REPO_ROOT}; arm audio must go to a private directory outside the repo`,
    );
  }
  await mkdir(audioDir, { recursive: true, mode: 0o700 });

  const modelDir = resolve(values.model);
  if (!isAbsolute(values.model)) {
    fail('model-not-absolute', `--model must be an absolute path, got ${values.model}`);
  }
  if (!existsSync(modelDir)) {
    fail('model-missing', modelDir);
  }

  const { manifest, absolute: manifestPath, manifestSha256 } = await loadManifest(values.manifest);
  const manifestDir = dirname(manifestPath);

  let overrideReference = null;
  if (values.reference !== undefined) {
    const referencePath = resolve(values.reference);
    const bytes = await readFile(referencePath).catch(() => fail('reference-missing', referencePath));
    const declared = values['reference-sha256'];
    const actual = sha256(bytes);
    if (actual !== declared) {
      fail('reference-sha-mismatch', `${referencePath}: declared ${declared}, disk ${actual}`);
    }
    const audio = toWav(bytes, referencePath);
    overrideReference = {
      path: referencePath,
      repoPath: repoRelativeOrAbsolute(referencePath),
      source: 'cli-override',
      wavSha256: actual,
      sampleSha256: sha256Float32(audio.samples),
      declaredSampleSha256: declared,
      samples: audio.samples,
    };
  }

  const { targets, excluded } = await prepareTargets({ manifest, manifestDir, overrideReference, limit });

  // Verify the model package through the real library loader (sha256sums,
  // metadata, supported family) before any inference is attempted.
  let extractor;
  try {
    extractor = await WeSepExtractor.load({ modelDir, threads });
  } catch (error) {
    fail('model-identity-mismatch', error instanceof Error ? error.message : String(error));
  }
  const info = extractor.info();
  const modelMetadataBytes = await readFile(join(modelDir, 'metadata.json'));
  const modelSumsBytes = await readFile(join(modelDir, 'sha256sums'));
  const modelOnnxBytes = await readFile(join(modelDir, 'model.onnx'));
  const model = {
    modelDir: repoRelativeOrAbsolute(modelDir),
    family: info.family,
    sourceRevision: info.sourceRevision,
    onnxSha256: info.modelSha256,
    onnxBytes: modelOnnxBytes.byteLength,
    metadataSha256: sha256(modelMetadataBytes),
    sha256sumsSha256: sha256(modelSumsBytes),
    opset: info.opset,
    outputNormalization: info.outputNormalization,
    runtime: info.runtime,
    threads: info.threads,
    requestedThreads: info.requestedThreads,
    limits: info.limits,
    verified: true,
  };

  const runRecords = [];
  for (let runIndex = 1; runIndex <= repeat; runIndex += 1) {
    runRecords.push(await evaluateOnce({ extractor, targets, audioDir, runIndex }));
  }

  const arms = assembleArms(runRecords[0]);
  const reproducibility = compareRuns(runRecords);
  const evidence = {
    schema: SCHEMA,
    task: 'gap-p0-p3-evidence-runner',
    generatedAt: new Date().toISOString(),
    identity: {
      manifest: {
        path: repoRelativeOrAbsolute(manifestPath),
        sha256: manifestSha256,
        schema: manifest.schema,
        status: manifest.status ?? null,
        sampleRate: manifest.sample_rate ?? null,
        sampleSet: manifest.mode ?? null,
      },
      model,
      referenceOverride: overrideReference === null ? null : {
        path: overrideReference.path,
        wavSha256: overrideReference.wavSha256,
        sampleSha256: overrideReference.sampleSha256,
      },
    },
    scope: {
      targets: targets.map((target) => ({
        targetId: target.itemId,
        evaluationSeconds: target.evaluationSeconds,
        cleanSha256: target.clean.sha256,
        referenceWavSha256: target.reference.wavSha256,
        referenceSampleSha256: target.reference.sampleSha256,
        referenceSource: target.reference.source,
        mixtures: target.mixtures.map((mixture) => ({
          mixtureId: mixture.sampleId,
          snrDb: mixture.snrDb,
          interfererSha256: mixture.identity.sha256,
          interfererWindowStartSample: mixture.identity.windowStartSample,
          interfererWindowSamples: mixture.identity.windowSamples,
          interfererGain: mixture.identity.gain,
        })),
      })),
      excluded,
    },
    definitions: {
      falseKeep:
        'P1 per-sample verdict: residual RMS ratio rms(output)/rms(input) >= falseKeepThreshold ' +
        '(0.1 => less than ~20 dB of attenuation). The measured ratio is recorded, so any reader can re-judge.',
      p1NoSiSdri:
        'P1 never computes SI-SDRi: the target is absent from the mixture, so an SI-SDR against it is undefined, ' +
        'not a quality reading. siSdriDb is pinned to null.',
      p3Synthetic:
        'P3 scales target and interferer each to the same RMS before summing; it is synthetic and is NOT a round1 ' +
        'corpus mixture (round1 uses pre-registered SNR levels).',
      sequential:
        'P2 concatenates interferer, a 0.5 s zero gap, then target; regions are scored separately and boundary ' +
        'steps at B->gap and gap->C are recorded.',
      identity:
        'Every source/reference WAV and the model package are re-hashed from disk; a mismatch is a refusal, ' +
        'not a warning. Arm mixtures are additionally identified by their float32 sha256.',
    },
    reproducibility,
    targetsEvaluated: targets.length,
    armOrder: [...ARM_IDS],
    arms,
  };

  const outPath = resolve(values.out);
  await mkdir(dirname(outPath), { recursive: true });
  const temporary = `${outPath}.tmp-${process.pid}`;
  await writeFile(temporary, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  await rename(temporary, outPath);

  const p1 = arms.P1_B_ONLY;
  console.log(
    `target-absent evidence: ${targets.length} targets, ${Object.values(arms).reduce((sum, arm) => sum + arm.sampleCount, 0)} arm samples`,
  );
  console.log(
    `P1: samples=${p1.sampleCount} falseKeep=${p1.falseKeep} falseKeepCount=${p1.falseKeepCount} ` +
      `residualRatioMax=${p1.residualEnergyRatioMax} siSdriDb=${String(p1.siSdriDb)}`,
  );
  console.log(
    `P3: samples=${arms.P3_SYNTHETIC_OVERLAP.sampleCount} synthetic=${arms.P3_SYNTHETIC_OVERLAP.synthetic} ` +
      `targetSiSdriDbMean=${arms.P3_SYNTHETIC_OVERLAP.targetSiSdriDbMean}`,
  );
  console.log(`reproducibility: ${JSON.stringify(reproducibility)}`);
  console.log(`wrote ${repoRelativeOrAbsolute(outPath)} (${basename(outPath)})`);
}

main().catch((error) => {
  fail('runner-failed', error instanceof Error ? error.stack ?? error.message : String(error), 1);
});
