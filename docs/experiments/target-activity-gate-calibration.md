# Target activity gate calibration — disclosed two-access pilot

## Outcome and scope

On 2026-12-31 the approved frozen exploratory pilot was run with all three required arms: local Silero VAD-all, Chinese/English CAM++ short-window speaker verification, and offline greedy speaker clustering followed by enrollment identity matching. This is activity retention, not clean speech extraction or a production deployment.

**Experiment: complete. Pilot decision: no_go for all three arms. Inferential status: insufficient_evidence. Deployment: not authorized (`deploymentGo=false`).** False-keep budgets fail in every arm; diarization also fails overlap recall and offset p95. Severe wrong-person events are retained individually, not averaged away.

The canonical [aggregate JSON](../../evidence/continuous/activity-gate-evaluation.json) contains closed-schema, sanitized aggregates only. Private waveforms, embeddings, frame scores, labels, input path indexes, and inference receipts remain outside the repository. This document adds no public raw data or private path index.

## Two heldout accesses, not an untouched blind test

**T1** was the historical VAD-only access under its original baseline-only lock L1. **T2** is the separately authorized new-root three-arm evaluation under L2. There have been **two heldout accesses** in this experiment history. The T2 receipt field `finalHeldoutEvaluations=1` is scoped to T2; it is not a lifetime access count. Neither this report nor the JSON claims an untouched blind test or one historical common pre-heldout lock.

Before replacing the historical public report, its exact bytes were archived privately as `T1-public-report-9a89fc1ba0edc19de632fb1e2d04b7c7f61350045bafe15cd440f116e0fa3029.json` (SHA-256 is the filename suffix, directory 0700, file 0600). Six original T1 artifacts were fingerprinted and subsequently verified unchanged, including both inference files, invocation, lock, reservation, and scored result. T1 was not rewritten to pretend that an SV strategy was frozen before its access.

- L1 canonical-object digest: `38857a1d763787812a081b077eba9ff8744c59945a02d030e4d4e05efd22cd84`. Its VAD policy was `{"windowSeconds":0.5,"threshold":0,"hysteresis":0,"hangoverSeconds":0}`; it contained no selected SV payload.
- L2 canonical-object digest: `11f2344997a8e5885d8eebaaf481bd1a99ac891dd3f8491d7011b1a23f2a89c9`. Calibration selected `{"windowSeconds":1.5,"threshold":0.3,"hysteresis":0.05,"hangoverSeconds":0.2}`.
- Selection was calibration-only: source-1 calibration; source-3 primary enrollment; source-4 prespecified sensitivity enrollment; source-2 and the grouped B/C heldout sources remain heldout. No heldout result was used to choose parameters, references, or synthetic selections.
- VAD retention parameters remain threshold=0, hysteresis=0, hangover=0 and the same fixed VAD detector. L2 selects a 1.5 s SV window rather than the historical baseline metadata window of 0.5 s. VAD bins are not expanded by this window. The metadata-only availability and return-delay values consequently increase by 1 s; they are offline availability conventions, not measured streaming latency.

### T2 chronological receipt

Wall-clock values below are milliseconds since epoch; model boundary values are nanoseconds since epoch. They are provenance, excluded from the stable metric digest.

| Boundary | Recorded value |
| --- | --- |
| admitted | 1798710562005 |
| calibrationFinishedNs | 1798710588436100062 |
| locked | 1798710589309 |
| heldoutReserved | 1798710589316 |
| heldoutStartedNs | 1798710589400461334 |
| heldoutFinishedNs | 1798710599803958371 |
| scored | 1798710599962 |

The calibration inference completed before L2 was written; L2 and reservation were persisted before the first T2 heldout model call. The checker rederives policy selection, identity matching, clustering, scores, and report from actual private artifacts, and validates that chronology.

