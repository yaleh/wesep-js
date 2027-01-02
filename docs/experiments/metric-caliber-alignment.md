# Metric caliber alignment — authoritative priority, diagnostic pilot metrics

## Authority and permitted evidence

`priority` (`missedTargetSeconds`, then `leakSeconds`) is the **sole authority** by the owner's choice recorded before this audit. `continuous-pilot-metrics@1` is diagnostic only and must not independently adjudicate arms. This addendum identifies corrections without editing frozen reports, changing any completed task, selecting a new arm, or authorizing deployment.

This audit reads existing JSON aggregates and implementation text only. It verifies the complete private cache SHA against the frozen priority report, pairs every primary output by record ordinal/arm and input/output SHA, and converts duration columns to integer samples (rounding tolerance 1e-6 sample). No PCM, model, embedding, acoustic rescoring, new detector/embedding/separation call or upload is used. **newInferenceCalls=0**.

Per arm: **13 records, 121.20 s listening (1939200 samples), 36.74 s target (587840 samples), 16.14 s exclusive non-target (258240 samples)**. Denominators are checked per record, not just in aggregate. Duplicate, missing, mismatched output identities or denominators fail closed.

## Results: do not mix raw delivery with forgiveness

| Arm | priority raw missed s | priority counted miss s | pilot target-kept s | pilot raw missed s | priority delivered minus pilot kept s | priority leak s | pilot raw false-keep s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| B0 | 1.24 | 0.00 | 26.54 | 10.20 | 8.96 | 9.00 | 3.40 |
| B1 | 2.08 | 0.00 | 26.36 | 10.38 | 8.30 | 6.30 | 2.26 |
| B2 | 3.10 | 0.10 | 33.64 | 3.10 | 0.00 | 7.00 | 5.24 |

**B0/B1 disagreement is confirmed** on nine records each: 143360 / 132800 samples (8.96 / 8.30 s). **B2 一致 in raw delivery cardinality** on all 13 records: 538240 samples (33.64 s), raw miss 3.10 s. This is not equality of both metric families: B2 forgives 3.00 s, leaving 0.10 s counted miss, and its leakage still differs (7.00 versus 5.24 s).

`priority.deliveredSamples = targetSamples - missedSamples` is BEFORE forgiveness. Substituting `countedMissSamples` would incorrectly turn forgiven losses into delivered signal. Raw/counting differences are exactly accounted for by the stored per-run allowance. The pilot priority here is the historical whole-run allowance; the later long-pool boundary-only refinement is not retrofitted.

## Attribution: known rules versus unavailable sample membership

- Priority computes 20 ms output RMS on ownership-split target/non-unknown subwindows, then divides by the arm-global median output/input gain. Frozen pilot gains are B0=0.1885093750355614, B1=0.18861157973726372, B2=1.
- Pilot computes raw whole-frame output RMS >=0.01, forms kept intervals, and intersects them with target support. It does not normalize gain or forgive missed target segments. `pilot-metrics.mjs` consumes intervals; the kept predicate comes from `run-oracle-routing.mjs`, not from the metric reducer itself.
- Support **counts** agree. Their identity/membership cannot be proven just by comparing counts. Neither allowed cache contains `priority.deliveredSampleIntervals` or `pilot.keptIntervals`. Target-run missed counts do not recover the locations of the missed samples.
- Consequently every nonzero raw delivery discrepancy is **unattributed** and every sample-set intersection/symmetric difference is **not_computable/null**. Even B2 equal counts do not prove equal sample sets. Gain and ownership-window rules are candidate explanations, not a measured per-sample decomposition. We do not re-open PCM or guess missing masks to manufacture an attribution.
- The task explicitly permits `unattributed` where cache evidence is insufficient. This is the actual limitation, not a claim that a sample-wise replay was performed. A future sample-location audit needs the two authenticated membership sets or separately authorized acoustic rescoring; neither is silently supplied here.

Source bindings and exact rules are in JSON `rules` and `bindings.sourceBindings`. Priority references are `turn-taking-wrong-person.mjs:127–187`; pilot intersection is `pilot-metrics.mjs:172–184`; producer `run-oracle-routing.mjs:105–111,163–173` provides raw kept frames.

### Leakage normalization stays separate

Priority leak is gain-normalized **merged event envelope** (gaps included); pilot false-keep is raw active support (gaps excluded). From frozen active/envelope counts only:

