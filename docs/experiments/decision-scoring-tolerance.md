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