Local execution used sherpa-onnx 1.13.8, CPU provider, one inference thread. Calibration processed 3 records (3,668 VAD calls, 2,255 SV calls); T2 heldout processed 13 records (3,794 VAD calls, 567 SV calls). The bounded embedding cache limit was 128 (0 recorded hits in this run). Clustering uses actual 192-dimensional normalized embeddings, per-record greedy cosine centroids (threshold 0.65), then enrollment matching; it is offline diarization, not an overlap detector.

## Approved budget readings

Rates use playback denominators, not independent-source hours. A metric point estimate is not a population guarantee.

| Metric | Approved limit | VAD-all | SV | Diarization |
| --- | --- | --- | --- | --- |
| falseKeepSecondsPerNonTargetActiveMinute | ≤ 0.5 | 42.825278810408825 (fail) | 19.405204460966527 (fail) | 21.933085501858717 (fail) |
| falseKeepEventsPerListeningHour | ≤ 6 | 534.6534653465347 (fail) | 297.029702970297 (fail) | 297.029702970297 (fail) |
| targetDurationRecall | ≥ 0.9 | 0.9934676102340775 (pass) | 0.958628198149157 (pass) | 0.9384866630375618 (pass) |
| targetDurationRecallP0 | ≥ 0.95 | 1 (pass) | 1 (pass) | 1 (pass) |
| targetDurationRecallP3 | ≥ 0.85 | 1 (pass) | 0.8615702479338858 (pass) | 0.7851239669421491 (fail) |
| p95OnsetCutSeconds | ≤ 0.25 | 0 (pass) | 0.06000000000000005 (pass) | 0.08000000000000007 (pass) |
| p95OffsetCutSeconds | ≤ 0.3 | 0 (pass) | 0.2799999999999998 (pass) | 0.3799999999999999 (fail) |
| Severe wrong-person events | individually retained | 18 | 10 | 10 |

Actual heldout listening support is 121.2 s, target-active support 36.74 s, and exclusive non-target-active support 16.14 s. The full frozen corpus contains 7 sources, 6 known source components, and 70.8 source seconds; repeated/synthetic playback does not increase independent support. Enrollment/calibration/heldout record counts are 2/3/13. Natural environment and natural overlap lack evidence and remain unverified, rather than being silently populated by zeros or synthetic examples.

Per-scene natural/synthetic strata, SNR −5/0/5/10 dB, worst source groups, primary/sensitivity results, rejection rate, return events, unknown rate, and severity cases are in the aggregate JSON. CIs are null with the explicit too-few-independent-components reason. Labels are coarse tool-assisted energy/ownership labels, not human frame truth; prior source processing and auxiliary identity distinctness retain their disclosed assumptions. SI-SDRi is null because activity retention is not clean extraction and natural clean stems are absent.

## T1–T2 VAD baseline reconciliation

All retained intervals and numeric metric/support/denominator readings match exactly (delta=0). No nondeterministic metric drift was observed and no parameters were changed to force parity. The only differing numeric fields in the baseline summary are offline availability and return-delay metadata (+1 s), sourced from the calibration-selected window convention described above. Nulls remain null; conventions and units are unchanged. Every numeric leaf is listed below, including array-valued cuts/events/return metadata; event identifiers and severe labels match.