| Arm | normalized-active minus raw-active s (gain AND window rules) | envelope gaps s | total priority minus pilot leak s |
| --- | ---: | ---: | ---: |
| B0 | 3.58 | 2.02 | 5.60 |
| B1 | 2.44 | 1.60 | 4.04 |
| B2 | 0.00 | 1.76 | 1.76 |

This is exact aggregate arithmetic, not per-sample causal attribution. In particular, B2 target counts agree while its leak changes solely in the stored envelope/active accounting; do not invent a B2 target discrepancy to make the arms look symmetric.

## Every record × arm

All durations below are seconds; JSON also preserves integer sample counts and the five original pilot support duration fields. `一致` always means raw delivered counts only; **sample membership remains not_computable for all 39 rows**.

| Ordinal / record | Arm | priority raw delivered | pilot target kept | delta | priority counted miss | priority leak | pilot raw false keep | target attribution |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 0 / source-window-source-2 | B0 | 6.48 | 4.82 | 1.66 | 0.00 | 0.00 | 0.00 | unattributed |
| 0 / source-window-source-2 | B1 | 6.48 | 4.82 | 1.66 | 0.00 | 0.00 | 0.00 | unattributed |
| 0 / source-window-source-2 | B2 | 6.50 | 6.50 | 0.00 | 0.00 | 0.00 | 0.00 | 一致 |
| 1 / source-window-source-5 | B0 | 0.00 | 0.00 | 0.00 | 0.00 | 1.74 | 0.68 | 一致 |
| 1 / source-window-source-5 | B1 | 0.00 | 0.00 | 0.00 | 0.00 | 1.56 | 0.54 | 一致 |
| 1 / source-window-source-5 | B2 | 0.00 | 0.00 | 0.00 | 0.00 | 2.04 | 1.52 | 一致 |
| 2 / source-window-source-6 | B0 | 2.38 | 1.98 | 0.40 | 0.00 | 0.00 | 0.00 | unattributed |
| 2 / source-window-source-6 | B1 | 2.38 | 1.98 | 0.40 | 0.00 | 0.00 | 0.00 | unattributed |
| 2 / source-window-source-6 | B2 | 2.26 | 2.26 | 0.00 | 0.00 | 0.00 | 0.00 | 一致 |
| 3 / source-window-auxiliary-1 | B0 | 0.00 | 0.00 | 0.00 | 0.00 | 0.06 | 0.00 | 一致 |
| 3 / source-window-auxiliary-1 | B1 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 一致 |
| 3 / source-window-auxiliary-1 | B2 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 一致 |
| 4 / digital-silence-heldout | B0 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 一致 |
| 4 / digital-silence-heldout | B1 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 一致 |
| 4 / digital-silence-heldout | B2 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 一致 |
| 5 / overlap-snr--5 | B0 | 2.24 | 1.32 | 0.92 | 0.00 | 0.08 | 0.00 | unattributed |
| 5 / overlap-snr--5 | B1 | 1.96 | 1.24 | 0.72 | 0.00 | 0.00 | 0.00 | unattributed |
| 5 / overlap-snr--5 | B2 | 1.26 | 1.26 | 0.00 | 0.10 | 0.00 | 0.00 | 一致 |
| 6 / overlap-snr-0 | B0 | 2.28 | 1.60 | 0.68 | 0.00 | 0.08 | 0.00 | unattributed |
| 6 / overlap-snr-0 | B1 | 2.06 | 1.60 | 0.46 | 0.00 | 0.00 | 0.00 | unattributed |
| 6 / overlap-snr-0 | B2 | 1.90 | 1.90 | 0.00 | 0.00 | 0.00 | 0.00 | 一致 |
| 7 / overlap-snr-5 | B0 | 2.30 | 1.74 | 0.56 | 0.00 | 0.10 | 0.00 | unattributed |
| 7 / overlap-snr-5 | B1 | 2.08 | 1.68 | 0.40 | 0.00 | 0.10 | 0.00 | unattributed |
| 7 / overlap-snr-5 | B2 | 1.98 | 1.98 | 0.00 | 0.00 | 0.02 | 0.02 | 一致 |
| 8 / overlap-snr-10 | B0 | 2.32 | 1.78 | 0.54 | 0.00 | 0.06 | 0.00 | unattributed |
| 8 / overlap-snr-10 | B1 | 2.14 | 1.72 | 0.42 | 0.00 | 0.06 | 0.00 | unattributed |
| 8 / overlap-snr-10 | B2 | 2.36 | 2.36 | 0.00 | 0.00 | 0.00 | 0.00 | 一致 |
| 9 / non-target-two-source-overlap | B0 | 0.00 | 0.00 | 0.00 | 0.00 | 1.74 | 0.70 | 一致 |
| 9 / non-target-two-source-overlap | B1 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 一致 |
| 9 / non-target-two-source-overlap | B2 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 一致 |
| 10 / constructed-B-then-C | B0 | 2.38 | 2.00 | 0.38 | 0.00 | 3.40 | 1.32 | unattributed |
| 10 / constructed-B-then-C | B1 | 2.38 | 2.00 | 0.38 | 0.00 | 3.02 | 1.16 | unattributed |
| 10 / constructed-B-then-C | B2 | 2.30 | 2.30 | 0.00 | 0.00 | 2.76 | 2.14 | 一致 |
| 11 / natural-B-to-C | B0 | 2.16 | 1.76 | 0.40 | 0.00 | 1.74 | 0.70 | unattributed |
| 11 / natural-B-to-C | B1 | 2.22 | 1.78 | 0.44 | 0.00 | 1.56 | 0.56 | unattributed |
| 11 / natural-B-to-C | B2 | 2.08 | 2.08 | 0.00 | 0.00 | 2.18 | 1.56 | 一致 |
| 12 / return-source-2 | B0 | 12.96 | 9.54 | 3.42 | 0.00 | 0.00 | 0.00 | unattributed |
| 12 / return-source-2 | B1 | 12.96 | 9.54 | 3.42 | 0.00 | 0.00 | 0.00 | unattributed |
| 12 / return-source-2 | B2 | 13.00 | 13.00 | 0.00 | 0.00 | 0.00 | 0.00 | 一致 |

