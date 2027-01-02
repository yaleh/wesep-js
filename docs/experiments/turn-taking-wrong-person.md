# Turn-taking wrong-person metric: preregistration

Registration time: 2027-01-02T02:36:07Z. This contract is committed before the
new normalized/relative measurements are computed. The historical raw rows
were inspected to locate the cache and distinguish merged event spans from
active support. This is a retrospective re-analysis of an already exposed pilot,
not a prospective or blind experiment; the timestamp does not imply otherwise.

## Frozen measurement contract

Primary: `gainNormalizedWrongPersonSeconds`, measured on confirmed exclusive
non-target support (nonTarget minus target). Use the existing 16 kHz, 320-sample
20 ms energy frames, aligned at sample zero, and half-open sample intervals.
An emitting frame satisfies `outputRms / g_arm >= 0.01`. The threshold 0.01 is
inherited from the historical output-energy convention, not fitted to these
three arms. Disclose the entire sensitivity grid at -6, 0, +6 dB:
`0.01 * 10 ** (db / 20)`. Never choose a winning threshold after evaluation.

`g_arm = sqrt(sum(output[i]^2) / sum(input[i]^2))` pooled over all **exclusive
target** labelled samples in the heldout primary-reference records of that arm.
Include zero outputs. Exclude target/non-target overlaps and unknown support.
Use one global gain per arm, not per event, scene, or recording. This target-only
calibration prevents non-target leakage from determining its own normalization.
No positive finite gain or no target input energy means not-evaluable (`null`),
not zero wrong-person seconds. Uniform positive whole-arm output scaling
multiplies this gain by the same scalar, so the primary decisions are invariant
(up to floating-point threshold ties). Target-only changes can alter the gain;
target exclusion is tested with a frozen independently calibrated gain, not by
pretending a changed calibration is unchanged.

For compatibility, seconds mean the sum of **merged event envelope durations**:
merge qualifying exclusive non-target fragments when separated by <=0.2 s,
including the bridged gaps in the legacy span total. Separately report emitted
active support seconds (gaps excluded), since historical `wrongPerson.spanSeconds`
and `metrics.support.falseKeepSeconds` are different quantities. Envelope gaps
can contain non-emitting or non-scored samples; those are not claimed as active
wrong-person support. The emitted support itself always excludes target and
unknown samples. Preserve the original merge rule in all three columns for
comparability. Sample counts, not rounded seconds, govern boundaries and sums.

Secondary: `relativeToInputWrongPersonSeconds`, using `outputRms/inputRms >= 0.5`
(-6.0206 dB amplitude) on the same support; input RMS zero is not-evaluable, not
an emitted frame. This is descriptive and **not output-gain invariant**.
Raw: `rawWrongPersonSeconds`, the existing absolute `outputRms >= 0.01` rule,
with original <=0.2 s merge semantics and its gain bias explicitly retained.
All three use the same source support. Recompute the full support, not only the
old emitted events (which would introduce survivor bias). List every original
event and its three remeasurements, plus every newly detected event.

Scene groups: P1/P2/return are `turnTaking`; P3 is `overlap`; P4 is `two-source`;
P0/silence are `other`. P4 is disclosed separately, never relabelled P1/P2 to
make an all-turn-taking claim. These energy/ownership proxies are not listening
judgments, identity verification, intelligibility, or a production-go decision.

## Reproduction

The additive runner and checker will read existing private caches and canonical
WAVs only. No model runtime or inference entrypoint is imported. Public evidence
contains hashes, aggregate energy levels, and event intervals only: no audio,
embeddings, frame scores, or private filesystem locations. Existing pinned
implementations and reports remain byte-identical. Downstream target-presence
experiments must cite this exact metric contract and all three sensitivity rows.

## Target-priority v2 preregistration (2027-01-02)