| Numeric field | T1 | T2 | T2 − T1 |
| --- | --- | --- | --- |
| metrics.conventions.mergeGapSeconds | 0.2 | 0.2 | 0 |
| metrics.conventions.quantile.p | 0.95 | 0.95 | 0 |
| metrics.p95OnsetCutSeconds | 0 | 0 | 0 |
| metrics.p95OffsetCutSeconds | 0 | 0 | 0 |
| metrics.targetDurationRecall | 0.9934676102340775 | 0.9934676102340775 | 0 |
| metrics.targetDurationRecallP0 | 1 | 1 | 0 |
| metrics.targetDurationRecallP3 | 1 | 1 | 0 |
| metrics.falseKeepSecondsPerNonTargetActiveMinute | 42.825278810408825 | 42.825278810408825 | 0 |
| metrics.falseKeepEventsPerListeningHour | 534.6534653465347 | 534.6534653465347 | 0 |
| metrics.unknownSeconds | 1.5 | 1.5 | 0 |
| metrics.unknownRate | 0.012376237623762375 | 0.012376237623762375 | 0 |
| metrics.wrongPersonEvents.0.falseKeepSeconds | 1.299999999999999 | 1.299999999999999 | 0 |
| metrics.wrongPersonEvents.1.falseKeepSeconds | 0.3000000000000007 | 0.3000000000000007 | 0 |
| metrics.wrongPersonEvents.2.falseKeepSeconds | 2.4200000000000004 | 2.4200000000000004 | 0 |
| metrics.wrongPersonEvents.3.falseKeepSeconds | 0.15999999999999992 | 0.15999999999999992 | 0 |
| metrics.wrongPersonEvents.4.falseKeepSeconds | 0.020000000000000018 | 0.020000000000000018 | 0 |
| metrics.wrongPersonEvents.5.falseKeepSeconds | 0.15999999999999992 | 0.15999999999999992 | 0 |
| metrics.wrongPersonEvents.6.falseKeepSeconds | 0.020000000000000018 | 0.020000000000000018 | 0 |
| metrics.wrongPersonEvents.7.falseKeepSeconds | 0.15999999999999992 | 0.15999999999999992 | 0 |
| metrics.wrongPersonEvents.8.falseKeepSeconds | 0.020000000000000018 | 0.020000000000000018 | 0 |
| metrics.wrongPersonEvents.9.falseKeepSeconds | 0.15999999999999992 | 0.15999999999999992 | 0 |
| metrics.wrongPersonEvents.10.falseKeepSeconds | 0.020000000000000018 | 0.020000000000000018 | 0 |
| metrics.wrongPersonEvents.11.falseKeepSeconds | 2.56 | 2.56 | 0 |
| metrics.wrongPersonEvents.12.falseKeepSeconds | 0.3800000000000001 | 0.3800000000000001 | 0 |
| metrics.wrongPersonEvents.13.falseKeepSeconds | 1.379999999999999 | 1.379999999999999 | 0 |
| metrics.wrongPersonEvents.14.falseKeepSeconds | 0.34000000000000075 | 0.34000000000000075 | 0 |
| metrics.wrongPersonEvents.15.falseKeepSeconds | 0.5200000000000014 | 0.5200000000000014 | 0 |
| metrics.wrongPersonEvents.16.falseKeepSeconds | 1.299999999999999 | 1.299999999999999 | 0 |
| metrics.wrongPersonEvents.17.falseKeepSeconds | 0.3000000000000007 | 0.3000000000000007 | 0 |
| metrics.counts.onsetCutSamples | 44 | 44 | 0 |
| metrics.counts.offsetCutSamples | 44 | 44 | 0 |
| metrics.counts.falseKeepEvents | 18 | 18 | 0 |
| metrics.counts.wrongPersonEvents | 18 | 18 | 0 |
| metrics.support.listeningSeconds | 121.2 | 121.2 | 0 |
| metrics.support.targetSeconds | 36.74000000000004 | 36.74000000000004 | 0 |
| metrics.support.targetKeptSeconds | 36.50000000000004 | 36.50000000000004 | 0 |
| metrics.support.p0TargetSeconds | 9.019999999999996 | 9.019999999999996 | 0 |
| metrics.support.p0TargetKeptSeconds | 9.019999999999996 | 9.019999999999996 | 0 |
| metrics.support.p3TargetSeconds | 9.679999999999978 | 9.679999999999978 | 0 |
| metrics.support.p3TargetKeptSeconds | 9.679999999999978 | 9.679999999999978 | 0 |
| metrics.support.nonTargetActiveSeconds | 20.059999999999985 | 20.059999999999985 | 0 |
| metrics.support.targetNonTargetOverlapSeconds | 3.9199999999999307 | 3.9199999999999307 | 0 |
| metrics.support.nonTargetExclusiveActiveSeconds | 16.140000000000054 | 16.140000000000054 | 0 |
| metrics.support.keptSeconds | 56.69999999999998 | 56.69999999999998 | 0 |
| metrics.support.falseKeepSeconds | 11.520000000000012 | 11.520000000000012 | 0 |
| metrics.support.unknownSeconds | 1.5 | 1.5 | 0 |
| metrics.denominators.p95OnsetCutSeconds | 44 | 44 | 0 |
| metrics.denominators.p95OffsetCutSeconds | 44 | 44 | 0 |
| metrics.denominators.targetDurationRecall | 36.74000000000004 | 36.74000000000004 | 0 |
| metrics.denominators.targetDurationRecallP0 | 9.019999999999996 | 9.019999999999996 | 0 |
| metrics.denominators.targetDurationRecallP3 | 9.679999999999978 | 9.679999999999978 | 0 |
| metrics.denominators.falseKeepNonTargetActiveMinutes | 0.2690000000000009 | 0.2690000000000009 | 0 |
| metrics.denominators.falseKeepListeningHours | 0.033666666666666664 | 0.033666666666666664 | 0 |
| metrics.denominators.unknownRateSeconds | 121.2 | 121.2 | 0 |
| budgetReadings.0.limit | 0.5 | 0.5 | 0 |
| budgetReadings.0.value | 42.825278810408825 | 42.825278810408825 | 0 |
| budgetReadings.1.limit | 6 | 6 | 0 |
| budgetReadings.1.value | 534.6534653465347 | 534.6534653465347 | 0 |
| budgetReadings.2.limit | 0.9 | 0.9 | 0 |
| budgetReadings.2.value | 0.9934676102340775 | 0.9934676102340775 | 0 |
| budgetReadings.3.limit | 0.95 | 0.95 | 0 |
| budgetReadings.3.value | 1 | 1 | 0 |
| budgetReadings.4.limit | 0.85 | 0.85 | 0 |
| budgetReadings.4.value | 1 | 1 | 0 |
| budgetReadings.5.limit | 0.25 | 0.25 | 0 |
| budgetReadings.5.value | 0 | 0 | 0 |
| budgetReadings.6.limit | 0.3 | 0.3 | 0 |
| budgetReadings.6.value | 0 | 0 | 0 |
| rejectionRate | 0.5321782178217823 | 0.5321782178217823 | 0 |
| returnSupport | 1 | 1 | 0 |
| returnMisses | 0 | 0 | 0 |
| returnDelaySeconds.0 | 0.5 | 1.5 | 1 |
| offlineAvailabilityDelaySeconds | 0.5 | 1.5 | 1 |

