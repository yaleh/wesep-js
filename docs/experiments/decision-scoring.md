# Cluster decision scoring — fixed-eval comparison

## Result

**2027-01-01: no_go; deploymentGo=false.** The cluster method reduced non-target acceptance but lost target recall and increased unknown. No thresholds were changed after evaluation. This is an offline exploratory activity/identity decision experiment, not a clean-output-quality or production claim.

| Fixed heldout metric | Window threshold | Cluster AS-norm + margin |
| --- | ---: | ---: |
| Target duration recall | 0.979314099074578 | 0.8823489384866625 |
| Exclusive non-target accepted seconds | 8.32 | 5.323749999999999 |
| Exclusive non-target acceptance events | 15 | 10 |
| Unknown seconds | 1.5 | 9.245625000000002 |
| Unknown / listening duration | 0.012376237623762375 | 0.07628403465346537 |
| Severe wrong-person cases | 15 | 10 |

Both methods use the same 13 fixed heldout records: 121.2 listening seconds, 36.74 target-active seconds and 16.14 exclusive non-target-active seconds. Unknown is reported separately; unknown audio contributes neither acceptance nor retained target support. Severe events use the existing pilot metric contract (0.2-second event merge gap); they are activity-level wrong-person exposures, not a new listening adjudication of extracted audio. Unknown combines the method's abstentions and inherited unknown annotations without double-counting.

## Policy and calibration boundary

`score-clusters.mjs` consumes the existing CAM++ prediction cache and `clusterWindows` centroids (cosine clustering threshold 0.65). There is no new inference and no media upload. Each cluster's support is the sum of its assigned disjoint 100-ms bins, **not** the sum of overlapping 1.5-second embedding receptive fields. Clusters shorter than 0.5 seconds abstain.

The frozen cohort contains 108 centroids from **calibration P1 EOT non-target material only**. Admission requires calibration split, non-target-only ownership, matching primary enrollment, EOT ancestry and no ancestor shared with the target pilot. Declared EOT groups are not certified speaker/session identities; English EOT discrimination is not evidence for Chinese non-target rejection. The cohort is fixed during evaluation; eval clusters never enter it.

For a query/enrollment pair, AS-norm averages the two top-k population z-scores; standard deviation is floored at 0.05. Each competing cohort prototype is scored with its own prototype excluded from both normalizing sides. The signed winner is enrollment versus the highest-scoring cohort prototype; margin is their absolute normalized-score difference. A small margin, insufficient duration, or failed absolute/raw floor yields unknown. A confident cohort winner yields other.

Calibration searches top-k [3,5,10], normalized absolute floors [-1,0,1], margin floors [0,0.2,0.5], and raw floors [0.15,0.3]: 54 candidates. The comparison baseline separately searches raw thresholds [0.15,0.25,0.3,0.4,0.5], with zero hysteresis and hangover. The deterministic ranking is maximum calibration retained target duration, then minimum exclusive false acceptance, then minimum unknown, then declared grid order. Calibration has no interferer or overlap support; it cannot establish rejection discrimination.

Selected config: topK=10, marginFloor=0, absoluteFloor=-1, rawFloor=0.15, minClusterSeconds=0.5, windowSeconds=1.5; baseline threshold=0.15. **Calibration selected a zero margin floor, so this run does not demonstrate a benefit from a positive margin threshold.**

Frozen config full-file SHA-256:
`1247a1c48d3e833a32b7f0269fa53ddc60164394347c4d152890159e26534fd1`.

Calibration reads the public activity report's binding metadata, private locator/invocation, frozen manifest metadata, calibration inference and calibration-only cohort. It deliberately does not call the upstream root resolver that hashes heldout artifacts. It does not open heldout inference, overlap predictions, outputs or scores. Manifest metadata contains split declarations/labels; none of its heldout rows enters parameter selection. Calibration's receipt reports `evalReads=0`.

## Four-state reuse and exposure

Identity decisions feed the existing `decideSegments` / `contractRecord` / `routesFor` contract; no duplicate routing interface is introduced. A target winner is target only on independently predicted solo bins, overlap only on independently predicted overlap bins, and unknown on detector silence/unobserved bins. Other/unknown never request separation; unknown retains the existing bounded discard-only buffer and never replays. Ground-truth ownership does not influence routing; it is used only for metrics.

The independent seven-class detector's existing heldout predictions are SHA-bound to the canonical cascade report. The experiment reserves its output root exclusively **before** opening heldout data; a second `--evaluate` is rejected, including after a failed first attempt. A checker is read-only and may recompute the recorded scores without creating another evaluation.

This is **one new scoring access to previously exposed heldout material**, not one lifetime access, a new blind test, or an evaluation of untouched EOT eval2. The cohort reuses existing calibration inference only; no inference or evaluation is run against eval2. Existing natural-environment/overlap truth, source processing and small nonindependent support limitations remain. The result fails the declared non-regression decision rule and is retained as no_go.

## Reproduce / verify