The owner's ordering supersedes the historical ordering above, not its measured
comparison columns: minimize `missedTargetSeconds` first, then compare leakage.
Thresholds are fixed before this v2 replay: normalized output RMS >=0.01 at
20 ms frames; disclose every -6/0/+6 dB row without selecting a winner afterward.
Use one **median output/input RMS ratio** per arm and evaluation pool, over
input-active (RMS>=0.01) exclusive-target subwindows, including zero outputs.
This differs from the historical pooled-energy gain; retain that original gain
and all three historical columns separately. The earlier metric-corrections
report supplies energy-ratio context, not a median estimator; the existing
long-target scale-invariant contract is the precedent for the median definition.
Invalid/nonpositive median gain is not-evaluable and fails report production,
never silently becoming zero misses or leakage.

Union overlapping/adjacent placement target intervals before scoring. Within
each target run, count *all* missing target samples, including interior holes,
then forgive min(missing,16000) samples **once for the whole run**. Unknown
support is not scored. For the owner-assumed long-target pool, retain the
inherited <=0.5 s pause-joined run boundaries for allowances but score only the
input-active target spans; pauses are neither delivered nor missed target.
Measure RMS only inside the relevant ownership subwindow of each 20 ms frame,
so target or unknown energy cannot activate exclusive non-target support.

Leak events use exclusive non-target minus unknown support and integer gaps
<=3200 samples. Leak seconds are merged envelope seconds, active samples are
also disclosed. List every event above 32000 samples; the total budget is
`60 * leakSamples <= listeningSamples` (10 s / 600 s). Empty exclusive
non-target support in the owner-only pool is **not an evaluated rejection
capability**: report zero observed events with that limitation, not a claim of
successful speaker/noise rejection. Pooled listening time includes each unique
record once per arm. Aggregate samples before dividing, never mean file rates.

Reconstruction must replay recorded route codes with only cached FLOAT blocks,
verify every block SHA, and compare the SHA of each reconstructed complete WAV
to the frozen long-target report. No inference fallback or skip-hash option.
A source inventory found 338 WAVs: **306 model blocks + 32 complete outputs**,
not 338 model blocks as the task text states; disclose this discrepancy rather
than manufacture blocks or weaken hash checks. The old report remains intact.

## Results

Measurement status: complete. The task author's 2027-01-02 correction replaces
the erroneous original AC4 distribution with accurate disclosure of the cache;
the corrected distribution is reported below. No production-go claim. The runner
made `newInferenceCalls = 0` and scored 39 existing outputs (13 heldout records ×
three arms), primary reference only. Task completion and integration remain the
driver's responsibility, not an inference from these measurements.

### Author-directed ownership-boundary correction

The original implementation measured full-frame RMS before excluding target and
unknown samples. A 320-sample counterexample with target output only in `[0,160)`
and silent non-target output in `[160,320)` incorrectly counted 160 samples
(0.01 s). The corrected implementation splits each fixed 20 ms frame at ownership
boundaries and computes input/output RMS on each contiguous exclusive non-target
subwindow only. Target and unknown energy therefore cannot activate silent
non-target support. This implements the author's explicit correction without
changing the frozen gain definition, threshold, sample rate, or merge semantics.
The preregistration text above remains byte-identical; this post-registration
implementation correction is recorded here rather than rewriting history.

Independent cache-label inspection found 13 heldout records, 306 label endpoints,
and **0 off-grid endpoints** (all multiples of 320 samples). Re-derivation after
the fix leaves every prior measurement field unchanged, including all per-event
rows, aggregate scores, sensitivity rows, and active samples. The additive
`scenes` table and implementation hashes are the only JSON changes. The generic
boundary regression tests nevertheless matter for future non-aligned labels.

### Legacy compatibility finding and explicit numerical deviation

