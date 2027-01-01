# Offline physical-delivery recall (additive, no inference)

## Scope and a corrected diagnosis

This derivation reads the authorized canonical B0/B1/B2 WAVs, frozen GT and
receipts. It never trains, creates a model session, re-runs SV/WeSep, changes a
route, or overwrites either existing cascade report. The new report is
`evidence/cascade/recall-physical-delivery.json`.

**The task's proposed causal explanation is not what the source implements.**
`run-oracle-routing.mjs:scoreRecord` computes historical kept intervals from
**output** 20 ms RMS >= .01, then intersects them with frozen target labels.
It does not measure target intersect VAD or count a declaration of targetness.
`real-detectors.mjs:routeAudio` initializes output to zero and writes separated
samples on TSE routes; B0 is **not** a non-VAD passthrough arm. A separated
sample can be nonzero but below that output-energy threshold. This explains
why 100% nonzero output can coexist with much lower historical RMS recall;
it is not evidence that B0 faithfully preserves target speech.

The new physical proxy asks a different question: on supported, nonzero input
samples, is canonical output **exactly nonzero**? It establishes signal
availability, not audibility, target identity, separation quality, or privacy.
Infinitesimal noise, the wrong speaker, or model artifacts can satisfy it.
Neither physical nor RMS recall alone establishes superiority or deployment go.
**Both arms are comparable within each column** when they share the same inputs,
target support and denominator. The original B0 and B2 historical-RMS recalls
also use the same scoring rule and are comparable to each other; the Proposal's
claim that those historical arm scores were intrinsically incomparable was
incorrect. Exact-nonzero delivery is an additional signal-availability proxy,
not a replacement for audibility or speaker-identity evidence.
Never subtract one arm's RMS recall from another arm's physical recall.

## Explicit columns and denominators

Every arm/record/reference has all of the following:

- `targetDeliveredSeconds`: exactly nonzero output samples divided by 16000.
- `targetRoutedSeconds`: the task-requested compatibility column retaining the
  old report's `targetKeptSeconds`. **Despite its name, this is output-RMS
  scoring, NOT actual routed duration.** `reportedTargetRecall` retains its
  original GT denominator (including any input silence).
- `scoringGapSeconds`: delivered minus historical RMS seconds, signed and
  unclamped. Negative gaps are valid, e.g. an RMS-positive frame can contain
  individual exact-zero samples.
- `actualTargetRoutedSeconds`: a separately computed target intersection with
  the sealed `solo` union `tse` routes; this is the actual routing measurement.
- `referenceTargetSamples`, `inputSilentTargetSamples`, `targetSamples`: original
  target support, exact-zero input exclusions, and eligible target denominator.
  Input zeros are excluded rather than counted as lost speech; no energy/VAD
  threshold is applied by this exclusion. A one-second input leading zero
  followed by one second of passed-through signal has delivery recall 1, not .5.
- `targetDroppedSeconds`: eligible target samples whose output is exactly zero.
  Whole-target recall is null for no eligible target support, never a fake 0.
- `overlapTargetDeliveredRecall`, `overlapTargetDroppedSeconds`: overlap-scoped
  diagnostics. No target, entirely digital-silent target, no interferer, or no
  GT overlap makes overlap recall null with respectively `target-absent`,
  `input-digital-silence`, `no-interferer`, or `no-GT-overlap`. These applicability
  rules do **not** null whole-target recall for a valid target-only record.
  `referenceOverlapTargetSamples` counts structural GT overlap before silence
  exclusion. When that support exists but every overlapping input sample is
  zero, the reason is `overlap-input-digital-silence`, not `no-GT-overlap`.
  Historical recall retains its original denominator even if all eligible
  physical target samples are silent; physical recall can be null while
  historical recall is 0. No SI-SDRi or clean-stem quality result is invented here.

Intervals are half-open, endpoints rounded to integer samples, and overlapping
intervals unioned before counting. NaN, unequal sample lengths and out-of-range
intervals fail closed.

The top-level columns reconcile the task's four example records on the
**original frozen `pilot-energy-ownership@1` GT**. Those labels are tool-assisted,
not independent phonetic truth or pure placement. They are never relabeled as
placement to make the old percentages match.

The separate `placement` object derives target/non-target support from exact
source placements and reviewed ownership using `exact-placement-ownership@1`,
with unknown regions excluded. This independent denominator is not mixed with
historical GT. Digital silence means input PCM zero, not clean-target silence:
in overlap, interferer signal can mask silence of the clean target. Physical
availability cannot disambiguate this; no new identity claim is made.