Set these private environment variables locally, without committing their values or a private-path index:

- `WESEP_SCORING_PRIVATE`: empty, repository-external 0700 output directory.
- `WESEP_SCORING_CONFIG`: exactly `$WESEP_SCORING_PRIVATE/config.json`.
- `WESEP_SCORING_COHORT`: existing EOT calibration-inference file.
- `WESEP_SCORING_COHORT_MANIFEST`: its frozen manifest.
- `WESEP_SCORING_OVERLAP_PRIVATE`: existing canonical cascade prediction-cache root.

```sh
node --import tsx --test test/decision-scoring.test.ts
node tools/experiments/cascade/score-clusters.mjs --calibrate \
  --activity-report evidence/continuous/activity-gate-evaluation.json \
  --private-out "$WESEP_SCORING_PRIVATE" --config-out "$WESEP_SCORING_CONFIG"
node tools/experiments/cascade/score-clusters.mjs --evaluate \
  --config "$WESEP_SCORING_CONFIG" --private-out "$WESEP_SCORING_PRIVATE" \
  --out evidence/cascade/decision-scoring.json
node tools/experiments/cascade/check-decision-scoring.mjs \
  --report evidence/cascade/decision-scoring.json --private "$WESEP_SCORING_PRIVATE"
npm run typecheck
node --import tsx --test --test-name-pattern='scope-and-privacy' test/decision-scoring.test.ts
```

For the already completed run, invoke **only the checker**, not another calibration/evaluation. Its `--private` option is optional: it resolves `WESEP_SCORING_PRIVATE` first, then the repository-external default run directory under the operator's home. This supports the report-only AC-020 criterion without accepting public-only verification. Missing private artifacts still fail closed. Upstream report bytes are resolved relative to the current checkout and hash-checked, not loaded from a disposable worker-checkout path. The private checker reconstructs the cohort and both datasets from upstream SHA-bound private predictions, reruns calibration selection, recomputes all **56 cluster score points and 13 final record selections/routes**, and deep-compares the private scored artifact and public aggregates. A modified margin in a private copy produces CLI exit 1, `CAUSE=scoring-private-score-recompute`; it is not accepted as pass. Missing private input cannot be satisfied by the public report alone.

Red-first test run exited 1 because the implementation module did not exist. The implemented tests cover normalization monotonicity, ambiguous/short unknown, eval selection and absent cohort CLI rejection, score/state tampering, four-state prediction-only routing, degenerate input, exclusive evaluation reservation and closed-schema public privacy. Unit tests: 16/16 passed (including report-only missing-private, input-receipt/overlap binding, exact half-second support, preflight-before-reservation and atomic publication regressions); typecheck exit 0. The public JSON is an allowlisted aggregate schema: no embeddings, per-frame scores, record identifiers or private-path index. Private artifacts remain repository-external with 0600 files.

## Independent audit and sealed-run compatibility

A fresh-context audit initially requested changes: cohort cache/manifest binding, overlap cache/dataset binding, an exact 0.5-second floating-point support boundary, configuration preflight ordering, and atomic publication/recovery. All five were fixed and independently rechecked: cohort and activity inference receipts must match IDs/input SHA/duration; overlap uses the existing full prediction validator for split/coverage/input SHA/frame count; support accumulates integer sample differences in both calibration and scoring; missing overlap configuration/private root fails before reservation; publication is sibling-temp + rename.

The sealed first run is not overwritten or reevaluated. Corrected support accumulation changes only 45 stored duration representations (for example 0.5999999999999996 versus 0.6); it changes **no score, state, route, aggregate, selected config, or public hash**. The checker accepts either the sample-exact duration or the **exactly rederived** historical sum, not arbitrary epsilon-tolerant numbers. All other fields remain exact comparisons; changing a duration, margin, state, or decision outside those two duration representations still fails. Recomputed calibration selection remains identical to the frozen file. This is a read-only compatibility check, not a new evaluation or post-eval tuning.

The bounded independent recheck reran 13/13 then-existing scoring tests, typecheck, and the 56-point/13-selection checker, finding no remaining blocker among the five findings. Subsequent worker regressions exercise actual overlap-byte mismatch, missing-env preflight without reservation, and simulated rename failure preserving old report bytes; current scoring total is 16/16.

If public publication fails after private completion, explicit `check-decision-scoring.mjs --publish --report evidence/cascade/decision-scoring.json` reconstructs and atomically publishes only after the complete private run, reservation, config, provenance, and scores validate. Normal checker invocations remain read-only. Recovery never calls evaluate, writes private artifacts, or consumes another reservation.

## Worker pre-merge checks

The requested registry `--check` exits 1 on this non-Quay-shaped consumer repository because its mandatory known-sample carrier `plugin/scripts/quay-deliver.ts` is absent. `--scan` observes universe=0, carriers=34, refs=0 and explicitly warns that the known sample is absent; this is **not** represented as a passing check. No stub carrier or scanner waiver was added. Driver applicability remains the driver's responsibility.