## Affected historical statements — correction ledger

The JSON binds every original document SHA and retains the original verbatim excerpt, including full comparison-table rows. Each item below says original claim → authoritative reading/limitation → reversal. `null`/not_computable is NOT “no reversal”; it means priority cannot adjudicate that different output/support. Baseline priority numbers are attached only to the same canonical primary outputs, never to V2, gated, activity-only, PIT or placement variants. README has no measured pilot arm comparison. Independent physical/SI-SDR/model-duty measures are not rewritten as pilot priority metrics.

### miss-first-pilotLeakage

- Source: `docs/experiments/miss-first-operating-point.md:156–164`.
- Original: B0 9.0 / B1 6.3 / B2 7.0 historical pilot leakage.
- Authority: Same priority leakage is reaffirmed; historical only, never calibration or selection.
- Reversal: **no**; disposition: `retained`.

### baseline-recall

- Source: `docs/experiments/real-cascade-comparison.md:40–44`.
- Original: B2 recall .915623 exceeds B0 .722373 and B1 .717474.
- Authority: Raw misses B0 1.24/B1 2.08/B2 3.10; counted misses B0 0/B1 0/B2 .10. Prior recall advantage is not a priority advantage. No new arm adjudication.
- Reversal: **yes**; disposition: `withdraw-authoritative-comparison`.

### baseline-leak-order

- Source: `docs/experiments/real-cascade-comparison.md:55–55`.
- Original: B2 false-keep seconds rate is worse than B0/B1.
- Authority: Priority leak B1 6.3 < B2 7.0 < B0 9.0. Only the B2 versus B0 leakage relation reverses; do not trade worse primary against secondary.
- Reversal: **yes**; disposition: `revise`.

### baseline-budget-rates

- Source: `docs/experiments/real-cascade-comparison.md:34–46`.
- Original: Raw false-keep and recall budgets determine the historical no_go.
- Authority: Historical budget outputs remain byte-identical, but are not a new priority decision. Priority uses per-event <=2 s and <=10 s/600 s; no production or prior-status re-adjudication.
- Reversal: **not adjudicated**; disposition: `diagnostic-only`.

### offline-baseline-table

- Source: `docs/experiments/cascade-offline-diagnosis.md:46–50`.
- Original: No-gate B0/B1/B2 recall and false-keep comparisons.
- Authority: Same baseline replacement values as above; historical table is no longer authoritative for arm comparison.
- Reversal: **yes**; disposition: `diagnostic-only`.

### offline-gated-feasibility

- Source: `docs/experiments/cascade-offline-diagnosis.md:51–55`.
- Original: B2 tau=.36-.37 has zero recall loss and severe<=2.
- Authority: Missing priority gain-normalized delivery and leak statistics for each gated output; baseline values cannot substitute.
- Reversal: **not adjudicated**; disposition: `not_computable`.

### offline-go-both

