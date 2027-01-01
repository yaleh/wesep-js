# Long-target delivery: gain-normalized offline measurements

## Contract and interpretation

The task author's **2027-01-02 ruling** supersedes the contradictory initial primary
formula and the repository-wide zero-audio wording. The original v1 report accurately
reported `blocked-contract`; the v2 report implements that explicit ruling, rather than
silently changing the acceptance definition. No model inference was repeated.

The [report](../../evidence/cascade/long-target-delivery-scale-invariant.json) preserves
three distinct columns:

1. **Primary: `gainNormalizedDelivery`** — sample-weighted delivery on input-active
   20 ms frames after dividing output RMS by one measured gain per arm.
2. **Descriptive secondary: `inputReferencedSurvival`** — the literal fraction with
   `outputRms/inputRms >= 0.5`. This remains scale-sensitive; it is not an acceptance metric.
3. **Old comparison: `oldFixedThresholdDelivery`** — unchanged historical output RMS
   threshold of 0.01, retained to expose its gain confound.

For each arm, `g_arm` is the median `outputRms/inputRms` over **all input-active frames
in this report's same 16-file record set**, including zero-output frames. Input-active
means `inputRms >= 0.01`. The even-sized median averages the middle pair. Primary
survival is `outputRms/g_arm >= 0.01` over this unchanged input support. Rates pool
sample counts, including partial final frames; they are not means of per-file rates.
The same arm-global gain is used in each file and bucket, not refitted per bucket.

Uniform positive scaling of an entire arm scales its median by the same factor, so
the normalized primary is invariant. This does not imply invariance to arbitrary
frame-dependent gains or scaling only a subset of an arm. Empty support gives `null`
with `gainNormalizedDeliveryReason=empty-target-support`; a non-finite or non-positive
gain gives `null` with reason `invalid-arm-gain`, **never a delivery reading of 0**.
A valid measured rate has a null reason. Zeroing actual target frames reduces delivery;
a majority-zero median instead correctly makes normalization not evaluable.

The retained counterexample documents why the descriptive secondary was demoted:
input and output RMS 0.125 give ratio survival 1; output-only scaling by 0.25 changes
it to 0. The normalized primary stays 1 in both cases. No ratio-invariance claim remains.

## Results

All 32 per-file/arm old target/delivered counts and all six old group rates exactly
match the frozen original report. Values below are percentages.

| Longest-run bucket | Arm | n | Old fixed threshold | Primary normalized delivery | Descriptive ratio survival |
| --- | --- | ---: | ---: | ---: | ---: |
| >=20 s | B0 | 2 | 16.452442 | 85.934631 | 0 |
| >=20 s | B2 | 2 | 85.604113 | 85.604113 | 84.943077 |
| 8–12 s | B0 | 4 | 13.286250 | 64.820128 | 0 |
| 8–12 s | B2 | 4 | 83.359082 | 83.359082 | 83.337012 |
| <8 s | B0 | 10 | 27.017702 | 75.922592 | 0 |
| <8 s | B2 | 10 | 85.463546 | 85.463546 | 84.683468 |

Measured medians over 13,920 eligible frames per arm:

- B0: **0.17797129749134313**, within [0.15, 0.22].
- B2: **1**, within [0.95, 1.05].

For **>=20 s**, normalized B0/B2 delivery is **85.934631% / 85.604113%**, a descriptive
B0-minus-B2 difference of +0.330518 percentage points. The old 69.151671-point B0 deficit
essentially disappears: **旧读数是增益伪影** for that between-arm long-bucket comparison.
This does not establish that every missing frame is an artifact, that B0 is superior,
or that shorter-bucket deficits disappear. No VAD or quality-causality explanation is
inferred from these scalar rates. Exact-zero output counts remain separately reported.

Every group has `populationInferenceAllowed=false`; **n=2 cannot independently support
population inference**. This remains owner-assumed energy support, not speaker identity,
intelligibility, human frame truth, or an overlap/separation result.

## Privacy and protected material

The report contains only aggregates, anonymous IDs and SHA-256 bindings: no raw media,
embeddings, per-frame score arrays or private absolute paths. The privacy inventory checks
new tracked and non-ignored untracked paths against the task's frozen pre-implementation
base `c5ada664ef976857688d9c035bef036029e6668a`, so committing the task cannot make its
new files disappear from the privacy check. The two author-approved baseline synthetic
fixtures are listed in `privacy.baselineFixtures` and checked against both their pinned
SHA-256 and the baseline Git bytes:

