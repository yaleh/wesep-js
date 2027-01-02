# Miss-forgiveness caliber: preregistered boundary-only comparison

## Frozen definitions (before the first replay)

This is an additive, retrospective analysis of the exposed long-target pool.
It does not alter the preceding whole-run metric or any completed task. No
inference, training, label editing, audio upload, or threshold selection occurs.
The three preceding turn-taking source/report/document files remain unchanged.

Use the inherited 16 kHz, 320-sample energy frames, normalized output RMS >=0.01,
and one inherited median output/input gain per arm and pool. Reconstruct the
same target-active support and <=0.5 s pause-joined runs. Verify all 306 cached
model blocks and all 32 complete output WAVs against the frozen long-probe
bindings, including exact full reconstructed WAV hashes. Re-extract runs and
require all 292 run rows to agree exactly with the preceding report, including
startSample, endSample, targetSamples, missedSamples, and forgivenSamples.

Within each run index only target-active, non-unknown samples, starting at zero.
A missed sample is boundary-eligible iff its active index is <16000 OR >=N-16000,
where N is the run's target-active sample count. This is a union: short runs do
not double-count overlapping end windows. Pauses consume no active indices,
are not delivered, and are not missed. No allowance crosses run or record edges.
Each run has just one 16000-sample cap shared between both ends.

Let I be raw misses outside that union and B raw misses inside it. Publish raw
I/B counts as well as both counted partitions. Boundary-only forgives min(B,16000):
`interiorMissSamples=I`, `boundaryMissSamples=max(B-16000,0)`, and
`countedMissSamples=interiorMissSamples+boundaryMissSamples`. Thus boundary-cap
overflow remains explicitly boundary loss, never disguised as a geometric
interior hole. All un-forgiven loss counts toward missedTargetSeconds.
The legacy whole-run formula forgives min(I+B,16000), without a location rule.
For its descriptive partition only, allocate its allowance boundary-first:
`boundaryMissSamples=max(B-16000,0)` and
`interiorMissSamples=max(I-max(16000-B,0),0)`. This allocation does not change
any legacy score; it makes both counted sums exhaustive, sample-exact, and
comparable. The raw partition also satisfies I+B=raw missed samples exactly.

Assert newCountedMiss >= oldCountedMiss separately on every run. Equality is
allowed and is not evidence of a benefit. Disclose B0/B2 overall and all three
inherited buckets (>=20s, 8-12s, <8s), with both metrics side by side. Publish
per-run interior seconds and an exact-value frequency distribution including
zero. Distinguish geometric interior loss from boundary-cap overflow.

Compare integer B0-minus-B2 counted samples, then divide by 16000. A positive
sign favors B2, zero is a tie, negative favors B0. Report whether the old 4.38 s
B2 advantage is maintained, widened, narrowed, tied, or reversed, without
selecting which metric should govern. No energy proxy establishes intelligibility,
new blind-test performance, rejection capability, or deployment readiness.

## Reproduction

From the checkout root (the optional private-cache locator stays local):

```sh
node tools/experiments/cascade/miss-forgiveness-caliber.mjs
node tools/experiments/cascade/check-miss-forgiveness-caliber.mjs
node --import tsx --test test/miss-forgiveness-caliber.test.ts
npm run typecheck
git diff --exit-code develop -- tools/experiments/cascade/turn-taking-wrong-person.mjs evidence/cascade/turn-taking-wrong-person.json docs/experiments/turn-taking-wrong-person.md
```

Both CLIs accept `--long-private` to relocate an authorized byte-identical cache.
The checker always replays canonical media; no public-aggregate-only fallback.
Explicit `--fixture` uses a distinct synthetic schema, never pilot certification.
Missing/malformed media and bad hashes fail closed with sanitized errors.
The checker compares the full rederived body, not a self-reported hash, rejecting
lowered new misses, zeroed interior losses, missing buckets and missing records.
Public output contains aggregate and run-count metrics and hashes only: no media,
embeddings, per-frame scores, or private absolute paths. The complete project
suite and final integration belong to the worker-driver, not this worker.

## Authority

This report does not change any checkbox, status, or conclusion of the completed
`gap-target-miss-priority-metric` task. If the ranking reverses, the owner must
adjudicate which convention governs; this task does not make that choice.

## Contract-fidelity correction to counted field attribution

