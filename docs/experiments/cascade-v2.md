# Placement-label cascade V2

## Frozen evaluation method (before the first V2 inference)

This is a four-arm, **primary-enrollment, heldout-only** re-evaluation of the
original canonical pilot PCM. It is not the larger rejection-v3/v4 corpus. The
latter has different WAV hashes, lengths and splits (despite some colliding
record names); reusing canonical B0/B1 outputs on it would be invalid. The
activity-gate rejection dependency was retired; its **placement-truth method**,
not its distinct audio, is used here. No claim of evaluating that larger corpus
or achieving its coverage-normalized activity-gate floors is made.

`preparePlacementView` constructs a new private manifest view from the original
frozen manifest's recipes and reviewed source ownership. Every source part's
`offsetSamples` and source-range extent produce half-open integer sample
intervals. Target/non-target are placement unions, overlap their intersection.
Reviewed `ownershipRegions` override rendered-part ownership for the natural
B-to-C clip; explicit unknown intervals take precedence and are excluded.
Everything outside either ownership union is `unlabeled-within-clip`: disclosed,
excluded from target recall, and **not called silence**. Digital-silence clips
therefore have zero target support and fully unlabeled duration under this rule.
No VAD, energy, SV, clustering, or separation output constructs these labels.
Placement denotes ownership/clip support, not phonetic speech activity.

The checker requires the independent placement-view schema, rederives every
label from the immutable upstream recipe, and rejects original energy-label or
VAD-label manifests. The original approved pilot contract still binds source
identity and geometry; this derivative does not pretend to be the separately
approved v4 rejection manifest.

## Arms and frozen policy

- B0: existing canonical VAD-to-WeSep output, re-scored, **zero new inference**.
- B1: existing canonical SV-to-WeSep output, re-scored, **zero new inference**.
- B2: existing canonical diarization/overlap output, re-scored, zero new inference.
- V2: existing frozen clusterNormalized four-state predictions, then actual
  WeSep inference on **only overlap samples**. Target passes unchanged; other
  is zero; unknown uses a fixed 24,000-sample discard-only buffer, never replay.
  Non-overlap context is zeroed even inside a 2 s separation block, so target
  samples are not sent to separation as incidental context.

V2 consumes the existing calibration-only config/cohort, without re-selection
or evaluation fitting. Each 2 s separated block is masked to its overlap
support, embedded by the existing verified CAM++ model, and scored with exactly
that same frozen `scoreCluster` policy/cohort/enrollment. Only a target winner is
accepted. Unknown/non-target, insufficient cluster support, or no embedding
mutes that block's separated contribution. Startup/inference errors abort; they
never trigger mixture fallback. All output samples and decision receipts remain
private. The checker recomputes this gating from the sealed embedding receipt,
its exact masked-audio SHA, model/config/source bindings and separated samples;
it does not claim a second neural inference during verification.

## Measures and decision

Output availability uses the shared pilot's fixed 20 ms RMS >= .01 convention;
that energy detector measures **outputs**, never truth. Exact target recall is
the intersection of available output with the placement target denominator.
Both raw and fixed +/-0.5 s tolerance recall are shown for all arms. The decision
uses raw recall, not a post-hoc choice between them. Exclusive non-target false
accept seconds are measured without tolerance; events join gaps <= .2 s and
must span >= .1 s. Severe wrong-person cases use the same conservative exclusive
non-target energy proxy, with per-case arm/record ordinal/time span; these are
not human listening confirmations. Separation duty counts routed samples and
context duty counts actual padded model-input samples.

V2 goes only if raw target recall, false-accept seconds, severe count and routed
separation duty are all nonworse than B2, with a strict recall or false-accept
seconds improvement. Missing target support fails closed to `no_go`. No result
changes the policy, tolerance or thresholds. `deploymentGo` is always false.
The four-arm table and per-scene rows retain negative deltas and all no-go data.

Baseline historical elapsed time is available only for the **whole original
run**, not separately for each arm; unavailable per-arm separation timing is
null in both private rows and the public table, never zero measured cost. V2's
public timing sums measure its new separation and re-verification calls only. Full-pipeline streaming latency is not measured. Checker/rebuild
performs cached deterministic derivation, not new neural inference.

## Reproduction