The frozen raw reader compares `nextStartSeconds - previousEndSeconds <= 0.2`.
Three B2 gaps of exactly 3,200 samples become slightly greater than 0.2 in binary
floating point, splitting three envelopes. Exact integer merging gives B2
**7.00 s / 8 events**, versus historical **6.40 s / 11 events**, with identical
5.24 s active support. B0 and B1 are unaffected. The raw column deliberately
replays the historical floating-point comparison to reproduce old evidence;
the primary and secondary columns use the preregistered sample-exact boundary.
This is a disclosed implementation correction to the preregistration's intent
to share the original merge rule, not threshold tuning. The extra
`rawSampleExactWrongPersonSeconds`/`rawSampleExactEvents` columns separate it
from gain normalization: B2's all-scene +0.64 s consists of **+0.60 s boundary
compatibility correction and +0.04 s energy-threshold effect**. No old report
or reader was rewritten. Active-sample columns are unaffected by gap merging.

### Three conventions, all scenes

Seconds below are merged-envelope seconds, not gap-exclusive emitted support.
Parentheses give event counts. Raw active support is B0 3.40 s, B1 2.26 s,
B2 5.24 s; normalized active support is 7.10 / 4.76 / 5.40 s respectively.

| Arm | Target-only gain | Gain dB | Raw seconds (events) | Primary normalized seconds (events) | Input-relative seconds (events) |
|---|---:|---:|---:|---:|---:|
| B0 | 0.1828090002 | -14.7600 | 4.36 (15) | 9.04 (21) | 0 (0) |
| B1 | 0.1827684862 | -14.7620 | 2.54 (11) | 6.32 (11) | 0 (0) |
| B2 | 0.9593257397 | -0.3607 | 6.40 (11) | 7.04 (9) | 7.14 (9) |

Lower-first rankings: raw **B1 < B0 < B2**; normalized **B1 < B2 < B0**;
input-relative **B0 = B1 < B2** (the JSON uses arm name only as a deterministic
tie breaker). B0 minus B2 changes from **-2.04 s to +2.00 s**, a **4.04 s**
contrast shift. Normalization changes B0 +4.68 s (+107.34%) and B2 +0.64 s
(+10.00%, including the boundary effect above). The input-relative zeros are
an output-level artifact, not evidence of perfect rejection.

### By scene, with P4 kept separate

| Group | Arm | Raw seconds (events) | Primary seconds (events) | Input-relative seconds (events) |
|---|---|---:|---:|---:|
| turnTaking: P1/P2/return | B0 | 3.10 (14) | 6.94 (13) | 0 (0) |
| turnTaking | B1 | 2.54 (11) | 6.14 (9) | 0 (0) |
| turnTaking | B2 | 6.38 (10) | 6.98 (7) | 7.06 (7) |
| overlap: P3 records | B0 | 0 (0) | 0.34 (5) | 0 (0) |
| overlap | B1 | 0 (0) | 0.18 (2) | 0 (0) |
| overlap | B2 | 0.02 (1) | 0.06 (2) | 0.08 (2) |
| two-source: P4 | B0 | 1.26 (1) | 1.76 (3) | 0 (0) |
| two-source | B1 | 0 (0) | 0 (0) | 0 (0) |
| two-source | B2 | 0 (0) | 0 (0) | 0 (0) |
| other: P0/silence | B0/B1/B2 | 0 (0) each | 0 (0) each | 0 (0) each |

For the actual turn-taking primary, B0 is **6.94 s** and B2 **6.98 s**:
B0's apparent raw advantage shrinks from 3.28 s to **0.04 s**, a 3.24 s
contrast shift. The normalized values are 2.239× and 1.094× their respective
historical raw values; B2's +0.60 s here is entirely the exact-gap correction.
The strict primary B0/B2 ranking changes across the disclosed sensitivity grid,
so this pilot cannot support a robust superiority claim.

**Correction to the early Proposal (author-corrected AC4):** historical B0 has
14 P1/P2 events plus one P4 event, not 15 turn-taking events. The P4 recipe is
`non-target-two-source-overlap`: two non-target sources at the same offset,
not alternating target/non-target speech. `constructed-B-then-C` contributes
**6**, not the Proposal's stated 5, and `natural-B-to-C` contributes 4.
B0 raw P3 is indeed zero, but normalized P3 is 0.34 s. These are exclusive
non-target tails **within P3 records**, not measurements of wrong-person
output during simultaneous target-active overlap (excluded by definition).
The author corrected AC4 on 2027-01-02 to require these factual disclosures;
no false all-turn-taking claim or external waiver is used.