## Reproduction and verification

Use the approved spec, frozen manifest, model registry, T2 private root, T1 private root, and SHA-named T1 report archive recorded in the task Evidence. Do not reuse the historical root as a new output root. Do not rerun inference to reproduce the report: use `--rebuild` against the completed T2 cache.

```sh
node tools/experiments/continuous/check-activity-gates.mjs --report evidence/continuous/activity-gate-evaluation.json
node tools/experiments/continuous/run-activity-gates.mjs --profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --manifest "$WESEP_CONTINUOUS_MANIFEST" --models "$WESEP_CONTINUOUS_MODELS" --private-out "$WESEP_PRIVATE_RESULTS" --out evidence/continuous/activity-gate-evaluation.json --rebuild
# Set WESEP_ACTIVITY_COMPLETE=1, WESEP_ACTIVITY_T1_RESULTS and WESEP_ACTIVITY_T1_REPORT
# alongside the four approved input/T2 variables for the real-artifact tests:
node --import tsx --test test/target-activity-gates.test.ts
```

The execution report and cache-only rebuild have the same stable SHA-256: `d6837578cc6668ae0eeb55fba8bb806e9b8fbf7bd0e3d126d111338a6962d532`. Rebuild changes only the explicit execution-mode metadata, does not perform inference or rescore heldout, and leaves all seven frozen T2 artifacts byte-identical. The checker passes both modes.