Private inputs/results must be outside **all** git worktrees, directories 0700,
new files 0600. Never publish a media/embedding/frame-score/private-path index.
`WESEP_PLACEMENT_SPEC` is the original approved source/geometry contract;
`WESEP_PLACEMENT_MANIFEST` is the independent placement view generated using
`preparePlacementView({sourceManifest, privateOut})`, not the original energy
label manifest. `WESEP_SCORING_PRIVATE` identifies the sealed scoring-v1 run.

```sh
node tools/experiments/cascade/run-real-cascade.mjs --phase wesep-baseline --decision-stage v2 --output-reverify --manifest "$WESEP_PLACEMENT_MANIFEST" --pilot-contract "$WESEP_PLACEMENT_SPEC" --private-out "$WESEP_CASCADE_V2_PRIVATE" --out evidence/cascade/cascade-v2-evaluation.json
node tools/experiments/cascade/check-cascade-v2.mjs --report evidence/cascade/cascade-v2-evaluation.json --private "$WESEP_CASCADE_V2_PRIVATE"
# Append --rebuild to the first command. stableSha256 must remain identical.
node --import tsx --test test/cascade-v2.test.ts
npm run typecheck
```

The old `real-cascade-evaluation.json` is never a write destination. Capture its
full-file SHA before and after execution and rebuild as an independent assertion.

## Measured result (2027-01-01)

The preregistered method was committed as `e3c7ec5` before new V2 inference.
**Decision: no_go.** No threshold, cohort, policy or recall denominator was
selected or adjusted from these results.

All four arms cover the same 13 heldout records / 121.2 s, using the primary
enrollment. Exact placement target support is 50.7 s, exclusive non-target
support 30 s, and unlabeled-within-clip support 40.5 s. These denominators differ
from the old tool-assisted activity-label report and must not be interchanged.
Per-scene rows and every severe proxy event are in the aggregate JSON.

| Reading | B0 | B1 | B2 | V2 |
| --- | ---: | ---: | ---: | ---: |
| Raw target recall | .5234714 | .5199211 | .6639053 | .6339250 |
| Fixed-tolerance recall | .9455621 | .9431953 | .9388560 | .9274162 |
| Exclusive false accept seconds | 3.40 | 2.26 | 5.22 | 5.06 |
| False accept / severe proxy events | 15 | 11 | 7 | 7 |
| Routed separation duty | .4678218 | .4042904 | .0149546 | .0149546 |
| Padded context duty | .8085809 | .6270627 | .0495050 | .0495050 |
| Unknown discarded seconds | 0 | 0 | .038125 | 7.745625 |

V2-minus-B2 raw recall is **-0.0299802761** (-2.99803 percentage points), false
accept seconds **-0.16 s**, severe cases **0**, and separation duty **0**. The
false-accept improvement does not compensate for the recall regression under
the frozen decision rule. Do not claim superiority or deployment approval.

There were **3 actual WeSep calls and 3 actual CAM++ output re-verifications**;
B0/B1/B2, overlap and decision neural inference calls were all **0 new calls**.
New V2 separation time was 4.85667 s and re-verification compute time .063024 s
(excludes child/model startup, not a full-pipeline latency claim). The original
baseline's whole-run historical elapsed time is 463.631 s; per-arm times are
unavailable/null rather than fabricated estimates.

The read-only checker rederived all four outputs and three output-verification
bindings. Both rebound real-cache negative controls exited 1 for their semantic
cause: `cascade-v2-label-source` and `cascade-v2-unknown-replay`. Focused V2 tests
passed 8/8 with no skips; the adjacent original-cascade/four-state regressions
passed 63/63 before the final evidence publication. Typecheck passed.

Cache-only rebuild returned the same stable SHA and byte-identical full report,
with **all 19 private cache files unchanged**. Stable SHA-256:
`3fec697ce33b34c399582d7ffbacf3bc1d13c05493eb2bcc7cda0d7ede3ec20f`.
The independent canonical full-file SHA before execution, after execution and
after rebuild was unchanged:
`964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`.

The original baseline producer/lock/verifier remain untouched. The collateral
`activity-root-reader-derivation.json` change updates only its reader SHA for the
additive CLI dispatch; all legacy inference/detector implementations are the
same, and exact negative drift checks remain enforced.