#### Per-scene counts and seconds

Each cell gives merged-envelope seconds followed by event count. The JSON
`scenes` table also carries active samples and exact-gap raw diagnostics.

| Scene | Arm | Raw seconds (events) | Primary seconds (events) | Input-relative seconds (events) |
|---|---|---:|---:|---:|
| P1 | B0 | 0.76 (4) | 1.80 (5) | 0 (0) |
| P1 | B1 | 0.62 (3) | 1.56 (3) | 0 (0) |
| P1 | B2 | 1.84 (3) | 2.04 (2) | 2.08 (2) |
| P2 | B0 | 2.34 (10) | 5.14 (8) | 0 (0) |
| P2 | B1 | 1.92 (8) | 4.58 (6) | 0 (0) |
| P2 | B2 | 4.54 (7) | 4.94 (5) | 4.98 (5) |
| P3 | B0 | 0 (0) | 0.34 (5) | 0 (0) |
| P3 | B1 | 0 (0) | 0.18 (2) | 0 (0) |
| P3 | B2 | 0.02 (1) | 0.06 (2) | 0.08 (2) |
| P4 | B0 | 1.26 (1) | 1.76 (3) | 0 (0) |
| P4 | B1/B2 | 0 (0) each | 0 (0) each | 0 (0) each |
| P0 | B0/B1/B2 | 0 (0) each | 0 (0) each | 0 (0) each |
| return | B0/B1/B2 | 0 (0) each | 0 (0) each | 0 (0) each |
| silence | B0/B1/B2 | 0 (0) each | 0 (0) each | 0 (0) each |

B0's P2 rows comprise `constructed-B-then-C` **6 events / 1.56 s** and
`natural-B-to-C` **4 events / 0.78 s** in the raw convention.

### Complete sensitivity grid (no best-threshold selection)

Raw/input-relative columns do not change with the normalized threshold.
`evidence/cascade/turn-taking-wrong-person.json` contains all three columns,
counts, and active samples for **all nine arm/threshold rows**, plus **36
scene-group/arm/threshold rows** in `sensitivityGroups`.

| Offset dB | Normalized RMS threshold | B0 all seconds (events) | B1 all seconds (events) | B2 all seconds (events) | B0 turnTaking seconds (events) | B1 turnTaking seconds (events) | B2 turnTaking seconds (events) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| -6 | 0.005011872336272723 | 10.32 (25) | 6.52 (12) | 7.16 (9) | 7.60 (13) | 6.18 (9) | 7.06 (7) |
| 0 | 0.01 | 9.04 (21) | 6.32 (11) | 7.04 (9) | 6.94 (13) | 6.14 (9) | 6.98 (7) |
| +6 | 0.019952623149688795 | 6.54 (20) | 4.42 (13) | 4.84 (13) | 5.00 (14) | 4.32 (11) | 4.84 (13) |

The event count can rise as support shrinks because a previously bridged event
can split. Envelope seconds also inherit merge topology; use emitted active
samples as an additional diagnostic, not an unannounced replacement primary.

### Per-event evidence and downstream contract

The JSON's `historicalEvents` lists **all 37 original events**, each with record,
ordinal, arm, scene, scene group, exact start/end/duration, all three conventions,
active sample counts, input/output RMS and dBFS, relative level and normalized
output level. `metricEvents` additionally lists every newly discovered primary
and secondary event with sample-exact boundaries and levels. `records` covers
all 39 outputs, including zero-event records; historical-event-only measurement
would miss newly visible low-gain leakage and is not used for aggregate scores.