**Future arm comparisons must consume `placement.targetDeliveredRecall` and
`placement.targetDroppedSeconds` on the same inputs and exact placement support.**
For a historical-GT reconciliation or an existing preregistered historical-GT
benchmark, use the top-level physical columns consistently for every arm and
state that denominator explicitly. Do not silently change a downstream locked
benchmark's denominator to placement or compare either column with V2's
20 ms RMS-based `targetRecall`. The downstream task
`gap-cascade-b2prime-low-margin-route-to-separation` already depends on this task
and its AC3 explicitly references this task's physical column rather than old
`targetKeptSeconds`. This is an acceptance linkage, **not evidence that the
unimplemented downstream arm has run**. Its quoted historical baseline must be
reconciled with the selected denominator before execution.

## Reproduction and integrity

Run from a checkout of this implementation:

```sh
node tools/experiments/cascade/recall-physical.mjs --all
node tools/experiments/cascade/check-recall-physical-delivery.mjs --report evidence/cascade/recall-physical-delivery.json
node --import tsx --test test/cascade-recall-physical.test.ts
node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-recall-physical.test.ts
npm run typecheck
```

Default private root is the existing local canonical baseline-v4 cache resolved
by `defaultPrivateOut()`; `WESEP_PRIVATE_CASCADE_RUN` or explicit `--private-out`
can select an authorized existing cache. Missing/corrupt input aborts and never
falls back to inference. The generator only publishes to the canonical **new**
report in its own checkout, atomically, after all derivations succeed. The
checker writes nothing. Neither command writes private caches or fetches data.

The existing baseline checker replays the sealed routes/output and validates
input/model admission, cache hashes and old metrics. The new checker independently
recomputes the new report from that validated PCM, including full record coverage,
both GT denominators, silence exclusions, actual routes and both scoring columns.
Rewriting report arithmetic to erase B0's gap cannot replace this PCM evidence.
The public artifact has a closed aggregate schema: no audio, embeddings,
frame-score arrays, private paths or media-location index. Only aggregate rows,
record IDs already used by existing public metrics, and integrity hashes appear.

The same derivation captures full-file SHA-256 for both old reports **before and
after** and refuses publication on any change. It fingerprints its two new
modules plus the existing `cascade-v2.mjs` as a **read-only dependency** carrying
`placementTruth`. That file and all historical maps are unchanged; adding its
hash to this new report is not another historical reader migration. Existing
producer/reader maps continue enforcing their own exact code bindings.

## Historical acceptance conflict: original AC3 bound of one percentage point

This section preserves the evidence that blocked the **original** AC3. The
current task contract was subsequently amended to two percentage points; see
`Current contract and continuation verification` below. These historical
readings and the report's one-percentage-point diagnostic are not rewritten.

The immutable primary readings, recomputed before implementation, are:

| Record | B0 historical RMS | B0 physical | B0 gap s | B2 historical RMS | B2 physical | B2 gap s | B2 gap pp |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| overlap-snr--5 | 54.54545% | 100% | 1.1000000 | 52.06612% | 53.71126% | .0398125 | +1.645145 |
| overlap-snr-0 | 66.11570% | 100% | .8200000 | 78.51240% | 78.49174% | -.0005000 | -.020661 |
| source-window-source-2 | 73.03030% | 100% | 1.7800000 | 98.48485% | 98.42330% | -.0040625 | -.061553 |
| constructed-B-then-C | 82.64463% | 100% | .4200000 | 95.04132% | 95.64050% | .0145000 | +.599174 |

The original task listed B2 52.1% versus 53.7% at -5 dB but also required every
B2 gap <= 1 percentage point. Those requirements conflicted on the frozen data:
1.645145 > 1, and the .0398125 s difference also exceeded .02 s. No metric,
canonical audio, threshold, or old report was changed to force green. The prior
worker left AC3 unchecked and requested owner adjudication.
`acceptanceReadings.b2WithinOnePercentagePoint` honestly remains false; checker
exit 0 means **the report is correctly derived**, not that the old one-point
bound passed. The later contract amendment, not a change to these readings,
resolved that historical blocker.

### Final generator readings with input-silence exclusions

The table above is the literal initial raw-nonzero reconciliation on the old
GT denominator, before the new digital-silence rule. The generated report
additionally excludes input zero samples, as required by the leading-silence
control. This changes eligible denominators slightly; it must not be silently
presented as the identical raw metric:

| Record | Input-silent target samples | B0 delivered s | B0 gap s | B2 delivered recall | B2 gap s | B2 gap pp vs original reported recall |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| overlap-snr--5 | 16 | 2.419000 | 1.099000 | 53.733464% | .0398125 | +1.667349 |
| overlap-snr-0 | 18 | 2.418875 | .818875 | 78.528241% | -.0005000 | +.015845 |
| source-window-source-2 | 46 | 6.597125 | 1.777125 | 98.466188% | -.0040625 | -.018661 |
| constructed-B-then-C | 14 | 2.419125 | .419125 | 95.675089% | .0145000 | +.633767 |

B0 eligible physical recall is still 100% for all four rows. Both versions of
the -5 dB reading exceed the one-percentage-point ceiling. The stored maximum
is **1.6673485389427256 pp**; its historical denominator is explicitly retained
in `reportedTargetRecall`, while the new physical denominator excludes input
zeros. `scoringGapSeconds` compares seconds without disguising that distinction.
The report covers **96 rows**: 16 original records, three arms, two enrollments,
including both calibration and heldout splits, with **zero new inference calls**.

Actual downstream arm execution and develop integration are not claimed here:
the former belongs to the dependent task, the latter to the driver. The current
DoD explicitly accepts the downstream body/AC reference and dependency edge;
it does **not** require that downstream run to finish first. This implementation
supplies that metric contract and durable data without claiming future results.

## Prior-round verification and independent correction

The final focused test file passed **8/8 with zero skips**, including the four
planned controls, arithmetic-rebound real-PCM tamper, all-silent/structural-overlap
edge cases, source dependency binding and privacy/scope. Typecheck exited 0;
the exact `scope-and-privacy` invocation passed 1/1. The final generator and
exact report-only checker both exited 0 with 96 rows and zero new inference.
The two original report hashes remain the values recorded in the report.
Invalid/missing CLI input and attempts to target either old report were rejected
with exit 1; no fallback inference or publication occurred.

A fresh-context auditor independently verified the initial report, unchanged old
bytes and genuine arithmetic-rebound tamper rejection. The auditor found two
silence-edge bugs and a missing placement-source fingerprint. Those were fixed
only in the new module, with the historical all-silent guard and silent-overlap
fixture first reproduced red. The report was then regenerated. The auditor's
bounded recheck co-signed those three fixes plus the denominator wording, ran
two selected regressions and the exact checker successfully, and found no
remaining defect **within that bounded recheck**. This is not a claim of
independent neural inference or a passed AC3.

Driver `--verify-run` and `--verify-rerun` exited 0 but were **not evaluated**:
`no-scoped-command-declared`, then `verify-state-missing` with fallback to the
undeclared scoped command. No green scoped cache was written. The required
registry `--check` exited 1 on both this worktree and pristine develop because
the quay-only known-sample carrier is absent; `--scan` found 0 references in
38 carriers, universe 0, and `--check-delta` exited 3 (not evaluated). These are
not successful registry self-checks. The committed Touches gate passed; no full
suite or fan-in workflow was run by this worker.

## Current contract and continuation verification (2027-01-01)

The current Provider-ABI task body includes the audited contract amendment:
AC3 now requires the absolute B2 difference to be **<=2 percentage points**.
It also requires the four B0 historical readings, 100% exact-nonzero physical
recall, and explicit per-row `scoringGapSeconds`. The amendment is preserved in
the task; this continuation does not change its wording or any metric threshold.

Fresh offline verification rederived all 96 rows with zero new inference calls.
The maximum B2 difference remains **1.6673485389427256 pp**, which satisfies the
current two-point bound. Both the raw-GT version (1.6451446280991604 pp) and the
input-silence-adjusted version satisfy it. The old one-point diagnostic remains
false by design, and `acceptanceStatus` in the unchanged report retains its
historical adjudication label; neither is the current task's acceptance gate.
The .02 s reproduction tolerance does not require the two different scoring
columns to equal each other: their signed difference is exactly the diagnostic
being reported. In particular, the -5 dB B2 gap remains .0398125 s, not zero.

The focused file passed 8/8 with zero skips, including real-PCM rederivation
and rejection of an arithmetic-rebound gap-erasing fixture. The exact
`scope-and-privacy` command passed 1/1 and `npm run typecheck` exited 0.
The downstream task's current AC3 explicitly cites this report's physical column
and its dependency names this task; its own run is still future work. Driver
integration and full-suite acceptance are not claimed by this continuation.