- `test/fixtures/audio/mixture-1s.wav` — `0d68c44b31f9b1f6ff444b9dc583084ae2c06205e682590d5f38eaf537760d8d`
- `test/fixtures/audio/reference-3s.wav` — `12183b1b4b16e7e9365f594a1f4aa47146ab4e2fcf8ecfa73d54a0747ecf57f9`

These are existing exceptions, not permission to add media. The retained private input,
output and receipt caches remain read-only and ignored; none is copied into tracked artifacts.
The checker replays existing blocks/placement receipts, validates original output WAV hashes,
and recomputes all readings from raw caches; missing/corrupt input is an error, not a reason
to infer again or fall back to trusting a checksum. `newInferenceCalls=0`.

All 34 protected predecessor files remain byte-identical. Original report SHA-256:
`6bae6d687856eeb2ff338b47b66ab4bbe04cec33728bff7b82e8300cd6824908`.
Predecessor task SHA-256:
`44ee290958ecbbe4cc195bf6bb0d48eb9a5fa8f22dd523914b163e5089417d02`.
The current task body is maintained only through the task ABI.

## Reproduction and safety

From the task checkout with the retained private cache and original inputs available:

```sh
node tools/experiments/cascade/run-long-target-scale-invariant.mjs
node tools/experiments/cascade/check-long-target-scale-invariant.mjs --report evidence/cascade/long-target-delivery-scale-invariant.json
node --import tsx --test test/long-target-scale-invariant.test.ts
node --import tsx --test --test-name-pattern='scope-and-privacy' test/long-target-scale-invariant.test.ts
npm run typecheck
```

The runner discovers the primary checkout's ignored cache via Git common-dir;
`--private-out` selects an explicit read-only cache. A byte-identical report is an
idempotent success. If implementation bindings changed, `--refresh` explicitly permits
an atomic replacement of **only this task's canonical report**, after checking the
existing report schema and predecessor binding. Other destinations and symlinks are
rejected. The runner cannot replace predecessor reports or write private caches.

The checker rejects gain=1.0, plausible in-band gain=.2, missing/merged metric columns,
stale blocked status, changed fixture pins and missing cache. Error messages do not expose
private locators. Real child-process alias tests guard against symlinked-checkout silent
success. New tests cover null/reason handling and added-data privacy controls, while
preserving the descriptive ratio counterexample and all historical columns.

`status=complete` describes the measurement report, not task integration or lifecycle.
`measurementVerified=true` is a numerical rederivation result, not proof of a full-suite
run or merge. Those remain worker-driver responsibilities. No full suite or fan-in is
run by this worker. Requested iterative verification has no scoped command configured;
its not-evaluated result is not claimed as a passing gate. The registry scan's quay-only
known-sample calibration is inapplicable here and is likewise not claimed as a pass.

## Verification after the author ruling

- Red-first approved-contract tests: 8 pass / 4 fail, then 12 pass / 0 fail / 0 skip after
  implementation and report refresh. The separate privacy selection passed 1/1, 0 skips.
- Runner `--refresh`, subsequent unmodified runner command, raw-cache checker and final
  `npm run typecheck` each exited 0. An intermediate TS2538 test-index type error was
  fixed before the successful final typecheck; it was not counted as a pass.
- Actual checker CLI mutations: gain=1.0 rejected with `CAUSE=long-target-scale-gain`;
  gain=0.2 rejected with `CAUSE=long-target-scale-rederivation`; missing old or normalized
  columns rejected with `CAUSE=long-target-scale-metric-columns`. Each exited 1.
- A fresh read-only reviewer independently reran the 12 focused tests (12/12, zero skips)
  and raw-cache checker (exit 0), confirmed protected pins and fixture hashes, and reviewed
  the formula, pooling, privacy and runner refresh guards. No concrete correctness defect
  was found. Their refresh review was static; the implementation worker executed refresh.
- Post-commit Touches check passed all six implementation paths against seven declared
  Touches. Full-suite execution, integration and any done transition remain unperformed
  by this worker and are delegated to the worker-driver, not inferred from these results.