- Source: `docs/experiments/cascade-offline-diagnosis.md:69–75`.
- Original: go-both investigation based on severe/recall feasibility.
- Authority: No transfer of pilot-metric gate feasibility to priority; owner decides follow-up, not this audit.
- Reversal: **not adjudicated**; disposition: `not_computable`.

### physical-rms-comparability

- Source: `docs/experiments/cascade-recall-physical.md:24–31`.
- Original: Historical RMS scores are comparable to each other within the RMS column.
- Authority: Within-family descriptive comparability remains, but RMS cannot adjudicate arms under the sole priority authority. Exact-nonzero metrics are different diagnostics, not replacement priority truth.
- Reversal: **not adjudicated**; disposition: `narrow-to-diagnostic`.

### v2-placement-comparison

- Source: `docs/experiments/cascade-v2.md:104–123`.
- Original: V2-minus-B2 recall -.0299802761 and false accept -.16 s; no superiority.
- Authority: Different placement supports: target50.7 s/non-target30 s. Missing matched priority aggregates for V2 and placement-scored baselines; do not replace with 36.74 s/16.14 s pilot totals.
- Reversal: **not adjudicated**; disposition: `not_computable`.

### physical-future-authority

- Source: `docs/experiments/cascade-recall-physical.md:82–91`.
- Original: Future arm comparisons must consume placement.targetDeliveredRecall and placement.targetDroppedSeconds.
- Authority: Withdraw the exclusive future-authority instruction: exact-nonzero placement delivery remains a diagnostic, priority is the authority. These are not the pilot priority labels or allowance.
- Reversal: **not adjudicated**; disposition: `narrow-to-diagnostic`.

### physical-original-records

- Source: `docs/experiments/cascade-recall-physical.md:139–144`.
- Original: Four original-GT B0/B2 RMS versus physical per-record comparisons.
- Authority: Each historical table row remains a diagnostic; raw pilot delivery is in this report by record. Nonzero output is not normalized RMS or counted priority miss.
- Reversal: **not adjudicated**; disposition: `diagnostic-only`.

### physical-placement-records

- Source: `docs/experiments/cascade-recall-physical.md:164–175`.
- Original: Four placement/silence-adjusted B0/B2 per-record comparisons.
- Authority: Missing priority aggregates on the placement/silence-adjusted support; old-label baseline numbers do not apply.
- Reversal: **not adjudicated**; disposition: `not_computable`.

### activity-gate-comparison

- Source: `docs/experiments/target-activity-gate-calibration.md:44–55`.
- Original: VAD/SV/diarization raw recall and false-keep budget comparison.
- Authority: Same old-label support but activity decisions are NOT canonical TSE outputs; missing matched priority output aggregates. Historical activity readings remain diagnostic.
- Reversal: **not adjudicated**; disposition: `not_computable`.

### activity-vad-parity

- Source: `docs/experiments/target-activity-gate-calibration.md:59–113`.
- Original: T1/T2 VAD metric parity including targetKeptSeconds/falseKeepSeconds.
- Authority: Same-VAD numerical parity is retained as a diagnostic, not an arm superiority or priority assertion.
- Reversal: **no**; disposition: `diagnostic-only`.

### decision-cluster-comparison

- Source: `docs/experiments/decision-scoring.md:5–16`.
- Original: Cluster reduced non-target acceptance but lost target recall and increased unknown.
- Authority: WindowThreshold/clusterNormalized are different outputs despite common pilot denominators. Missing matching priority delivery and leak aggregates.
- Reversal: **not adjudicated**; disposition: `not_computable`.

### decision-tolerance-comparison

- Source: `docs/experiments/decision-scoring-tolerance.md:69–90`.
- Original: Exploratory go with tolerance recall; candidate raw recall -9.696516059pp overall/-6.665742794pp P0.
- Authority: Missing priority aggregates for these activity candidates; +/-0.5s expansion is not priority run forgiveness. No new go or reversal claim.
- Reversal: **not adjudicated**; disposition: `not_computable`.

### target-decision-aggregate

- Source: `docs/experiments/target-decision-offline.md:52–64`.
- Original: PerWindow overlap recall -23.989pp/solo FR +2.117pp; selfEnroll -1.375pp/+8.632pp.
- Authority: Six calibration/five heldout activity records, not 13 primary canonical outputs. Priority counterpart unavailable; retain activity diagnostics only.
- Reversal: **not adjudicated**; disposition: `not_computable`.

### target-decision-records

- Source: `docs/experiments/target-decision-offline.md:70–104`.
- Original: Per-record perWindow/selfEnroll comparisons.
- Authority: Different subset and activity outputs; each table row remains diagnostic, no baseline priority substitution.
- Reversal: **not adjudicated**; disposition: `not_computable`.