The downstream task `gap-b0-target-presence-rejection-gate` directly cites the
`turnTaking` group's `gainNormalizedWrongPersonSeconds` and this contract in its
main-result AC, retaining its ≥50% reduction and both P3 preservation limits.
It must use the **fixed B0 baseline target gain**, not refit gain per masked
candidate; a candidate could otherwise change its own ruler. B0 reference
baseline = **6.94 s**, with -6/0/+6 dB baseline **7.60/6.94/5.00 s**. The
upstream task's completion still depends on driver verification and integration;
these measurements alone do not authorize starting the downstream task.

### Reproduction and acceptance evidence

Run from the checkout root; the default private cache locator is constructed
locally, never embedded in public evidence. Optional `--private-out` supplies an
authorized relocated byte-identical cache. No downloads or model calls occur.

```sh
node tools/experiments/cascade/turn-taking-wrong-person.mjs
node tools/experiments/cascade/check-turn-taking-wrong-person.mjs --report evidence/cascade/turn-taking-wrong-person.json
node --import tsx --test test/turn-taking-metric.test.ts
npm run typecheck
```

The checker re-derives the **entire report** from manifest-bound input PCM,
SHA-bound canonical outputs, and cached historical rows; it does not trust a
stored aggregate or a self-reported content hash. It also checks every prior
tracked evidence artifact and the union of the 18-file codeBindings map and
20-file reader map against the starting commit. The registration commit and
its unchanged pre-results document prefix are verified. A forged B0 normalized
value of 0.001 s is rejected by the actual checker CLI (exit 1,
`CAUSE=turn-taking-rederivation`). Missing cache input fails closed with a
sanitized error. New sensitive-file and public-location scans are rerun after
implementation commit, not inferred from an empty pre-add git diff.

Task-specific tests after the author-directed fixes: **10 passed, 0 failed,
0 skipped**, including all five required named metric tests, a within-frame
ownership regression (boundaries 1/159/160/319), invalid-input, full-coverage,
tamper, and `scope-and-privacy` tests. The entire file also passes with an absent
HOME, not only on the cache-bearing host. Typecheck exits 0. The complete project
suite is reserved for the driver; it was not run by this worker.

Portable tests generate three synthetic FLOAT WAVs plus input in ignored
per-test scratch and delete them on completion. They exercise the same
measurement, aggregation, privacy validation, and CLI report comparison as the
canonical path. Raw fixture spans are independently specified. A positive CLI
verification is required before testing the tampered 0.001 s negative. Malformed
WAV, missing input, conflicting sources, and synthetic substitution for the
canonical report all fail closed with sanitized errors.

The checker accepts explicit `--fixture <synthetic-source.json> --report
<fixture-report.json>` for portable synthetic-WAV verification. This mode uses
a separate `turn-taking-wrong-person-fixture@1` report schema and returns
`mode=synthetic-wav-rederivation`; it cannot certify the pilot evidence. Default
verification remains strict canonical re-derivation and never silently falls
back to synthetic data when private input is absent. Canonical-cache integration
is an additional, optional data source for tests, not a prerequisite for the
portable test file. `scope-and-privacy` independently checks protected tracked
bytes against Git and public schema constraints without reading private media.

## Target-priority v2 results (supersedes only the priority ordering)

The preceding Results section is the historical v1 record. In particular its
uses of “primary” name the old wrong-person criterion, **not** the current
product objective. The upgraded JSON is `target-priority-metrics@2`; `priority`
and `longPool` carry the new criterion. All historical top-level measurement
tables are checked exactly against the report at the task-start commit. Only
this explicitly designated report is upgraded; other reports and the pinned
18/20-file source maps remain unchanged. Preregistration commit: `d7770fc`.

### Pilot: target misses first

All arms have the same 121.20 s listening time, so the leakage budget is 2.02 s.
Seconds are sample-count sums, not means of rates. `runsWithMissOver1s` counts
runs whose missing support exceeds the single whole-run allowance.