### Default checker root binding

The checker does not search for private caches. Register the exact complete T2 cache against the exact public report after verifying the seven cached artifact hashes:

```sh
node tools/experiments/continuous/check-activity-gates.mjs --report evidence/continuous/activity-gate-evaluation.json --register-private-root "$WESEP_PRIVATE_RESULTS"
node tools/experiments/continuous/check-activity-gates.mjs --report evidence/continuous/activity-gate-evaluation.json
```

Registration stores the absolute local cache root, report SHA-256, and seven artifact hashes in `~/.local/share/wesep-continuous-private/activity-gate-evidence-root.json` (directory mode 0700, file mode 0600). The locator's parent permissions are rechecked on every read and revocation, not just registration. A custom `--locator` must also remain outside every linked checkout, including destinations reached through directory aliases; an in-checkout destination is rejected before any directory or file is created. It stores no media or cache contents in the repository. The default checker requires that locator, the report bytes, the exact artifact hashes, and the cache permissions to keep matching. The explicit `--private-out` argument and `WESEP_PRIVATE_RESULTS` override the locator for diagnostics and cache-only rebuilds; an invalid explicit root fails without fallback. After moving or intentionally aliasing a cache, register the new secure canonical directory again against the unchanged report; registration rejects symlinked or hard-linked cache files and weak permissions. Revoke the binding with `node tools/experiments/continuous/check-activity-gates.mjs --report evidence/continuous/activity-gate-evaluation.json --revoke-private-root`. A changed report requires an explicit re-registration; the checker never scans neighboring directories or silently adopts another cache.

The `evidence-root-binding` group always runs isolated synthetic locator lifecycle and CLI permission controls without reading private host data. Its separate real-cache integration test runs when a local locator exists; without a locator it is explicitly skipped in ordinary developer/CI runs, never reported as real experiment evidence. `WESEP_ACTIVITY_COMPLETE=1` makes a missing locator a failure. Acceptance on the evidence host requires the real default-root, explicit T2-root, and copied-reader-checkout CLI positives to actually execute with no skips; the focused acceptance run does so without any `WESEP_*` overrides. Invalid argument/environment overrides, including explicitly empty values, are rejected rather than falling back to the valid locator. Empty registration or locator arguments are also errors, not implicit default operations.

The downstream cascade's frozen producer pinned the whole activity checker, including CLI code. Reader-only root binding therefore requires the independently versioned [cascade read-derivation receipt](../../evidence/cascade/activity-root-reader-derivation.json), described in the [cascade reproduction contract](real-cascade-comparison.md#read-only-activity-root-reader-migration). It binds the unchanged original producer and lock bytes to the exact new reader, including the locator helper, without rewriting either experiment's original artifacts or rerunning inference. Missing or stale migration evidence fails closed; it is not a general implementation-drift waiver.

The dedicated real checker positive was first red (`activity-report-incomplete`) against T1, then green against complete T2. Real-artifact semantic negative controls copy the cache into private temporary directories and rebind integrity hashes before attempting lock, time-order, clustering, reference, score, and public-metric mutations. Missing arms, refusal-only reports, missing caches, absent/corrupt rebuild scores, and strategy drift are also rejected. Historical partial-root continuation still refuses without changing any T1 artifact.

The precise CAM++ publisher-model declaration + upstream Apache text + exact conversion identity was admitted under the recorded human evidence standard, with `no-standalone-license-file` retained. It does not assert an independent weight license file exists. Local research only: no redistribution, commercial use, public model release, network inference, production deployment, or public API/npm change.

Full-suite fan-in is the worker driver’s responsibility. Dedicated tests and typecheck do not claim that suite was run in this worker.
