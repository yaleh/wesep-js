/**
 * Unit contracts for the multi-reference speaker-embedding fusion evaluation
 * (task `gap-wesep-multireference-embedding-eval`).
 *
 * These tests exercise the pure arithmetic in
 * `tools/evidence/multireference.mjs` only: no model, no checkpoint, no private
 * audio. The real private experiment is recorded separately in
 * `evidence/cli/multireference-evaluation.json`.
 *
 * Coverage required by the task's first Acceptance Criterion:
 *   - reference group identity / hash verification;
 *   - the fused embedding's shape / finite values / L2 normalization;
 *   - P1 target-absent never reports SI-SDRi;
 *   - P3 is marked synthetic;
 *   - a missing split artifact fails closed as `not_evaluable`.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

interface ReferenceCandidate {
  readonly path: string;
  readonly sha256: string;
  readonly group: string;
  readonly targetId: string;
  readonly session: string;
  readonly language: string;
  readonly sameTargetConfirmed?: boolean;
}

interface ReferenceTarget {
  readonly targetId: string;
  readonly language: string;
  readonly session: string;
  readonly references: readonly ReferenceCandidate[];
}

interface NormalizedReference {
  readonly path: string;
  readonly sha256: string;
  readonly group: string;
  readonly targetId: string;
  readonly session: string;
  readonly language: string;
  readonly sameTargetConfirmed: boolean;
}

interface GroupSummary {
  readonly targetId: string;
  readonly language: string | null;
  readonly session: string | null;
  readonly groups: ReadonlyArray<{ readonly kind: string; readonly count: number; readonly references: readonly NormalizedReference[] }>;
  readonly fusionCandidates: readonly NormalizedReference[];
  readonly controls: readonly NormalizedReference[];
  readonly issues: ReadonlyArray<{ readonly code: string; readonly path?: string }>;
  readonly fusionCandidateCount: number;
  readonly controlCount: number;
}

interface FusionResult {
  readonly algorithm: string;
  readonly dimensions: number;
  readonly count: number;
  readonly sourceNorms: readonly number[];
  readonly meanNorm: number;
  readonly fusedNorm: number;
  readonly vector: Float64Array;
}

interface StageDeclaration {
  readonly stage: string;
  readonly file?: string | null;
  readonly declaredSha256?: string | null;
  readonly exists: boolean;
  readonly actualSha256?: string | null;
}

interface MaterialDeclaration {
  readonly name: string;
  readonly exists: boolean;
  readonly declaredSha256?: string | null;
  readonly actualSha256?: string | null;
}

interface ParityDeclaration {
  readonly status: string;
  readonly thresholds?: unknown;
  readonly detail?: string | null;
}

interface Readiness {
  readonly status: 'ready' | 'not_evaluable';
  readonly missingArtifacts: readonly string[];
  readonly reasons: readonly string[];
  readonly parity: { readonly status: string };
}

interface Arm {
  readonly id: string;
  readonly status: string;
  readonly siSdriDb?: number | null;
  readonly siSdriPolicy?: string;
  readonly synthetic?: boolean;
  readonly missingArtifacts?: readonly string[];
  readonly [key: string]: unknown;
}

interface Conclusion {
  readonly status: string;
  readonly resultDriven: boolean;
  readonly fusionVerdict: string | null;
}

interface MultireferenceModule {
  readonly SCHEMA: string;
  readonly MANIFEST_SCHEMA: string;
  readonly FUSION_ALGORITHM: string;
  readonly REFERENCE_GROUP_KINDS: readonly string[];
  readonly FUSION_CANDIDATE_GROUPS: readonly string[];
  readonly PERFORMANCE_ARM_IDS: readonly string[];
  readonly FUSION_ARM_IDS: readonly string[];
  readonly SPLIT_STAGES: readonly string[];
  readonly REQUIRED_MATERIAL: readonly string[];
  readonly MAX_INLINE_NUMERIC_ARRAY: number;
  isSha256Hex(value: unknown): boolean;
  validateReferenceIdentity(reference: ReferenceCandidate): NormalizedReference;
  classifyReferenceGroups(target: ReferenceTarget): GroupSummary;
  l2Norm(vector: ArrayLike<number>): number;
  validateEmbedding(
    embedding: ArrayLike<number>,
    options?: { label?: string; dimension?: number },
  ): { dimension: number; l2Norm: number; finite: boolean };
  l2Normalize(embedding: ArrayLike<number>, label?: string): { normalized: Float64Array; sourceNorm: number };
  fuseEmbeddings(embeddings: readonly ArrayLike<number>[], options?: { algorithm?: string }): FusionResult;
  cosineSimilarity(left: ArrayLike<number>, right: ArrayLike<number>): number | null;
  assessSplitReadiness(options?: {
    stages?: readonly StageDeclaration[];
    material?: readonly MaterialDeclaration[];
    parity?: ParityDeclaration | null;
  }): Readiness;
  buildPerformanceArms(options?: { status?: string; reason?: string | null }): readonly Arm[];
  buildFusionArms(options?: { readiness?: Readiness; referenceGroups?: readonly GroupSummary[] }): readonly Arm[];
  buildConclusion(options?: {
    readiness?: Readiness;
    fusionArms?: readonly Arm[];
    statusOverride?: string | null;
  }): Conclusion;
  summarizeReferenceGroups(
    targets: readonly GroupSummary[],
  ): { counts: Record<string, number>; fusionCandidateCount: number; controlCount: number; crossRecordingAvailable: boolean };
  assertNoPrivatePayload(value: unknown, path?: string): void;
}

// Plain ESM (.mjs) outside the TypeScript program. A non-literal specifier
// keeps `tsc` from resolving it while tsx / Node type stripping resolves it at
// runtime relative to this test file.
const modulePath: string = '../tools/evidence/multireference.mjs';
const multireference = (await import(modulePath)) as MultireferenceModule;

const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);
const SHA_C = 'c'.repeat(64);
const SHA_D = 'd'.repeat(64);

function closeTo(actual: number | null, expected: number, tolerance = 1e-9): boolean {
  return actual !== null && Math.abs(actual - expected) <= tolerance;
}

const validReference = (overrides: Partial<ReferenceCandidate> = {}): ReferenceCandidate => ({
  path: '/private/work/references/a.wav',
  sha256: SHA_A,
  group: 'same_recording_zh',
  targetId: 'target-1',
  session: 'session-1',
  language: 'zh',
  sameTargetConfirmed: true,
  ...overrides,
});

const notReady: Readiness = {
  status: 'not_evaluable',
  missingArtifacts: ['split:frontend:missing', 'material:checkpoint:missing', 'parity:missing'],
  reasons: ['split stage frontend artifact is missing', 'private checkpoint input is missing'],
  parity: { status: 'not_evaluable' },
};

test('the schema and arm vocabulary are pinned', () => {
  assert.equal(multireference.SCHEMA, 'wesep-multireference/evaluation@1');
  assert.equal(multireference.MANIFEST_SCHEMA, 'wesep-multireference/manifest@1');
  assert.equal(multireference.FUSION_ALGORITHM, 'l2-normalized-mean');
  assert.deepEqual([...multireference.PERFORMANCE_ARM_IDS], [
    'P0_C_ONLY',
    'P1_B_ONLY',
    'P2_B_TO_C',
    'P3_SYNTHETIC_OVERLAP',
  ]);
  assert.deepEqual([...multireference.FUSION_ARM_IDS], [
    'SINGLE_REFERENCE',
    'WAVEFORM_CONCAT',
    'EMBEDDING_FUSION',
    'WRONG_SPEAKER_CONTROL',
  ]);
  assert.deepEqual([...multireference.SPLIT_STAGES], ['frontend', 'encoder', 'separator']);
  assert.deepEqual([...multireference.REQUIRED_MATERIAL], ['checkpoint', 'config', 'source']);
});

test('reference identity requires a path, a 64-hex sha256 and a known group', () => {
  const valid = multireference.validateReferenceIdentity(validReference());
  assert.equal(valid.sha256, SHA_A);
  assert.equal(valid.sameTargetConfirmed, true);

  assert.equal(multireference.isSha256Hex(SHA_A), true);
  assert.equal(multireference.isSha256Hex('A'.repeat(64)), false, 'uppercase hex is not the pinned identity form');
  assert.equal(multireference.isSha256Hex('a'.repeat(63)), false);

  assert.throws(
    () => multireference.validateReferenceIdentity(validReference({ sha256: 'not-a-sha' })),
    /sha256 must be 64 lowercase hex/,
  );
  assert.throws(
    () => multireference.validateReferenceIdentity(validReference({ group: 'made-up-group' })),
    /group=made-up-group is not one of/,
  );
  assert.throws(
    () => multireference.validateReferenceIdentity(validReference({ path: '' })),
    /reference\.path must be a non-empty string/,
  );
  assert.throws(
    () => multireference.validateReferenceIdentity(validReference({ targetId: '' })),
    /targetId must be a non-empty string/,
  );
});

test('reference grouping only admits confirmed same-target references', () => {
  const target: ReferenceTarget = {
    targetId: 'target-1',
    language: 'zh',
    session: 'session-1',
    references: [
      validReference({ path: '/private/work/references/same.wav', group: 'same_recording_zh', session: 'session-1' }),
      validReference({
        path: '/private/work/references/cross.wav',
        group: 'cross_recording_zh',
        session: 'session-2',
        sha256: SHA_B,
      }),
      validReference({
        path: '/private/work/references/en.wav',
        group: 'english_profile',
        language: 'en',
        sha256: SHA_C,
      }),
      validReference({
        path: '/private/work/references/control.wav',
        group: 'wrong_speaker_control',
        targetId: 'target-other',
        sha256: SHA_D,
      }),
      validReference({
        path: '/private/work/references/unconfirmed.wav',
        group: 'same_recording_zh',
        sha256: SHA_A,
        sameTargetConfirmed: false,
      }),
      validReference({
        path: '/private/work/references/foreign.wav',
        group: 'cross_recording_zh',
        session: 'session-3',
        targetId: 'target-other',
        sha256: SHA_B,
      }),
    ],
  };

  const summary = multireference.classifyReferenceGroups(target);
  assert.equal(summary.fusionCandidateCount, 3, 'same-recording, cross-recording and English candidates are admitted');
  assert.equal(summary.controlCount, 1, 'the wrong-speaker reference is a control, never a candidate');
  assert.deepEqual(
    summary.fusionCandidates.map((reference) => reference.group).sort(),
    ['cross_recording_zh', 'english_profile', 'same_recording_zh'],
  );
  assert.equal(summary.controls[0]?.targetId, 'target-other');

  const codes = summary.issues.map((issue) => issue.code);
  assert.ok(codes.includes('candidate-unconfirmed-same-target'), 'an unconfirmed same-target reference is excluded');
  assert.ok(codes.includes('candidate-foreign-target'), 'a reference from another target is excluded');
  assert.equal(
    summary.fusionCandidates.some((reference) => reference.path.endsWith('unconfirmed.wav')),
    false,
  );

  const groupByKind = new Map(summary.groups.map((group) => [group.kind, group.count]));
  assert.equal(groupByKind.get('same_recording_zh'), 2);
  assert.equal(groupByKind.get('cross_recording_zh'), 2);
});

test('reference grouping flags a same-recording session mismatch and a malformed control', () => {
  const summary = multireference.classifyReferenceGroups({
    targetId: 'target-1',
    language: 'zh',
    session: 'session-1',
    references: [
      validReference({ path: '/private/work/references/wrong-session.wav', session: 'session-9' }),
      validReference({
        path: '/private/work/references/control-same.wav',
        group: 'wrong_speaker_control',
        targetId: 'target-1',
        sha256: SHA_B,
      }),
    ],
  });
  const codes = summary.issues.map((issue) => issue.code);
  assert.ok(codes.includes('same-recording-session-mismatch'));
  assert.ok(codes.includes('control-is-same-speaker'));
  assert.equal(summary.controlCount, 0, 'a control that is the target itself is rejected');
});

test('embedding fusion is L2-normalized-mean: finite, shape-stable and unit norm', () => {
  const fused = multireference.fuseEmbeddings([
    [3, 0, 0],
    [0, 3, 0],
    [0, 0, 3],
  ]);
  assert.equal(fused.algorithm, 'l2-normalized-mean');
  assert.equal(fused.dimensions, 3);
  assert.equal(fused.count, 3);
  assert.equal(fused.vector.length, 3);
  assert.ok(closeTo(fused.fusedNorm, 1));
  assert.ok(closeTo(multireference.l2Norm(fused.vector), 1));
  assert.ok(fused.vector.every((value) => Number.isFinite(value)));
  assert.ok(closeTo(fused.sourceNorms[0] ?? null, 3));
  // Unit vectors e1/e2/e3 average to (1/3,1/3,1/3), whose norm is sqrt(3)/3.
  assert.ok(closeTo(fused.vector[0] ?? null, 1 / Math.sqrt(3)));
  assert.ok(closeTo(fused.vector[1] ?? null, 1 / Math.sqrt(3)));

  // Identical embeddings fuse to their own unit vector (cosine 1).
  const identical = multireference.fuseEmbeddings([
    [3, 4],
    [3, 4],
  ]);
  assert.ok(closeTo(multireference.cosineSimilarity(identical.vector, [0.6, 0.8]), 1));
});

test('embedding fusion refuses zero vectors, mismatched dimensions and unknown algorithms', () => {
  assert.throws(() => multireference.fuseEmbeddings([[0, 0, 0]]), /L2 norm is zero/);
  assert.throws(
    () => multireference.fuseEmbeddings([[1, 0, 0], [1, 0]]),
    /dimension 2 does not match expected 3/,
  );
  assert.throws(
    () => multireference.fuseEmbeddings([[1, 0, 0]], { algorithm: 'sum' }),
    /unsupported fusion algorithm sum/,
  );
  assert.throws(() => multireference.fuseEmbeddings([]), /non-empty array of embeddings/);
  assert.equal(multireference.cosineSimilarity([0, 0], [1, 1]), null, 'a zero vector has no cosine similarity');
});

test('P1 target-absent pins siSdriDb to null and P3 is marked synthetic', () => {
  const arms = multireference.buildPerformanceArms({ status: 'not_evaluable', reason: 'private experiment blocked' });
  assert.deepEqual(arms.map((arm) => arm.id), [
    'P0_C_ONLY',
    'P1_B_ONLY',
    'P2_B_TO_C',
    'P3_SYNTHETIC_OVERLAP',
  ]);
  const p1 = arms.find((arm) => arm.id === 'P1_B_ONLY');
  assert.ok(p1 !== undefined);
  assert.equal(p1.siSdriDb, null, 'P1 must never carry an SI-SDRi reading');
  assert.equal(p1.siSdriPolicy, 'not-computed-target-absent');
  assert.equal(p1.readings, null, 'a blocked arm invents no reading');

  const p3 = arms.find((arm) => arm.id === 'P3_SYNTHETIC_OVERLAP');
  assert.ok(p3 !== undefined);
  assert.equal(p3.synthetic, true, 'P3 must carry its synthetic provenance');

  assert.throws(
    () => multireference.buildPerformanceArms({ status: 'done' }),
    /performance arm status must be evaluated\|not_evaluable/,
  );
});

test('missing split artifacts, material or parity fail closed as not_evaluable', () => {
  const missing = multireference.assessSplitReadiness({ stages: [], material: [], parity: null });
  assert.equal(missing.status, 'not_evaluable');
  for (const artifact of [
    'split:frontend:undeclared',
    'split:encoder:undeclared',
    'split:separator:undeclared',
    'material:checkpoint:missing',
    'material:config:missing',
    'material:source:missing',
    'parity:missing',
  ]) {
    assert.ok(missing.missingArtifacts.includes(artifact), `expected ${artifact} in ${missing.missingArtifacts.join(',')}`);
  }

  const shaMismatch = multireference.assessSplitReadiness({
    stages: [
      { stage: 'frontend', file: 'frontend.onnx', declaredSha256: SHA_A, exists: true, actualSha256: SHA_B },
      { stage: 'encoder', file: 'encoder.onnx', declaredSha256: SHA_A, exists: true, actualSha256: SHA_A },
      { stage: 'separator', file: 'separator.onnx', declaredSha256: SHA_A, exists: true, actualSha256: SHA_A },
    ],
    material: [
      { name: 'checkpoint', exists: true, declaredSha256: SHA_B, actualSha256: SHA_B },
      { name: 'config', exists: true },
      { name: 'source', exists: true },
    ],
    parity: { status: 'pass' },
  });
  assert.equal(shaMismatch.status, 'not_evaluable');
  assert.ok(shaMismatch.missingArtifacts.includes('split:frontend:sha-mismatch'));

  const failedParity = multireference.assessSplitReadiness({
    stages: ['frontend', 'encoder', 'separator'].map((stage) => ({
      stage,
      file: `${stage}.onnx`,
      declaredSha256: SHA_A,
      exists: true,
      actualSha256: SHA_A,
    })),
    material: [
      { name: 'checkpoint', exists: true, declaredSha256: SHA_B, actualSha256: SHA_B },
      { name: 'config', exists: true },
      { name: 'source', exists: true },
    ],
    parity: { status: 'fail' },
  });
  assert.equal(failedParity.status, 'not_evaluable');
  assert.ok(failedParity.missingArtifacts.includes('parity:fail'));
  assert.equal(failedParity.parity.status, 'not_evaluable');

  const ready = multireference.assessSplitReadiness({
    stages: ['frontend', 'encoder', 'separator'].map((stage) => ({
      stage,
      file: `${stage}.onnx`,
      declaredSha256: SHA_A,
      exists: true,
      actualSha256: SHA_A,
    })),
    material: [
      { name: 'checkpoint', exists: true, declaredSha256: SHA_B, actualSha256: SHA_B },
      { name: 'config', exists: true, declaredSha256: SHA_C, actualSha256: SHA_C },
      { name: 'source', exists: true },
    ],
    parity: { status: 'pass', thresholds: { maxAbsDiff: 0.0001 } },
  });
  assert.equal(ready.status, 'ready');
  assert.deepEqual([...ready.missingArtifacts], []);
  assert.equal(ready.parity.status, 'pass');
});

test('a blocked experiment concludes not_evaluable and never claims a winner', () => {
  const fusionArms = multireference.buildFusionArms({ readiness: notReady, referenceGroups: [] });
  assert.deepEqual(fusionArms.map((arm) => arm.id), [
    'SINGLE_REFERENCE',
    'WAVEFORM_CONCAT',
    'EMBEDDING_FUSION',
    'WRONG_SPEAKER_CONTROL',
  ]);
  assert.ok(fusionArms.every((arm) => arm.status === 'not_evaluable'));
  const embeddingArm = fusionArms.find((arm) => arm.id === 'EMBEDDING_FUSION');
  assert.ok(embeddingArm !== undefined);
  assert.equal(embeddingArm.algorithm, 'l2-normalized-mean');
  assert.ok((embeddingArm.missingArtifacts ?? []).includes('split:frontend:missing'));

  const conclusion = multireference.buildConclusion({ readiness: notReady, fusionArms });
  assert.equal(conclusion.status, 'not_evaluable');
  assert.equal(conclusion.fusionVerdict, 'not_evaluable');
  assert.equal(conclusion.resultDriven, true);

  const readyConclusion = multireference.buildConclusion({
    readiness: { ...notReady, status: 'ready', missingArtifacts: [], reasons: [] },
    statusOverride: 'evaluated',
  });
  assert.equal(readyConclusion.status, 'evaluated');
  assert.throws(
    () => multireference.buildConclusion({ readiness: notReady, statusOverride: 'won' }),
    /conclusion status must be evaluated\|not_evaluable/,
  );
});

test('summarizeReferenceGroups counts per group and exposes whether cross-recording data exists', () => {
  const summary = multireference.classifyReferenceGroups({
    targetId: 'target-1',
    language: 'zh',
    session: 'session-1',
    references: [
      validReference({ path: '/private/work/references/same.wav' }),
      validReference({
        path: '/private/work/references/control.wav',
        group: 'wrong_speaker_control',
        targetId: 'target-other',
        sha256: SHA_B,
      }),
    ],
  });
  const aggregate = multireference.summarizeReferenceGroups([summary]);
  assert.equal(aggregate.counts.same_recording_zh, 1);
  assert.equal(aggregate.counts.wrong_speaker_control, 1);
  assert.equal(aggregate.fusionCandidateCount, 1);
  assert.equal(aggregate.controlCount, 1);
  assert.equal(aggregate.crossRecordingAvailable, false);
});

test('evidence may not embed audio samples or embedding arrays', () => {
  const evidence = {
    schema: 'wesep-multireference/evaluation@1',
    identity: { model: { onnxSha256: SHA_A, onnxBytes: 115077333 } },
    arms: [{ id: 'P1_B_ONLY', siSdriDb: null, status: 'not_evaluable' }],
    referenceGroups: { counts: { same_recording_zh: 1 } },
    conclusion: { status: 'not_evaluable' },
  };
  assert.doesNotThrow(() => multireference.assertNoPrivatePayload(evidence));
  assert.doesNotThrow(() => multireference.assertNoPrivatePayload({ pair: [1, 2] }, 'small numeric pair is fine'));

  assert.throws(
    () => multireference.assertNoPrivatePayload({ embedding: new Float32Array([1, 2, 3]) }),
    /private payload: typed array/,
  );
  assert.throws(
    () =>
      multireference.assertNoPrivatePayload({
        waveform: Array.from({ length: multireference.MAX_INLINE_NUMERIC_ARRAY + 1 }, (_, index) => index / 100),
      }),
    /private payload: numeric array of length/,
  );
  assert.throws(
    () => multireference.assertNoPrivatePayload({ nested: { deep: [new Float64Array([1])] } }),
    /private payload: typed array at \$\.nested\.deep\[0\]/,
  );
});