| Arm | Median gain | Missed target seconds (after allowance) | Forgiven seconds | Runs with miss >1 s | Leak events | Leak seconds | Events >2 s | Excess over total budget |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| B0 | 0.1885093750 | 0.00 | 1.24 | 0 | 21 | 9.00 | 0 | 6.98 |
| B1 | 0.1886115797 | 0.00 | 2.08 | 0 | 11 | 6.30 | 0 | 4.28 |
| B2 | 1.0000000000 | 0.10 | 3.00 | 1 | 8 | 7.00 | 0 | 4.98 |

**Primary ranking: B0 = B1 < B2**, a 0.10 s advantage over B2. With only the
secondary criterion breaking the primary tie, the lexicographic ranking is
**B1, B0, B2**. Every arm satisfies the single-event 2 s cap in this pilot,
but **none** satisfies the total leakage budget. Full event lists (including
empty >2 s lists), target-run accounting, and budget status are present in every
one of the 39 per-record rows. Aggregate >2 s events retain their record ids.

### Pilot scene groups under the new median ruler

| Group | Arm | Missed target seconds | Forgiven seconds | Leak seconds (events) |
|---|---|---:|---:|---:|
| P1/P2/return | B0 | 0 | 0.54 | 6.94 (13) |
| P1/P2/return | B1 | 0 | 0.48 | 6.14 (9) |
| P1/P2/return | B2 | 0 | 0.66 | 6.98 (7) |
| P3 | B0 | 0 | 0.54 | 0.32 (5) |
| P3 | B1 | 0 | 1.44 | 0.16 (2) |
| P3 | B2 | 0.10 | 2.08 | 0.02 (1) |
| P4 | B0 | 0 | 0 | 1.74 (3) |
| P4 | B1/B2 | 0 each | 0 each | 0 (0) each |
| other | B0/B1/B2 | 0 each | 0.16/0.16/0.26 | 0 (0) each |

The historical **pooled-energy-normalized** B0 P3 comparison remains **0.34 s**,
exactly as before; the new **median-normalized** P3 leakage is **0.32 s**. These
are different disclosed calibrations, not a retraction or silent replacement.
The old raw distribution remains 14 P1/P2 + 1 P4 + 0 P3 events; constructed-B-then-C
still contributes six. Legacy all-scene rankings remain raw B1 < B0 < B2,
energy-normalized B1 < B2 < B0, and input-relative B0 = B1 < B2. The historical
B0-vs-B2 normalization contrast shift remains 4.04 s, with all 37 original events
and their three-convention remeasurements retained.

### Complete new-threshold sensitivity table

Every cell below gives `missedTargetSeconds / forgivenTotalSeconds / leakSeconds`.
The JSON also records event counts, >2 s event lists, budgets and missing-run
counts for **every** row; zero dB is the preregistered decision row.

| Pool | Offset | B0 | B1 | B2 |
|---|---:|---|---|---|
| pilot | -6 dB | 0 / 0.40 / 10.30 | 0 / 1.52 / 6.52 | 0.06 / 2.80 / 7.16 |
| pilot | 0 dB | 0 / 1.24 / 9.00 | 0 / 2.08 / 6.30 | 0.10 / 3.00 / 7.00 |
| pilot | +6 dB | 0 / 3.92 / 6.50 | 0 / 4.46 / 4.42 | 0.26 / 4.56 / 4.84 |
| long pool | -6 dB | 11.16 / 38.08 / 0* | not measured | 16.56 / 24.56 / 0* |
| long pool | 0 dB | 21.82 / 49.82 / 0* | not measured | 17.44 / 24.86 / 0* |
| long pool | +6 dB | 55.84 / 82.42 / 0* | not measured | 41.10 / 76.48 / 0* |

*The long pool has no labelled exclusive non-target support, so these zeros are
**not evaluated rejection capability**, not evidence of zero real-world leakage.
Its arithmetic observed-support budget status is true, but no non-target/noise
rejection conclusion follows. Long-pool ranking reverses at -6 dB; do not claim
threshold-robust superiority or select that threshold post hoc.