The task's binding definition says boundary-cap overflow is charged to
`interiorMissSeconds`. The worker's initial registration above instead placed
that overflow in `boundaryMissSeconds`. That was a worker transcription error,
not an authorized change to the task. The following counted-field attribution
supersedes that part of the worker registration; its geometric raw diagnostics,
eligibility, cap, thresholds, all counted totals and all ranking results are
unchanged. Results had already been exposed when this field-label error was
identified; this is explicitly not a claim of prospective registration.

For boundary-only, set `interiorMissSamples=I+max(B-16000,0)` and
`boundaryMissSamples=0`, as all eligible boundary loss is either forgiven or its
overflow charged to interior by the task. Keep `rawInteriorMissSamples` and
`rawBoundaryMissSamples` as the geometric partition, and expose
`boundaryCapOverflowSamples` separately. Counted interior is therefore an
accounting category, not an assertion that boundary overflow occurred in a
geometric interior hole. Both counted and raw partitions remain sample-exact.
The legacy descriptive boundary-first partition is unchanged. Publish both
contract-charged and geometric interior run counts/distributions so this
attribution does not hide the actual hole locations. The 0.8+0.8 test must
specifically require 0.6 s counted interior and zero counted boundary loss.

## Results (2027-01-02)

The definitions and red-first controls were frozen at `9620f86`, before the
first canonical replay. Implementation `f6b53e4` passed the six required named
controls plus invalid-input, ranking/coverage, and scope/privacy tests before
replay. This is a post-hoc metric correction on exposed data, not new validation.

Every inherited run matched: **292/292**, mismatched entries **0**, sample error
**0** across all five required fields. Recomputed gains matched the inherited
pool gains exactly. All **306 block hashes**, **32 cached complete WAV hashes**,
and **32/32 reconstructed complete WAV hashes** passed, plus 16 input hashes.
`newInferenceCalls=0`; no model fallback exists on this replay path.
Each arm covers the same 16 files, 146 runs, and 586.02 listening seconds.

All table values are seconds. M = `missedTargetSeconds` (counted after the
allowance), I = `interiorMissSeconds`, B = `boundaryMissSeconds`. Every M=I+B
is computed from integer samples; displayed decimals do not govern scoring.
Whole-run I/B uses the initial descriptive boundary-first allocation.
Boundary-only I follows the task-mandated attribution including cap overflow;
boundary-only B is zero. Raw geometric boundary loss, forgiven boundary loss,
and cap overflow are separately disclosed below and in the JSON.

| Bucket | Arm | Whole-run M | Whole-run I | Whole-run B | Boundary-only M | Boundary-only I | Boundary-only B |
|---|---|---:|---:|---:|---:|---:|---:|
| all | B0 | 21.82 | 18.92 | 2.90 | 29.66 | 29.66 | 0 |
| all | B2 | 17.44 | 14.30 | 3.14 | 21.22 | 21.22 | 0 |
| >=20s | B0 | 3.72 | 3.72 | 0 | 5.36 | 5.36 | 0 |
| >=20s | B2 | 3.84 | 3.84 | 0 | 5.98 | 5.98 | 0 |
| 8-12s | B0 | 10.62 | 9.38 | 1.24 | 14.82 | 14.82 | 0 |
| 8-12s | B2 | 6.42 | 5.12 | 1.30 | 7.34 | 7.34 | 0 |
| <8s | B0 | 7.48 | 5.82 | 1.66 | 9.48 | 9.48 | 0 |
| <8s | B2 | 7.18 | 5.34 | 1.84 | 7.90 | 7.90 | 0 |

**B2 still has lower counted misses overall.** B0-minus-B2 is **+8.44 s**
(135040 samples) under boundary-only forgiveness, versus **+4.38 s** (70080
samples) under whole-run forgiveness: the B2 advantage **widens by +4.06 s**
(64960 samples), not a reversal or a tie. In the >=20s bucket B0 still has lower
misses: 5.36 versus 5.98 s. The overall comparison is not a uniform bucket claim.

The old position-independent allowance forgave **7.84 s of geometric interior
loss for B0** and **3.78 s for B2**. Removing just that interior credit increases
each arm's counted total by those amounts. This is a change of scoring convention,
not recovered or newly lost audio, nor evidence that a routing gate improved.
Raw loss is unchanged: B0 **71.64 = 26.76 interior + 44.88 boundary-eligible** s;
B2 **42.30 = 18.08 + 24.22** s. Boundary-only forgiveness is 41.98 / 21.08 s,
versus legacy 49.82 / 24.86 s. Boundary-cap overflow is 2.90 / 3.14 s.

