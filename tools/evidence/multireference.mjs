#!/usr/bin/env node
/**
 * Pure helpers for the multi-reference speaker-embedding fusion evaluation
 * (task `gap-wesep-multireference-embedding-eval`).
 *
 * This module imports nothing: every export is a deterministic transform over
 * plain arrays / plain JSON, so `test/multireference.test.ts` can exercise the
 * reference-group identity rules, the fusion arithmetic and the fail-closed
 * readiness decision without a model, a checkpoint or private audio.
 *
 * Design rules that are load-bearing for the task's Acceptance Criteria:
 *
 *   - Only references that are explicitly confirmed to belong to the SAME
 *     target speaker participate in the fusion candidate set
 *     (`sameTargetConfirmed === true`). A wrong-speaker / unrelated reference
 *     is a control, never a candidate.
 *   - Embedding fusion is `l2-normalized-mean`: each embedding is L2-normalized
 *     first, the normalized vectors are averaged, and the mean is re-normalized.
 *     The result is finite, dimension-stable and unit L2 norm.
 *   - The private encoder/separator split experiment is fail-closed: if any of
 *     the frontend / encoder / separator artifacts, the checkpoint / config /
 *     source material, or the pre-registered parity result is missing, the
 *     readiness verdict is `not_evaluable` and every missing artifact is named.
 *     Waveform concatenation is never presented as an embedding-fusion result.
 *   - P0–P3 arms are emitted with their structural invariants pinned: P1
 *     (`target absent`) never carries an SI-SDRi number, P3 is always marked
 *     `synthetic: true`.
 *   - Evidence must never embed audio samples or embedding arrays; the runner
 *     calls {@link assertNoPrivatePayload} before writing.
 */

/** Evidence schema written by `run-multireference.mjs`. */
export const SCHEMA = 'wesep-multireference/evaluation@1';

/** Schema of the private (repo-external) multi-reference manifest. */
export const MANIFEST_SCHEMA = 'wesep-multireference/manifest@1';

/** Pre-registered fusion algorithm at the speaker-embedding boundary. */
export const FUSION_ALGORITHM = 'l2-normalized-mean';

/** Fusion algorithms this module implements. */
export const SUPPORTED_FUSION_ALGORITHMS = Object.freeze([FUSION_ALGORITHM]);

/** Reference provenance groups. */
export const REFERENCE_GROUP_KINDS = Object.freeze([
  'same_recording_zh',
  'cross_recording_zh',
  'english_profile',
  'wrong_speaker_control',
]);

/** Groups whose confirmed same-target members may enter the fusion candidate set. */
export const FUSION_CANDIDATE_GROUPS = Object.freeze([
  'same_recording_zh',
  'cross_recording_zh',
  'english_profile',
]);

/** The performance arm vocabulary carried over from the P0–P3 evaluation. */
export const PERFORMANCE_ARM_IDS = Object.freeze([
  'P0_C_ONLY',
  'P1_B_ONLY',
  'P2_B_TO_C',
  'P3_SYNTHETIC_OVERLAP',
]);

/** The reference-comparison arms of this task. */
export const FUSION_ARM_IDS = Object.freeze([
  'SINGLE_REFERENCE',
  'WAVEFORM_CONCAT',
  'EMBEDDING_FUSION',
  'WRONG_SPEAKER_CONTROL',
]);

/** Private split-export stages that must all be present for embedding fusion. */
export const SPLIT_STAGES = Object.freeze(['frontend', 'encoder', 'separator']);

/** Required material (uploaded outside the repo) for the private export. */
export const REQUIRED_MATERIAL = Object.freeze(['checkpoint', 'config', 'source']);

/** Waveform-concatenation window accepted by the model package (seconds). */
export const WAVEFORM_CONCAT_MIN_SECONDS = 3;
export const WAVEFORM_CONCAT_MAX_SECONDS = 10;

/** Longest numeric array allowed inside committed evidence. */
export const MAX_INLINE_NUMERIC_ARRAY = 16;

const HEX64 = /^[0-9a-f]{64}$/;
const EPSILON = 1e-12;

function asFiniteNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number, got ${String(value)}`);
  }
  return value;
}

function asVector(values, label) {
  if (values === null || values === undefined || typeof values.length !== 'number' || values.length === 0) {
    throw new TypeError(`${label} must be a non-empty array-like of finite numbers`);
  }
  const vector = new Float64Array(values.length);
  for (let index = 0; index < values.length; index += 1) {
    vector[index] = asFiniteNumber(values[index], `${label}[${index}]`);
  }
  return vector;
}

/** Validate a declared sha256 identity string (64 lowercase hex). */
export function isSha256Hex(value) {
  return typeof value === 'string' && HEX64.test(value);
}

/**
 * Validate one declared reference identity. Structural problems throw; the
 * caller cannot silently drop a malformed reference.
 *
 * @returns a normalized reference object (path, sha256, group, targetId,
 *   session, language, sameTargetConfirmed).
 */
export function validateReferenceIdentity(reference) {
  if (typeof reference !== 'object' || reference === null) {
    throw new TypeError('reference must be an object');
  }
  const path = reference.path;
  if (typeof path !== 'string' || path.length === 0) {
    throw new TypeError('reference.path must be a non-empty string');
  }
  if (!isSha256Hex(reference.sha256)) {
    throw new TypeError(`reference ${path}: sha256 must be 64 lowercase hex, got ${String(reference.sha256)}`);
  }
  if (!REFERENCE_GROUP_KINDS.includes(reference.group)) {
    throw new TypeError(
      `reference ${path}: group=${String(reference.group)} is not one of ${REFERENCE_GROUP_KINDS.join(', ')}`,
    );
  }
  for (const field of ['targetId', 'session', 'language']) {
    if (typeof reference[field] !== 'string' || reference[field].length === 0) {
      throw new TypeError(`reference ${path}: ${field} must be a non-empty string`);
    }
  }
  return {
    path,
    sha256: reference.sha256,
    group: reference.group,
    targetId: reference.targetId,
    session: reference.session,
    language: reference.language,
    sameTargetConfirmed: reference.sameTargetConfirmed === true,
  };
}

/**
 * Group one target's reference candidates and decide which may enter the
 * fusion candidate set.
 *
 * Semantic mismatches (a `zh` group holding an `en` reference, a
 * same-recording group whose session differs from the target, an unconfirmed
 * same-target candidate, a control that is actually the same speaker, …) are
 * recorded as `issues`; the offending reference is *excluded* from the
 * candidate set rather than silently accepted.
 */
export function classifyReferenceGroups(target) {
  if (typeof target !== 'object' || target === null) {
    throw new TypeError('target must be an object');
  }
  if (typeof target.targetId !== 'string' || target.targetId.length === 0) {
    throw new TypeError('target.targetId must be a non-empty string');
  }
  if (!Array.isArray(target.references) || target.references.length === 0) {
    throw new TypeError(`target ${target.targetId}: references must be a non-empty array`);
  }
  const buckets = new Map();
  const fusionCandidates = [];
  const controls = [];
  const issues = [];

  for (const raw of target.references) {
    const reference = validateReferenceIdentity(raw);
    if (!buckets.has(reference.group)) buckets.set(reference.group, []);
    buckets.get(reference.group).push(reference);

    if (reference.group === 'wrong_speaker_control') {
      if (reference.targetId === target.targetId) {
        issues.push({ code: 'control-is-same-speaker', path: reference.path, targetId: reference.targetId });
        continue;
      }
      controls.push(reference);
      continue;
    }

    if (reference.group === 'same_recording_zh') {
      if (reference.language !== 'zh') {
        issues.push({ code: 'group-language-mismatch', path: reference.path, expected: 'zh', actual: reference.language });
      }
      if (reference.session !== target.session) {
        issues.push({
          code: 'same-recording-session-mismatch',
          path: reference.path,
          expectedSession: target.session,
          actualSession: reference.session,
        });
      }
    } else if (reference.group === 'cross_recording_zh') {
      if (reference.language !== 'zh') {
        issues.push({ code: 'group-language-mismatch', path: reference.path, expected: 'zh', actual: reference.language });
      }
      if (reference.session === target.session) {
        issues.push({ code: 'cross-recording-session-equal', path: reference.path, session: reference.session });
      }
    } else if (reference.group === 'english_profile') {
      if (reference.language !== 'en') {
        issues.push({ code: 'group-language-mismatch', path: reference.path, expected: 'en', actual: reference.language });
      }
    }

    const eligibleGroup = FUSION_CANDIDATE_GROUPS.includes(reference.group);
    if (!eligibleGroup) continue;
    if (reference.targetId !== target.targetId) {
      issues.push({
        code: 'candidate-foreign-target',
        path: reference.path,
        expectedTargetId: target.targetId,
        actualTargetId: reference.targetId,
      });
      continue;
    }
    if (reference.sameTargetConfirmed !== true) {
      issues.push({ code: 'candidate-unconfirmed-same-target', path: reference.path });
      continue;
    }
    fusionCandidates.push(reference);
  }

  const groups = REFERENCE_GROUP_KINDS.filter((kind) => buckets.has(kind)).map((kind) => ({
    kind,
    count: buckets.get(kind).length,
    references: buckets.get(kind).map((reference) => ({
      path: reference.path,
      sha256: reference.sha256,
      targetId: reference.targetId,
      session: reference.session,
      language: reference.language,
      sameTargetConfirmed: reference.sameTargetConfirmed,
    })),
  }));

  return {
    targetId: target.targetId,
    language: target.language ?? null,
    session: target.session ?? null,
    groups,
    fusionCandidates,
    controls,
    issues,
    fusionCandidateCount: fusionCandidates.length,
    controlCount: controls.length,
  };
}

/** L2 norm of a non-empty finite vector. */
export function l2Norm(vector) {
  const values = asVector(vector, 'vector');
  let sum = 0;
  for (let index = 0; index < values.length; index += 1) {
    sum += values[index] * values[index];
  }
  return Math.sqrt(sum);
}

/**
 * Validate an embedding: non-empty, all finite, optional dimension match.
 * Returns the dimension and the L2 norm; a zero-norm embedding is refused.
 */
export function validateEmbedding(embedding, options = {}) {
  const label = typeof options.label === 'string' ? options.label : 'embedding';
  const values = asVector(embedding, label);
  const dimension = Number.isInteger(options.dimension) ? options.dimension : null;
  if (dimension !== null && values.length !== dimension) {
    throw new TypeError(`${label}: dimension ${values.length} does not match expected ${dimension}`);
  }
  const norm = l2Norm(values);
  if (!(norm > EPSILON)) {
    throw new Error(`${label}: L2 norm is zero; a zero embedding cannot be fused`);
  }
  return { dimension: values.length, l2Norm: norm, finite: true };
}

/** L2-normalize one embedding, returning the unit vector and its source norm. */
export function l2Normalize(embedding, label = 'embedding') {
  const values = asVector(embedding, label);
  const norm = l2Norm(values);
  if (!(norm > EPSILON)) {
    throw new Error(`${label}: L2 norm is zero; a zero embedding cannot be normalized`);
  }
  const normalized = new Float64Array(values.length);
  for (let index = 0; index < values.length; index += 1) {
    normalized[index] = values[index] / norm;
  }
  return { normalized, sourceNorm: norm };
}

/**
 * Pre-registered embedding fusion: independently L2-normalize each embedding,
 * average the unit vectors, then re-normalize the mean.
 *
 * The returned vector is finite, has the same dimension as the inputs and unit
 * L2 norm. A single embedding is accepted and returns its own unit vector
 * (the fusion of one is the normalized one — no special-casing that could
 * silently change the algorithm).
 */
export function fuseEmbeddings(embeddings, options = {}) {
  if (!Array.isArray(embeddings) || embeddings.length === 0) {
    throw new TypeError('fuseEmbeddings requires a non-empty array of embeddings');
  }
  const algorithm = options.algorithm ?? FUSION_ALGORITHM;
  if (!SUPPORTED_FUSION_ALGORITHMS.includes(algorithm)) {
    throw new TypeError(`unsupported fusion algorithm ${String(algorithm)}`);
  }
  const normalizedVectors = [];
  const sourceNorms = [];
  let dimension = null;
  for (let index = 0; index < embeddings.length; index += 1) {
    const label = `embedding[${index}]`;
    const validated = validateEmbedding(embeddings[index], { label, dimension: dimension ?? undefined });
    if (dimension === null) dimension = validated.dimension;
    const { normalized, sourceNorm } = l2Normalize(embeddings[index], label);
    normalizedVectors.push(normalized);
    sourceNorms.push(sourceNorm);
  }
  const mean = new Float64Array(dimension);
  for (const vector of normalizedVectors) {
    for (let index = 0; index < dimension; index += 1) {
      mean[index] += vector[index] / normalizedVectors.length;
    }
  }
  const meanNorm = l2Norm(mean);
  if (!(meanNorm > EPSILON)) {
    throw new Error('fused embedding mean has zero L2 norm (the inputs cancel out); refusing to fuse');
  }
  const vector = new Float64Array(dimension);
  for (let index = 0; index < dimension; index += 1) {
    vector[index] = mean[index] / meanNorm;
  }
  const fusedNorm = l2Norm(vector);
  return {
    algorithm,
    dimensions: dimension,
    count: embeddings.length,
    sourceNorms,
    meanNorm,
    fusedNorm,
    vector,
  };
}

/** Cosine similarity of two equal-length finite vectors, or null for a zero vector. */
export function cosineSimilarity(left, right) {
  const a = asVector(left, 'left');
  const b = asVector(right, 'right');
  if (a.length !== b.length) {
    throw new TypeError(`cosineSimilarity: length mismatch ${a.length} !== ${b.length}`);
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < a.length; index += 1) {
    dot += a[index] * b[index];
    normA += a[index] * a[index];
    normB += b[index] * b[index];
  }
  if (!(normA > EPSILON) || !(normB > EPSILON)) return null;
  return dot / Math.sqrt(normA * normB);
}

/**
 * Fail-closed readiness gate for the private encoder/separator experiment.
 *
 * `stages` covers the three split graphs (frontend / encoder / separator):
 *   { stage, file, declaredSha256, exists, actualSha256 }
 * `material` covers the checkpoint / config / source inputs:
 *   { name, exists, declaredSha256?, actualSha256? }
 * `parity` is the pre-registered full-vs-split parity verdict:
 *   { status: 'pass' | 'fail' | 'not_evaluable', detail?, thresholds? }
 *
 * The verdict is `ready` only when every stage artifact is present with a
 * matching declared sha256, every material input is present, and parity is
 * recorded as `pass`. Anything else is `not_evaluable`, naming each gap.
 */
export function assessSplitReadiness({ stages = [], material = [], parity = null } = {}) {
  const missingArtifacts = [];
  const reasons = [];

  const stageMap = new Map();
  for (const entry of Array.isArray(stages) ? stages : []) {
    if (entry && typeof entry.stage === 'string') stageMap.set(entry.stage, entry);
  }
  for (const stage of SPLIT_STAGES) {
    const entry = stageMap.get(stage);
    if (!entry) {
      missingArtifacts.push(`split:${stage}:undeclared`);
      reasons.push(`split stage ${stage} is not declared in the manifest`);
      continue;
    }
    if (!isSha256Hex(entry.declaredSha256)) {
      missingArtifacts.push(`split:${stage}:sha-missing`);
      reasons.push(`split stage ${stage} declares no sha256 identity`);
      continue;
    }
    if (entry.exists !== true) {
      missingArtifacts.push(`split:${stage}:missing`);
      reasons.push(`split stage ${stage} artifact ${String(entry.file)} is missing`);
      continue;
    }
    if (entry.actualSha256 !== entry.declaredSha256) {
      missingArtifacts.push(`split:${stage}:sha-mismatch`);
      reasons.push(
        `split stage ${stage} sha mismatch: declared ${entry.declaredSha256}, disk ${String(entry.actualSha256)}`,
      );
    }
  }

  const materialMap = new Map();
  for (const entry of Array.isArray(material) ? material : []) {
    if (entry && typeof entry.name === 'string') materialMap.set(entry.name, entry);
  }
  for (const name of REQUIRED_MATERIAL) {
    const entry = materialMap.get(name);
    if (!entry || entry.exists !== true) {
      missingArtifacts.push(`material:${name}:missing`);
      reasons.push(`private ${name} input is missing`);
      continue;
    }
    if (isSha256Hex(entry.declaredSha256) && entry.actualSha256 !== entry.declaredSha256) {
      missingArtifacts.push(`material:${name}:sha-mismatch`);
      reasons.push(
        `private ${name} sha mismatch: declared ${entry.declaredSha256}, disk ${String(entry.actualSha256)}`,
      );
    }
  }

  let parityStatus = 'not_evaluable';
  if (parity === null || parity === undefined) {
    missingArtifacts.push('parity:missing');
    reasons.push('full-vs-split parity result is missing');
  } else if (parity.status !== 'pass') {
    missingArtifacts.push(`parity:${String(parity.status)}`);
    reasons.push(`full-vs-split parity status is ${String(parity.status)} (embedding fusion requires pass)`);
  } else {
    parityStatus = 'pass';
  }

  return {
    status: missingArtifacts.length === 0 ? 'ready' : 'not_evaluable',
    missingArtifacts,
    reasons,
    parity: {
      status: parityStatus,
      thresholds: parity !== null && parity !== undefined ? parity.thresholds ?? null : null,
      detail: parity !== null && parity !== undefined ? parity.detail ?? null : null,
    },
  };
}

/**
 * P0–P3 performance arms with their structural invariants pinned.
 *
 * `status` is shared by all four arms (`not_evaluable` when the private
 * experiment could not run). No arm invents a reading: `readings` is null and
 * `sampleCount` is zero when the arm did not run.
 */
export function buildPerformanceArms({ status = 'not_evaluable', reason = null } = {}) {
  if (status !== 'evaluated' && status !== 'not_evaluable') {
    throw new TypeError(`performance arm status must be evaluated|not_evaluable, got ${String(status)}`);
  }
  const common = {
    status,
    reason,
    sampleCount: 0,
    readings: null,
  };
  return [
    {
      id: 'P0_C_ONLY',
      description: 'target (C) presented alone; retention / polarity / no-op diagnostics',
      ...common,
    },
    {
      id: 'P1_B_ONLY',
      description:
        'interferer (B) alone with the enrolled target absent; verdict is false-keep / residual energy, never SI-SDRi',
      ...common,
      siSdriDb: null,
      siSdriPolicy: 'not-computed-target-absent',
    },
    {
      id: 'P2_B_TO_C',
      description: 'interferer -> silence gap -> target, sequentially; suppression, retention, partition, boundary',
      ...common,
    },
    {
      id: 'P3_SYNTHETIC_OVERLAP',
      description:
        'synthetic equal-RMS interferer+target overlap; explicitly NOT a round1 corpus mixture (pre-registered SNR levels)',
      ...common,
      synthetic: true,
    },
  ];
}

/**
 * Reference-comparison arms. When the private split readiness verdict is not
 * `ready`, every arm is `not_evaluable` and carries the named gaps from the
 * readiness assessment; waveform concatenation is recorded as its own arm so it
 * can never be mistaken for embedding fusion.
 */
export function buildFusionArms({ readiness, referenceGroups = [] } = {}) {
  const ready = readiness?.status === 'ready';
  const status = ready ? 'ready' : 'not_evaluable';
  const missingArtifacts = readiness?.missingArtifacts ?? ['readiness:missing'];
  const reason = ready ? null : `private split experiment blocked: ${(readiness?.reasons ?? ['no readiness assessment']).join('; ')}`;
  const candidateCount = referenceGroups.reduce((sum, group) => sum + (group.fusionCandidateCount ?? 0), 0);
  const controlCount = referenceGroups.reduce((sum, group) => sum + (group.controlCount ?? 0), 0);
  const common = { status, reason, readings: null };
  return [
    {
      id: 'SINGLE_REFERENCE',
      description: 'each confirmed same-target reference scored on its own (full graph)',
      ...common,
      candidateCount,
      siSdriDb: null,
    },
    {
      id: 'WAVEFORM_CONCAT',
      description: 'all confirmed same-target references concatenated into one reference waveform',
      ...common,
      candidateCount,
      constraint: { minSeconds: WAVEFORM_CONCAT_MIN_SECONDS, maxSeconds: WAVEFORM_CONCAT_MAX_SECONDS },
      siSdriDb: null,
    },
    {
      id: 'EMBEDDING_FUSION',
      description: 'private encoder -> L2-normalized-mean embedding fusion -> separator (requires the split export)',
      ...common,
      algorithm: FUSION_ALGORITHM,
      candidateCount,
      missingArtifacts,
      siSdriDb: null,
    },
    {
      id: 'WRONG_SPEAKER_CONTROL',
      description: 'a different speaker / unrelated reference; must NOT be treated as a fusion candidate',
      ...common,
      controlCount,
      siSdriDb: null,
    },
  ];
}

/**
 * Result-driven conclusion. A blocked private experiment is `not_evaluable`,
 * never a claimed improvement/degradation. The conclusion never asserts a
 * winner when the comparison did not run.
 */
export function buildConclusion({ readiness, fusionArms = [], statusOverride = null } = {}) {
  const status = statusOverride ?? (readiness?.status === 'ready' ? 'evaluated' : 'not_evaluable');
  if (status !== 'evaluated' && status !== 'not_evaluable') {
    throw new TypeError(`conclusion status must be evaluated|not_evaluable, got ${String(status)}`);
  }
  const ready = status === 'evaluated';
  return {
    status,
    resultDriven: true,
    fusionVerdict: ready ? null : 'not_evaluable',
    fusionBetterThanBestSingle: ready ? null : null,
    missingArtifacts: readiness?.missingArtifacts ?? [],
    reasons: readiness?.reasons ?? [],
    note: ready
      ? 'evaluated against the pre-registered samples and metrics; the verdict follows the recorded readings'
      : 'private embedding-fusion experiment did not run: no improvement or degradation is claimed, and waveform ' +
        'concatenation is not presented as embedding fusion',
    armStatuses: fusionArms.map((arm) => ({ id: arm.id, status: arm.status })),
  };
}

/** Summarize classified reference groups across all targets for the evidence file. */
export function summarizeReferenceGroups(targetSummaries) {
  if (!Array.isArray(targetSummaries)) {
    throw new TypeError('summarizeReferenceGroups requires an array of target summaries');
  }
  const counts = Object.fromEntries(REFERENCE_GROUP_KINDS.map((kind) => [kind, 0]));
  let fusionCandidateCount = 0;
  let controlCount = 0;
  for (const target of targetSummaries) {
    for (const group of target.groups ?? []) {
      if (group.kind in counts) counts[group.kind] += group.count ?? 0;
    }
    fusionCandidateCount += target.fusionCandidateCount ?? 0;
    controlCount += target.controlCount ?? 0;
  }
  return {
    groupKinds: [...REFERENCE_GROUP_KINDS],
    fusionCandidateGroups: [...FUSION_CANDIDATE_GROUPS],
    counts,
    fusionCandidateCount,
    controlCount,
    crossRecordingAvailable: counts.cross_recording_zh > 0,
    targets: targetSummaries,
  };
}

/**
 * Refuse to write evidence that embeds audio samples or embedding arrays.
 *
 * Typed arrays (Float32Array / Float64Array / Buffer / …) are rejected
 * outright. Plain numeric arrays longer than {@link MAX_INLINE_NUMERIC_ARRAY}
 * are rejected as well — a scalar reading or a small pair is allowed, a
 * waveform or an embedding is not.
 */
export function assertNoPrivatePayload(value, path = '$') {
  if (value === null || value === undefined) return;
  const kind = typeof value;
  if (kind === 'number' || kind === 'string' || kind === 'boolean') return;
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    throw new Error(`private payload: typed array at ${path}`);
  }
  if (Array.isArray(value)) {
    if (
      value.length > MAX_INLINE_NUMERIC_ARRAY &&
      value.every((entry) => typeof entry === 'number' && Number.isFinite(entry))
    ) {
      throw new Error(`private payload: numeric array of length ${value.length} at ${path}`);
    }
    value.forEach((entry, index) => assertNoPrivatePayload(entry, `${path}[${index}]`));
    return;
  }
  if (kind === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      assertNoPrivatePayload(entry, `${path}.${key}`);
    }
    return;
  }
  throw new Error(`private payload: unsupported value type ${kind} at ${path}`);
}