### Long-pool replay and buckets

The source cache contains **306 model-block WAVs + 32 complete output WAVs =
338 WAVs**, not 338 model blocks. The runner verified all 306 block hashes and
all 16 input hashes, replayed recorded routing (including padded final blocks,
pass-through and zeroed samples), and required **32/32 reconstructed complete
WAV SHA256s** to equal each frozen `outputSha256`. It separately checked the 32
cached full-output WAV hashes. Any mismatch aborts before publishing; there is
no inference or skip-hash path. Each expected and reconstructed hash is in
`longPool.reconstruction.records`. The task author's 2027-01-02 correction now
makes AC10 explicitly require all 306 model blocks and 32 complete outputs,
with the same strict per-record hash equality. The earlier 338-block wording
was left unchecked pending that correction; it is no longer the current AC.

Long-pool median gains are B0 **0.1779712975**, B2 **1.0**. There are 586.02 s
of listening time per arm (observed-support leakage allowance 9.767 s).

| Bucket (files per arm) | B0 missed seconds | B2 missed seconds | B0/B2 forgiven seconds | B0/B2 runs >1 s | B0/B2 observed leak seconds |
|---|---:|---:|---|---|---|
| >=20 s (2) | 3.72 | 3.84 | 3.94 / 4.00 | 2 / 3 | 0 / 0* |
| 8–12 s (4) | 10.62 | 6.42 | 21.26 / 8.66 | 13 / 5 | 0 / 0* |
| <8 s (10) | 7.48 | 7.18 | 24.62 / 12.20 | 11 / 6 | 0 / 0* |
| all (16) | 21.82 | 17.44 | 49.82 / 24.86 | 26 / 14 | 0 / 0* |

At the fixed threshold, **B2 retains 4.38 s more counted target speech overall**
than B0 in this pool; B0 is 0.12 s better in the tiny >=20 s bucket. These are
exposed owner-assumed energy proxies, not intelligibility or generalization.
The pool and pilot disagree on the best arm and contain different scenarios;
do not combine them to conceal a primary-metric deterioration.

### Actionable decision and verification

**下一版路由/判决改动必须以不恶化主判据为前提。** Keep the primary tie explicit;
fix the pilot leakage overages without increasing target misses, and test any
routing change on the long pool as well, where the current B0 loses 4.38 s more
than B2 under the registered metric. The pilot's 0.10 s B0/B1 primary advantage
over B2 does not authorize accepting that long-pool regression or ignoring its
sensitivity reversal. No production-go or rejection-capability claim is made.

The existing reproduction commands now produce/check the v2 report. Optional
`--long-private` relocates the hash-bound long cache; it does not authorize new
inference. The runner and checker both report `newInferenceCalls=0`. The named
metric file executes exactly **8 tests, 0 skips**, including the 0.9/1.5 s and
two-boundary 0.6+0.6 s controls. Portable synthetic FLOAT WAVs exercise the actual
checker: a positive control passes, then independently lowering counted misses,
deleting an over-2 s event, and disabling reconstruction verification each exit
1. `scope-and-privacy` rechecks protected bytes and public payloads; typecheck
passes. The full project suite remains exclusively the worker-driver's job.

Independent review found two guards missing from the initial implementation:
explicit adjacent run overrides could duplicate forgiveness, and inherited
long-probe source hashes were not enforced. Both are now guarded: explicit run
intervals are unioned before scoring; the frozen long report is bound to the
task-start commit, and every inherited implementation/sealed/preserved binding
is verified before replay. The report lists those source hashes in
`longPool.inheritedSources`. Controls within the same eight named tests cover
explicit adjacent runs, pause-joined active support, heterogeneous-ratio median
calibration including zeros, and a changed scoring-support source rejected by
the inherited-binding verifier. These harden the mechanism without changing
any recorded metric or ranking above.