### Interior-loss support and distributions

| Bucket | Runs per arm | B0 geometric interior >0 | B2 geometric interior >0 | B0 contract interior >0 | B2 contract interior >0 |
|---|---:|---:|---:|---:|---:|
| all | 146 | 37 | 23 | 41 | 24 |
| >=20s | 12 | 5 | 3 | 5 | 3 |
| 8-12s | 47 | 16 | 8 | 17 | 9 |
| <8s | 87 | 16 | 12 | 19 | 12 |

Overall there are 109 / 123 zero-interior runs. Of the 120 / 132 runs previously
counted as zero (including no-loss runs), **15 / 10** actually have geometric
interior loss, totaling **2.58 / 0.98 s**. Thus the Proposal's zero-count concern
is measured rather than assuming every forgiven short loss was interior.
Nonzero per-run interior losses range from 0.02 to 3.06 s for B0 and 0.02 to
2.76 s for B2. The JSON carries
every run's raw and both counted partitions under `records[].targetRuns[]` and
exact-value frequency distributions (including zeros) under each arm/bucket's
`interiorMissDistribution` (contract attribution) and
`geometricInteriorMissDistribution` (actual geometric interior); no binning hides
small holes. The difference between their nonzero-run counts is boundary-only
overflow without a geometric interior hole, not newly discovered hole locations. The <=0.5s pause test
uses both 0.4 and 0.5 s and proves the active support, misses, and boundary
partitions unchanged. Every run satisfies the single-sided monotonicity; equal
rows are retained, not treated as benefit from a convention change.

### Verification

The real canonical-cache checker passed, then each independent tamper exited
1 with `CAUSE=miss-caliber-rederivation`: lower the new counted-miss value,
zero interior loss, delete a bucket, delete a record. Portable synthetic WAVs
exercise the same comparator with a positive CLI control and the same negatives;
a fixture report cannot certify canonical data. Missing/malformed inputs fail
closed, and private error locations are sanitized. These are actual subprocess
exit readings, not assertions based only on a self-reported digest.

The scoped file executes **9 tests, 9 passes, 0 skips**, including all six
required named tests; typecheck exits 0. Scope/privacy inventories tracked and
untracked nonignored additions, forbids new sensitive media, checks public
locations, and checks all three protected files against the task-start Git blobs.
The exact protected-file diff against develop also exits 0. Full-suite and
integration evidence are deliberately left to the worker-driver.

The required iterative worker commands were also invoked. `--verify-run` returned
`classification=not-evaluated`, `reason=no-scoped-command-declared`, and an empty
must-fix set. `--verify-rerun` returned `state=not-evaluated`,
`reason=verify-state-missing`, `fellBackToScopedGate=true`. Both command processes
exited 0; neither result is presented as a scoped-gate pass or a full-suite run.
The committed anti-drift Touches check passed with five changed files.

The required registry `--check` exited 1 on its known-sample self-calibration:
`supervisor-bus-identity.sh` has no `plugin/scripts/quay-deliver.ts` carrier in
this project (also absent from develop). Its scan reported universe 0, 45
carriers and 0 bare script references; `--check-delta develop` exited **3**,
not-evaluated because the project has no `plugin/scripts` universe. This is
recorded as an applicability limitation, **not a pass**, and no scanner stub,
waiver, or unrelated plugin change was added to the task.

Independent review confirmed the original field-attribution mismatch described
in the correction above, plus two additional implementation defects: uncaptured
Git stderr could expose a location before sanitization, and an old tie becoming
a non-tie was mislabeled a reversal. Both Git paths now capture stderr locally
without editing the frozen legacy helper, with two failure-injected subprocess
controls. Tie-breaking has its own result and regression. The reviewer rechecked
all three fixes and independently reran the corrected scoped file: **9/9 pass,
0 skips, exit 0**. The corrected canonical artifact was regenerated and the
canonical checker rerun by the implementation worker; the independent reviewer
did not claim to replay private media. The initial worker registration is kept
verbatim, and its explicit correction is additionally hash-bound to `575ed8a`.
