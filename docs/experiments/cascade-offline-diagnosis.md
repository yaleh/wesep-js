# Cascade offline exposure diagnosis

## Scope and data lineage

This is **exposure diagnosis**, not a new blind evaluation. T2 already read this heldout. The four measurements consume the same admitted frozen cascade cache: 3 calibration records, 13 heldout records, the three fixed WeSep arms, the original Pyannote logits, the original CAM++ activity predictions, and frozen placement/energy-ownership labels. Only the primary source-3 enrollment is used. Sensitivity outputs are not pooled into the primary curves.

The [sanitized report](../../evidence/cascade/cascade-offline-diagnosis.json) contains aggregate counts, distributions, complete threshold curves and Pareto points, and decisions. It contains no audio, embedding vectors, per-frame or per-window scores, transcripts, recording identifiers or private path index. SHA bindings are content identities, not a private filename inventory.

The runner first executes the existing cascade verifier, including output sample reconstruction from recorded context blocks (not new inference), source/recipe admission, original cache hashes, and the exact reader migration receipt. The original cache is read-only. New CAM++ vectors are written once in an adjacent private derivation directory, suffix `-offline-diagnosis-v2`, with 0700 directory / 0600 file permissions. Its `sv-readings.json` binds the original cache, corpus, input predictions, primary reference, SV model, exact SV program and deterministic job plan. Repeated runs reuse those vectors rather than re-infer. The public report binds their full-file SHA. The checker reads those private vectors and rederives job coverage, cosine scores, segmentation, every curve point, distributions, decisions and the public bindings; it does not read back public numbers as its source of truth and never runs CAM++ or TSE.

The corrected v2 derivation contains **213 local CAM++ calls, CPU, one thread, zero new TSE calls**. The original 214-call v1 derivation is retained privately as an audit trail; after the segment-boundary fix, the corrected plan was computed separately rather than overwriting v1. No cloud service, audio upload, new model acquisition, production routing, training, or new heldout reservation is involved.

## Fixed measurement conventions

- **Overlap:** count seven-way powerset argmax at the native 270-sample stride, exclude centers in right-padded input, and separately report reconstructed sample-domain overlap/unknown coverage. The P3 truth is occupancy of two frozen recipe placements at each native receptive-field center. Source-relative ranges are first mapped to the playback timeline. This is not human speech-overlap ground truth; source placement may include silence. Undefined precision is `null`, not zero or a pass.
- **Drift:** only calibration P0; identical input-active 1.5 s windows on original input and B0/B1/B2 outputs, with final right padding. Silent output windows are included. Report input/output cosine distributions against ref3, the difference of medians (input minus output), and paired-window differences. B0 is not substituted for the original input.
- **SV gate:** all 13 heldout records × 3 arms. Form output-energy support using the original 20 ms RMS ≥0.01 convention. Merge segment gaps ≤0.2 s, embed each segment in 1.5 s windows (pad only its final partial window), and use the median cosine for the segment. Sweep every 0.01 from 0.15 through 0.70 inclusive. Retention is the intersection of accepted spans and original energy support, not padded or bridged gaps. Recalculate recall, false-keep seconds/events using frozen labels and `pilot-metrics`; severe cases use the existing cascade sample-domain convention. No-gate support must recover each frozen arm's baseline. TSE duty stays unchanged: an output-side gate cannot refund already incurred TSE compute.
- **Contamination:** original cached input CAM++ windows, never output-derived scores masquerading as labels. Classify using frozen placement-derived energy ownership within the actual 1.5 s window: solo-target, solo-nonTarget or simultaneous overlap. Silence and sequential/mixed ownership without actual overlap are excluded. For matched target clusters (same anonymous clustering and enrollment threshold as upstream), purity is target-exclusive labelled duration / all exclusively labelled duration on assigned 0.1 s bins. Simultaneous overlap is ambiguous and excluded from this denominator, with its duration reported separately.

No classifier uses cosine to manufacture the ownership class it is intended to measure. Very short zero-padded segments and the coarse tool-assisted truth remain limitations.

## Results

### 1. Independent overlap detector

Seven valid-native-class counts are `[3861, 0, 3020, 26, 0, 0, 239]`. There are 7,146 valid native centers; 3,456 right-padding centers are excluded. Native predicted-overlap fraction is **0.0334452841**. On the reconstructed 1,939,200-sample heldout timeline, overlap is **64,395 samples / 3.32069926%**; unknown edges are 11,960 samples.

The four synthetic P3 placements yield **TP=0, FP=0, FN=712, TN=468**, recall **0.0 < 0.5**, precision **null** (no positive predictions). The detector misses the occupied two-source region in these particular P3 records. Its nonzero aggregate overlap predictions occur elsewhere and do not rescue this measurement.

### 2. Calibration P0 cosine drift

There is one calibration P0 record, with 20 matched windows. The original-input median is **0.3364388539**.

| Arm | Output median | Input minus output median | >0.15? |
| --- | ---: | ---: | --- |
| B0 | 0.3220493324 | 0.0143895214 | No |
| B1 | 0.3203230489 | 0.0161158050 | No |
| B2 | 0.3436898785 | −0.0072510246 | No |

This small calibration support does not show a >0.15 median shift caused by the cached pipeline. It does not establish that every individual window is stable or that WeSep improves clean solo audio.

### 3. Output-side SV diagnostic feasibility

The JSON includes all **56 τ points per arm**, all nondominated Pareto points and every qualifying point. Selected illustrative readings (not selected deployment thresholds):

