# Decision scoring: fixed 0.5 s boundary tolerance

## Preregistration (before the first tolerance recomputation)

This is a read-only derivation from the existing decision-scoring-v1 cache and
its frozen label manifest, not another inference run or another parameter search.
The fixed rule is `toleranceRecall = |target ∩ expand(kept, 0.5)| / |target|`.
Expand every kept interval by 0.5 s on both sides, clamp to the record duration,
then union before intersection. Apply exactly the same rule to windowThreshold
and clusterNormalized. Do not join records. Empty target support yields null,
not a perfect recall. P0 means only records whose frozen manifest scene is P0;
it is duration-weighted, not an average of per-record recalls.

The source of τ is the owner's listening adjudication supplied in the task,
not fitting the tolerance results. The owner listened to 21 lost fragments
(total 3.56 s, maximum 0.58 s), accepting these four losses:

- overlap-snr-0, 1.42–1.50 s: +7.7 dB; suspected interferer onset in target label.
- overlap-snr-10, 3.20–3.78 s: speech-level utterance tail.
- source-window-source-2, 9.50–9.80 s: utterance tail.
- return-source-2, 36.90–37.06 s: first syllable on return.

Other losses were reported 10–23 dB below the preceding target, in pauses or
decays. These are reported owner judgments, not new listening by this worker.
They do not delete or relabel any target interval. A 0.58 s fragment is not
manually waived: only the registered interval formula determines credit.
The evaluation was already exposed; this is not a new blind-test claim.

## Fixed decision rule

For each method, report raw and tolerant overall and P0 recall alongside raw
false-accept seconds/events, unknown seconds/rate, and severe wrong-person
cases. Tolerance changes recall scoring only; it never changes output routing,
false acceptance, or unknown time. Preserve the existing event merge semantics.

Candidate go iff clusterNormalized tolerant overall recall >= 0.95, tolerant P0
recall >= 0.97, and exclusive non-target accepted seconds <= windowThreshold.
Absent overall or P0 target support fails closed to no_go. No epsilon relaxes
these floors. The baseline receives the same tolerance and has its own floor
readings, but its recall is not an additional candidate-vs-baseline floor.
Always disclose candidate-minus-baseline raw recall differences (fraction and
percentage points); a go here is exploratory only, never deployment approval.
A no_go retains all readings and must not trigger a τ/floor/parameter change.

## Reproduction

Use WESEP_SCORING_PRIVATE for the sealed decision-scoring-v1 directory and
WESEP_FROZEN_LABELS for the original frozen manifest.json. No private path is
published. The checker can recover the frozen manifest locator from the sealed
source's existing invocation; it verifies the original manifest content binding.

```sh
node tools/experiments/cascade/score-decision-tolerance.mjs --scored "$WESEP_SCORING_PRIVATE/scored.json" --labels "$WESEP_FROZEN_LABELS" --tau 0.5 --out evidence/cascade/decision-scoring-tolerance.json
node tools/experiments/cascade/check-decision-scoring-tolerance.mjs --report evidence/cascade/decision-scoring-tolerance.json --private "$WESEP_SCORING_PRIVATE"
node --import tsx --test test/decision-scoring-tolerance.test.ts
npm run typecheck
```

The checker recomputes both methods on every record from kept/state intervals
and frozen labels, never from stored metrics or the public aggregate alone.
Bindings cover exact scored/label bytes and the unchanged original public
report. Full expected report comparison rejects rehashed aggregate tampering,
τ changes, and claims of evaluation-based selection. Output is a closed,
aggregate-only schema except the four owner-approved, task-supplied fragments.
The original decision-scoring.json and decision-contract.json remain unchanged.

## Cached recomputation result (2027-01-01)

The policy and tests were committed at `1911d84` before any tolerance-score run.
The first cached recomputation under that fixed policy gives **go** for this
exploratory decision only. It does not supersede the original raw-metric no_go
and is not deployment approval. No parameters, labels, or model outputs changed.

| Reading | Window threshold | Cluster normalized |
| --- | ---: | ---: |
| Raw overall recall | 0.9793140991 | 0.8823489385 |
| Tolerance overall recall | 1.0000000000 | 0.9847577572 |
| Raw P0 recall | 1.0000000000 | 0.9333425721 |
| Tolerance P0 recall | 1.0000000000 | 1.0000000000 |
| Exclusive non-target false acceptance (s) | 8.320000 | 5.323750 |
| False-accept events | 15 | 10 |
| Unknown seconds | 1.500000 | 9.245625 |
| Unknown rate | 0.0123762376 | 0.0762840347 |
| Severe wrong-person cases | 15 | 10 |

Both methods cover 13 records / 121.2 s, with 36.74 s target support.
P0 has 2 records / 9.02 s target support. Candidate-minus-baseline raw recall
is **−9.696516059 percentage points** overall and **−6.665742794 percentage
points** in P0. Candidate tolerance leaves **0.56 s** of target support
uncredited; no manual waiver removes it. The P0 ratio's full floating-point
representation is 0.9999999999999998, not an exact 1; displayed values are rounded
only here, not in the machine report or decision rule.

The checker independently rederived all 13 records for each method. Unit
coverage includes clipping/union, record isolation, duration-weighted P0,
zero target support, raw/tolerant side-by-side values, decision fail-closed
behavior, forged aggregates, and nonzero CLI rejection of τ/eval tuning.
Before/after SHA-256 checks passed for all 8 sealed scoring JSON files, the
frozen manifest, and both original public reports. New inference calls: **0**.