### pit-recall-comparison

- Source: `docs/experiments/pit-probe.md:108–140`.
- Original: PIT versus WeSep recall .669421 -> .993802, severe1 ->6; adjusted recall .518595.
- Authority: Four P3 mixtures/new PIT outputs lack matched priority aggregates. SI-SDR criterion is distinct and unchanged; do not re-adjudicate PIT using baseline pilot totals.
- Reversal: **not adjudicated**; disposition: `not_computable`.

### long-bucket-comparison

- Source: `docs/experiments/long-target-probe.md:17–24`.
- Original: Long-bucket B0 RMS delivery .164524/dropped45.5 versus B2 .856041/dropped7.84.
- Authority: Amplitude-dependent historical RMS-kept diagnostic, not this pilot support or priority allowance accounting.
- Reversal: **not adjudicated**; disposition: `diagnostic-only`.

### long-record-comparisons

- Source: `docs/experiments/long-target-probe.md:30–63`.
- Original: 32 per-file B0/B2 RMS delivered/dropped comparisons.
- Authority: Each retained row is a historical RMS-kept diagnostic; no claim that long-pool priority equals pilot priority totals.
- Reversal: **not adjudicated**; disposition: `diagnostic-only`.

### long-repeated-comparison

- Source: `docs/experiments/real-cascade-comparison.md:94–96`.
- Original: Long-target B0/B2 delivery/dropped comparison repeated in baseline report.
- Authority: Retain numeric long-pool diagnostics only; not authority for pilot arm comparison.
- Reversal: **not adjudicated**; disposition: `diagnostic-only`.

### long-scale-normalization

- Source: `docs/experiments/long-target-scale-invariant.md:44–63`.
- Original: Old69.151671pp B0 delivery deficit essentially disappears with normalized delivery.
- Authority: Normalized-delivery diagnostic is not priority missed-target allowance accounting. It does not prove the cause of every pilot disagreement.
- Reversal: **not adjudicated**; disposition: `diagnostic-only`.

### overlay-rms-comparisons

- Source: `docs/experiments/long-target-overlay.md:57–150`.
- Original: B0/B2/B2prime aggregate and per-record whole-file RMS delivery alongside physical/SI-SDR columns.
- Authority: Different overlay audio and supports; RMS is diagnostic and matching priority output aggregates are missing. Physical/SI-SDR diagnostics remain distinct.
- Reversal: **not adjudicated**; disposition: `not_computable`.

## Reproduce and falsify

From the repository root, with the original operator-owned cache available:

```sh
node tools/experiments/cascade/metric-caliber-alignment.mjs
node tools/experiments/cascade/check-metric-caliber-alignment.mjs
node tools/experiments/cascade/check-metric-caliber-alignment.mjs --mutate
node --import tsx --test test/metric-caliber-alignment.test.ts
node --import tsx --test --test-name-pattern=scope-and-privacy test/metric-caliber-alignment.test.ts
npm run typecheck
git diff --exit-code develop -- evidence/cascade/miss-forgiveness-caliber.json evidence/cascade/turn-taking-wrong-person.json evidence/cascade/miss-first-operating-point.json
```

Both CLIs accept `--private-cache "$CACHE_JSON"` for an explicit local JSON source, including `--mutate --private-cache "$CACHE_JSON"`; the mutation harness forwards it to every checker subprocess. The default cache root is the OS account's home, not the suite runner's disposable `HOME`. This preserves read-only cache access without disabling provider HOME isolation or changing global settings. The checker re-derives all 39 rows and the full ledger from authenticated sources; it does not trust report assertions or substitute one family for another. Missing cache returns not_computable with `heldout-outputs.json` named, exit 1 and no report overwrite. Missing scalar family values have null measurements and explicit missing fields in the pure reconciliation path. Bad JSON, hash mismatch and malformed support fail closed with sanitized cause codes.

Four real checker subprocess mutations must each exit 1 (`CAUSE=metric-alignment-rederivation`): B0 false agreement, merged leakage, omitted record, and converting unattributed into a concrete cause. The focused test contains six named a–f contract tests plus checker negative controls, isolated-HOME cache injection and scope-and-privacy (9 total, no skip). Offsetting per-record deltas cannot manufacture B2 agreement, and an unrelated missing leak scalar does not suppress computable delivery. Full suite, final merge and task completion are the worker-driver's responsibility, not evidence claimed by this report.
