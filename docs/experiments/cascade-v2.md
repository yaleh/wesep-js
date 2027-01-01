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
New V2 separation time was 4.34671 s and re-verification compute time .060411 s
(excludes child/model startup, not a full-pipeline latency claim). The original
baseline's whole-run historical elapsed time is 463.631 s; per-arm times are
unavailable/null rather than fabricated estimates.

The read-only checker rederived all four outputs and three output-verification
bindings. Both rebound real-cache negative controls exited 1 for their semantic
cause: `cascade-v2-label-source` and `cascade-v2-unknown-replay`. Focused V2 tests
passed 8/8 with no skips; the combined V2/original-cascade/four-state regressions
passed 66/66 after the final audited inference. Typecheck and the exact
`scope-and-privacy` acceptance command both passed.

Cache-only rebuild returned the same stable SHA and byte-identical full report,
with **all 19 private cache files unchanged**. Stable SHA-256:
`7c4da4d1995a139fd9dae514ea63b6ef8e922d7915ed7bdf161e56b86213bd06`.
The independent canonical full-file SHA before execution, after execution and
after rebuild was unchanged:
`964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`.

The original baseline producer/lock/verifier remain untouched. The collateral
`activity-root-reader-derivation.json` change updates only its reader SHA for the
additive CLI dispatch; all legacy inference/detector implementations are the
same, and exact negative drift checks remain enforced.

## Independent-audit correction and provenance

An independent read-only audit found that the first exploratory V2 run used a
rendered enrollment WAV rather than the baseline's original PCM source/range,
and lacked full baseline model-package admission. That first private cache and
its report are **superseded, not accepted evidence**. No old receipts were
rewritten. The correction was committed as `7eebc07` before fresh final inference;
no policy, threshold, cohort, labels, comparison rule or metric was adjusted.
There were six V2 separation calls and six output-SV calls across both attempts;
the final accepted execution alone has three of each as its report states.

Final inference now invokes the original baseline admission, including approved
source geometry, exact checkpoint/metadata/license/signoff hashes, and compares
against the canonical model identity. Its enrollment is the baseline's exact
source/range capped at ten seconds: **81,920 float32 samples**, SHA-256
`57393316609fcd540e2b56152e217e487337461f60040f9eb956417cacddc8a3`.
Actual inference runtime is `onnxruntime-node 1.20.1`, one thread; actual output
embedding runtime is `sherpa-onnx 1.13.8`, CPU, one thread. Both are checked and
persisted. Inference-affecting audio/model/quality/admission source dependencies
are fingerprinted. Every contract, including exported-helper inputs, must pass
the full four-state closed-schema/ordering/exclusivity validation.

The independent reviewer rechecked all four original findings (including
conditional routing validation and missing preprocessing fingerprint) and found
no remaining issue within that bounded recheck. The final checker then passed
on the new run; this statement does not claim independent model re-inference.

## Report-only reader contract (2027-01-01)

The goal's unchanged command is now supported verbatim:

```sh
node tools/experiments/cascade/check-cascade-v2.mjs --report evidence/cascade/cascade-v2-evaluation.json
```

Private-root precedence is explicit `--private`, then `WESEP_CASCADE_V2_PRIVATE`,
then `$HOME/.local/share/wesep-cascade-private/cascade-v2-e2e-20270101-v2`.
The default is resolved at invocation, so a temporary HOME works without a host
fallback. An explicit empty private argument or empty environment override is an
error, not permission to fall back. `--report` remains required. Missing,
malformed, group/world-accessible, symlinked or otherwise inadmissible private
inputs fail closed. Read-only checks never create/repair private directories.
These are local authorized artifacts, not files fetched by the checker.

### Sealed producer versus current reader

Changing the checker changes one of the eighteen implementation fingerprints.
The accepted inference invocation, outputs, PCM, timings, policy and original
cached report are **not rewritten**. The additive public `reader` envelope has a
closed schema and exact current implementation map; the stable producer report
and its stable SHA stay byte-for-byte equivalent. Only
`tools/experiments/cascade/check-cascade-v2.mjs` may differ from that producer.
All seventeen other source fingerprints, including the runner and inference
engine, must remain exact. This is a finite migration of the accepted final run,
not a waiver for arbitrary historic code or outputs. The old checker SHA is
`f10f75caa6fa4117e68d1c2fc1158465f4ea6b3b89596309658ffb56ea36166b`;
the reader checker SHA is
`8410b5af14efc13a604f728a77bf9b877a0ba2f95d1700581011ad2a979b4ecc`.
Both full maps are preserved in the public artifact, rather than replacing the
producer's original map with current hashes.

The reader binds full-file SHA-256 anchors:

- Producer cached report: `a08c25dd7700d7268d8feb264cefff59766351eed4bb1fef520ca70623ea9b06`.
- Producer invocation: `671fa3d03722b5c9b550c0e3fe32b2bb035be8b81435b3ef6d5be0e924738ae1`.
- Producer output receipts: `041e7e81649f3cb9b4e03c30fc9645603767e0fdbef901222d195100bb351d4c`.

An explicit, deterministic derivation can be reproduced with:

```sh
node tools/experiments/cascade/check-cascade-v2.mjs --report evidence/cascade/cascade-v2-evaluation.json --derive-reader
```

This rederives **all four arms**, exact placement truth, output PCM, routing,
three output-SV decisions, all aggregate metrics and historical timing receipts,
then checks the sealed anchors and publishes only the canonical public V2 report.
The reader envelope cannot bypass any inference-source, model, input, output,
calibration selection or chronology invariant. A malformed/modified input aborts
before publishing. Without this explicit flag the checker writes nothing.
No inference, calibration, heldout selection, output embedding or new timing is
performed. The old producer `--rebuild` invocation is intentionally not a reader
migration path: it continues enforcing exact producer-code identity; use the
explicit derivation command above for this reader revision.