| Arm / setting | Recall | False-keep seconds | Events | Severe | TSE duty |
| --- | ---: | ---: | ---: | ---: | ---: |
| B0 no gate | 0.722373435 | 3.40 | 15 | 15 | 0.727722772 |
| B1 no gate | 0.717474143 | 2.26 | 11 | 11 | 0.603960396 |
| B2 no gate | 0.915623299 | 5.24 | 8 | 11 | 0.049504950 |
| B2 τ=0.30 | 0.915623299 | 3.16 | 4 | 6 | 0.049504950 |
| B2 τ=0.33 | 0.915623299 | 1.36 | 2 | 3 | 0.049504950 |
| B2 τ=0.36 | 0.915623299 | 0.02 | 1 | 1 | 0.049504950 |

For B2 the prespecified feasibility predicate **severe ≤2 and absolute recall loss ≤0.03** holds at τ=0.36–0.37, with zero measured recall loss on this exposed cache. This is evidence to investigate L1, not evidence that τ=0.36 or any other value is calibrated. Severe is not equated with the interval event count (baseline B2 has 11 severe spans versus 8 false-keep events).

### 4. Contamination and target-cluster purity

| Truth class | Windows | Median cosine | p10 | p90 |
| --- | ---: | ---: | ---: | ---: |
| Solo target | 297 | 0.495491186 | 0.379487980 | 0.573106309 |
| Solo non-target | 147 | 0.286759107 | 0.082159080 | 0.389768646 |
| Overlap | 112 | 0.444836849 | 0.151065554 | 0.536648354 |

Eleven windows are excluded. There are exactly **22 enrollment-matched target clusters**; all have some exclusively labelled support. Purity min=0, p10=0, median=1, p90=1, max=1. A median of one therefore does not mean all matched clusters are correct. Ambiguous simultaneous-overlap duration is **2.64 s**, explicitly excluded from purity denominators. Distributions are descriptive and source-correlated, not independent trials or calibrated error probabilities.

## Prespecified interpretation

1. Overlap recall <0.5: **true**, measured 0.0.
2. Calibration input-minus-output median cosine drift >0.15 in any arm: **false**, largest is 0.0161158050.
3. Exists a B2 τ with severe ≤2 and recall loss ≤0.03: **true**, the full feasibility set is retained in JSON.

**Decision: `go-both`** — investigate both output-side verification (L1) and missed-overlap decisions (L2). Drift alone is not used to authorize a gate; the actual severe/recall feasibility predicate supports L1. This is not production-go, a training result, or a generalization claim.

**No τ is locked.** A real threshold lock must come from calibration, such as the existing v3 EOT corpus or future Chinese material. The heldout feasibility set must not be copied into a lock or described as a new blind test. Natural-overlap, frame-truth, tiny nonindependent support, zero-padding and real-time availability limitations remain.

## Reproduction and verification

Set `WESEP_CASCADE_PRIVATE` to the existing frozen cascade cache. No private location is embedded here.

```sh
node tools/experiments/cascade/diagnose-offline.mjs --all --private-out "$WESEP_CASCADE_PRIVATE" --out evidence/cascade/cascade-offline-diagnosis.json
node tools/experiments/cascade/check-offline-diagnosis.mjs --report evidence/cascade/cascade-offline-diagnosis.json --private "$WESEP_CASCADE_PRIVATE"
node --import tsx --test test/cascade-offline-diagnosis.test.ts
npm run typecheck
node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-offline-diagnosis.test.ts
```

The tests exercise actual cache success, missing files, a valid-logit changed overlap argmax, a forged placement redirect, heldout-as-calibration refusal, aggregate-trigger tampering, curve-point tampering, ownership semantics, private permissions and scope. Failure-path diagnostics stay local and public CLI errors contain cause codes only. The worker runs dedicated AC checks; full suite and final fan-in belong to worker-driver.

The original dedicated run executed 8 tests: 8 passed, 0 failed, 0 skipped (67.369 s); `npm run typecheck` exited 0. An independent source audit reran those tests successfully but found two gaps in their coverage. Two new red-first `audit-regression` tests reproduced both findings before the fixes and passed after them: exact 0.2 s segmentation now compares integer sample spans (`start <= previousEnd + 3200`); the public validator now checks position-specific object shapes, scalar types, and bounded arrays. Both direct `assertPublic` and `checkScope` reject vectors in distribution scalars and payload nesting under otherwise permitted key names.

The segment fix changes the actual job plan and SV curve; the current v2 report supersedes the original τ=0.30–0.37 feasibility claim with **τ=0.36–0.37**. Original-source cache, overlap, calibration drift and contamination readings are unchanged. The severe-event count deliberately preserves the frozen cascade's scoring convention so baseline severe=11 remains comparable; the integer-boundary fix applies to the segments sent for SV embedding. No threshold is locked.

After regenerating v2, all 10 dedicated tests passed (0 failed, 0 skipped; 63.353 s), `npm run typecheck` exited 0, and both selected `scope-and-privacy` tests passed. The bare-node checker exited 0, reconstructing overlap recall=0 and all 56 B2 curve points from the corrected private readings. The two report-number tampering controls remain nonzero refusals. A second exact `--all` generation from the corrected readings produced a byte-identical v2 public report (full-file SHA compared before and after).

The requested worker-driver iterative verification is **not-evaluated**, not a test pass: `--verify-run` returned `no-scoped-command-declared`, `mustFix=[]`; `--verify-rerun` returned `verify-state-missing` with scoped fallback. No scoped command is declared, so the driver later owns full-suite validation.

The requested registry `--check` exits 1 on both this task worktree and the unchanged primary checkout because its Quay-specific known-sample carrier `plugin/scripts/quay-deliver.ts` is absent. `--scan` finds 0 bare-script references in 30 carriers (universe 0). `--check-delta develop` exits 3, not-evaluated, `no plugin/scripts universe`. This is a reproduced inapplicable self-test, **not a passing registry gate**. No synthetic carrier, weakened scanner, or waiver was introduced.