The new `report-only-cli` regression uses real-cache copies under an isolated
HOME, including absent-default/override/explicit-precedence arms and failures.
`real-private-three-negative-controls` first passes each unmodified real copy,
then rebinds the mutation's outer metadata before invoking the actual checker:
VAD-derived placement labels must fail `cascade-v2-label-source`, unknown replay
must fail `cascade-v2-unknown-replay`, and a heldout-tuned/reordered scoring
receipt must fail `scoring-order`. The last receipt has no enclosing
file-hash binding in the scoring format: the semantic chronology/tunedOn check
is its enforcement point. Its unmodified full-V2 positive precedes copying and
redirecting the scoring locator; because the producer invocation is byte-sealed,
a relocated locator alone is not a successful end-to-end counterfactual. The
test additionally runs the **real scoring checker on the unchanged scoring
copy**, requiring nonempty recomputed points/selections before mutating that
copy's receipt. The negative must still reach `scoring-order`, not the later
immutable-invocation anchor. This is stage-matched semantic coverage, not a claim
of an identical relocated end-to-end positive/negative pair. No
parameter/missing-file/general-hash error counts as one of those three semantic
negatives. All private temporary copies are
0700/0600 and removed in `finally`; the sealed source is read-only throughout.
The public report contains only aggregates, finite source hashes and reader
provenance, never private absolute paths, audio, embeddings or frame scores.

### Report-only verification readings

The unchanged report-only criterion exited 0 with `ok=true`, four arms,
`records=13`, `labelSource=exact-placement-ownership@1`,
`rederivedOutputReverifications=3`, `newInferenceCalls=0`, `decision=no_go`.
The stable SHA remains `7c4da4d1995a139fd9dae514ea63b6ef8e922d7915ed7bdf161e56b86213bd06`;
all tables, 28 per-arm scene rows, negative deltas and original timings remain
unchanged. The reader envelope is additional provenance, not a rescored run.
The derived public full-file SHA is
`b52f6f930a692668e394818b6f790f522ee905b01612f48e1f0124ab3cce947f`;
repeating the explicit derivation produced byte-identical output with that SHA.

The exact focused commands passed: `report-only-cli` **10/10**, including nine
named subprocess arms; `real-private-three-negative-controls` **4/4**, including
all three named real-cache mutations; full `test/cascade-v2.test.ts` **27/27**;
`scope-and-privacy` **1/1**; and `npm run typecheck` exit 0. Every test run had zero
skips. The four additional tamper arms rejected a forged reader hash, changed
producer code binding, rebound output-PCM edit, and policy edit with respectively
`reader-binding`, `implementation-drift`, `output-route-reverify`, and `policy`.
The initial red-first CLI run failed both missing-`--private` positive arms with
`CAUSE=cascade-v2-arguments`, while its explicit-private positive arm passed.
An intermediate test assertion used the wrong spelling for the existing scoring
error; it was corrected to the actual `CAUSE=scoring-order` (no product invariant
was relaxed), and all exact commands were rerun successfully.

All 19 sealed private cache files retain their full-file SHA values and private
permissions across the tests. SHA-256 of the JSON-serialized sorted
`[basename, fullFileSha256]` entries is
`f37fae8bd718cac033bd62a9d674996da76a3bc5fb88ae0d89962299dbb58004`.
The old canonical remains
`964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`,
and `git diff --exit-code -- evidence/cascade/real-cascade-evaluation.json`
exited 0. No original inference/policy/PCM was overwritten.

A fresh-context read-only auditor independently ran the exact report-only
criterion at `c8ad2e9` and co-signed the bounded production diff: exact current
18-source reader map, only the checker changed, all three sealed anchors correct,
all 52 arm/record outputs and three SV receipts replayed, and all 19 sealed
files' hashes/modes/sizes/mtimes unchanged across that run. The auditor found no
production correctness defect, but noted the eval-tuning counterfactual boundary
above. The copied-scoring-stage positive was subsequently encoded in the test;
no production code or migration rule was altered in response. A supplemental
attempt to validate a temporary in-worktree scoring copy was correctly rejected
by `activity-private-output-in-repo` and cleaned; the admitted outside-worktree
copy passed with 56 recomputed points and 13 selections. No source cache was
modified by either attempt.

For this follow-up, driver `--verify-run` exited 0 but classified the work as
`not-evaluated: no-scoped-command-declared`. `--verify-rerun` also exited 0,
with `state=not-evaluated`, `reason=verify-state-missing`, and
`fellBackToScopedGate=true`; no scoped command or green cache was invented.
Registry `--check` exited 1 on both the worktree and a pristine `develop` archive
for the missing quay-only known-sample carrier. The actual scan read 0 references
in 37 carriers / universe 0; `--check-delta develop` exited 3 (not-evaluated).
Neither is a successful registry self-check. Full-suite execution and mechanical
fan-in remain exclusively the worker-driver's responsibility.

## Original V2 worker handoff checks

Both driver `--verify-run` and must-fix-only `--verify-rerun` exited 0 but
reported **not-evaluated: no-scoped-command-declared**, not a green scoped gate.
Only the named focused tests were run in this worker; full-suite execution and
final fan-in belong to the worker-driver.

The required registry `--check` exited 1 because its quay-only known-sample
carrier `plugin/scripts/quay-deliver.ts` is absent in both this project and
`develop`, not because this change introduces a bare-pinned script. `--scan`
reported 0 references / 36 carriers / universe 0; `--check-delta develop` exited
**3, not-evaluated: no plugin/scripts universe**. Neither reading is mislabeled
a successful registry self-check. No dummy quay carrier or waiver was added.
