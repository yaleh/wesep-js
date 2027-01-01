# Long-target delivery probe — measured local CPU run (2027-01-02)

**本报告不回答重叠/分离问题。** Only B0/B2 target delivery, loss and compute are measured. No separation or overlap conclusion is inferred from these readings.

## Result and scope

One new local CPU single-thread run completed on **16 content-unique files / 586.02 s**. The public [machine report](../../evidence/cascade/long-target-probe.json) contains every file/arm reading and exact bindings. Both arms share the frozen admitted baseline enrollment and routing policy; there was no tuning, training, upload, hosted inference, paid API or new weight acquisition.

**本池最多只有 2 个 ≥20 s 连续段样本，"目标连续说 30 s 以上"在这个语料里无法测量。** Longest runs are 28.76 s and 20.36 s. Every bucket includes n; n<3 cannot independently support population inference. No statistical-significance or population-quality claim is made.

B2 delivery in the >=20 s bucket is **0.856041** versus **0.846119** over the shorter-run files, a descriptive difference of **0.009922** (long minus shorter). These small, heterogeneous groups do not establish causality or statistical significance. The old pilot's 2.36 s maximum continuous support must not be extrapolated to this question; these new measurements are the source for long-target delivery. No conclusion about a different task follows.

## Group readings

Duty is routed samples / input samples, not CPU time. Context duty includes full padded 2 s model blocks. Arm wall seconds include lazy model startup in the first arm; shared detector time is separate. Neither is an unbiased speed benchmark or streaming-latency estimate.

| Longest-run bucket | Arm | n | Target s | Delivery rate | Dropped s | Routed duty | Context duty | Model calls | Arm wall s |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| >=20s | B0 | 2 | 54.46 | 0.164524 | 45.5 | 0.796543 | 1.006344 | 46 | 57.564 |
| >=20s | B2 | 2 | 54.46 | 0.856041 | 7.84 | 0.008122 | 0.021877 | 1 | 1.298 |
| 8-12s | B0 | 4 | 90.62 | 0.132863 | 78.58 | 0.732746 | 1.010535 | 94 | 117.982 |
| 8-12s | B2 | 4 | 90.62 | 0.833591 | 15.08 | 0.000454 | 0.01075 | 1 | 1.446 |
| <8s | B0 | 10 | 133.32 | 0.270177 | 97.3 | 0.775797 | 1.011149 | 156 | 192.052 |
| <8s | B2 | 10 | 133.32 | 0.854635 | 19.38 | 0.009231 | 0.051854 | 8 | 10.024 |

Shared detector wall: **75.463 s**. Timed offline phase: **457.512 s**, starting after input/baseline/model admission and ending before final raw replay/publication; admission, post-run verification and documentation time are excluded. Exact non-rounded timings and every group are in JSON.

## Per-file readings

| File | Arm | Bucket | Longest run s | Target s | Delivered s | Dropped s | Delivery rate | Routed duty |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| file-001 | B0 | >=20s | 28.76 | 31.18 | 4.96 | 26.22 | 0.159076 | 0.83823 |
| file-001 | B2 | >=20s | 28.76 | 31.18 | 26.16 | 5.02 | 0.838999 | 0.013806 |
| file-002 | B0 | >=20s | 20.36 | 23.28 | 4 | 19.28 | 0.171821 | 0.736982 |
| file-002 | B2 | >=20s | 20.36 | 23.28 | 20.46 | 2.82 | 0.878866 | 0 |
| file-003 | B0 | 8-12s | 9.86 | 21.02 | 3.74 | 17.28 | 0.177926 | 0.819031 |
| file-003 | B2 | 8-12s | 9.86 | 21.02 | 20.44 | 0.58 | 0.972407 | 0 |
| file-004 | B0 | 8-12s | 8.92 | 20.44 | 1.72 | 18.72 | 0.084149 | 0.720495 |
| file-004 | B2 | 8-12s | 8.92 | 20.44 | 11.58 | 8.86 | 0.566536 | 0.00141 |
| file-005 | B0 | 8-12s | 8.32 | 19.16 | 2.14 | 17.02 | 0.111691 | 0.737636 |
| file-005 | B2 | 8-12s | 8.32 | 19.16 | 16.84 | 2.32 | 0.878914 | 0 |
| file-006 | B0 | 8-12s | 8.08 | 30 | 4.44 | 25.56 | 0.148 | 0.692177 |
| file-006 | B2 | 8-12s | 8.08 | 30 | 26.68 | 3.32 | 0.889333 | 0 |
| file-007 | B0 | <8s | 7.36 | 15.22 | 1.18 | 14.04 | 0.07753 | 0.67806 |
| file-007 | B2 | <8s | 7.36 | 15.22 | 13.06 | 2.16 | 0.858081 | 0 |
| file-008 | B0 | <8s | 7.24 | 14 | 2.18 | 11.82 | 0.155714 | 0.890813 |
| file-008 | B2 | <8s | 7.24 | 14 | 6.28 | 7.72 | 0.448571 | 0.03005 |
| file-009 | B0 | <8s | 6.66 | 8.86 | 2.78 | 6.08 | 0.31377 | 0.727449 |
| file-009 | B2 | <8s | 6.66 | 8.86 | 3.76 | 5.1 | 0.424379 | 0.092886 |
| file-010 | B0 | <8s | 6.5 | 18.72 | 6.2 | 12.52 | 0.331197 | 0.805852 |
| file-010 | B2 | <8s | 6.5 | 18.72 | 18.24 | 0.48 | 0.974359 | 0.003135 |
| file-011 | B0 | <8s | 6.36 | 9.38 | 0.1 | 9.28 | 0.010661 | 0.794702 |
| file-011 | B2 | <8s | 6.36 | 9.38 | 9.36 | 0.02 | 0.997868 | 0 |
| file-012 | B0 | <8s | 5.92 | 11.26 | 5.52 | 5.74 | 0.490231 | 0.847028 |
| file-012 | B2 | <8s | 5.92 | 11.26 | 10.74 | 0.52 | 0.953819 | 0 |
| file-013 | B0 | <8s | 5.24 | 14.62 | 11.18 | 3.44 | 0.764706 | 0.77768 |
| file-013 | B2 | <8s | 5.24 | 14.62 | 14.54 | 0.08 | 0.994528 | 0 |
| file-014 | B0 | <8s | 4.54 | 9.64 | 1.2 | 8.44 | 0.124481 | 0.686623 |
| file-014 | B2 | <8s | 4.54 | 9.64 | 6.84 | 2.8 | 0.709544 | 0 |
| file-015 | B0 | <8s | 4.5 | 15.62 | 4.58 | 11.04 | 0.293214 | 0.718342 |
| file-015 | B2 | <8s | 4.5 | 15.62 | 15.34 | 0.28 | 0.982074 | 0 |
| file-016 | B0 | <8s | 4.44 | 16 | 1.1 | 14.9 | 0.06875 | 0.847036 |
| file-016 | B2 | <8s | 4.44 | 16 | 15.78 | 0.22 | 0.98625 | 0 |

## Input selection and limitations

The owner-provided project-local copy is read-only. Selection enumerates PCM16/16 kHz/mono WAVs with duration >=20 s, deduplicates complete-file SHA-256, sorts by longest continuous energy run descending (SHA breaks ties), includes all >=20 s continuous-run files, and then takes the maximal remaining prefix within <=600 s. It stops at the first overflow, never backfills, never opens transcript sidecars and requires no list approval. The runner and raw checker independently reconstruct the entire bound pool and exact selection; a self-consistent subset cannot silently omit mandatory files. This execution's available pool is the owner's 16 copied selections, not a new blind corpus or a claim to have rediscovered the original 26-content pool.

| File | Full input SHA-256 | File s | Longest run s |
| --- | --- | ---: | ---: |
| file-001 | e0e3a808cec41245e657c5eaac9317333e81d8e21f0008437624784142e595c9 | 53.78 | 28.76 |
| file-002 | e675377100aa0489975f1471b2b80ac7aa4fce44e440d79a81582bcd74fed319 | 37.64 | 20.36 |
| file-003 | d6754f103d9a5242949a2ccf8ca3532f6d5cd49b9ca8bf00000a54e0473be220 | 34.26 | 9.86 |
| file-004 | 3eb433d3037e9a84ec39cbf1e0e915814cfd46720cc795c435df38d86bfad92e | 59.82 | 8.92 |
| file-005 | e75038b5f8965d542da285d1ad45272c3d401be378083491d17f50cf6cc219c6 | 33.16 | 8.32 |
| file-006 | 0166610477a3c300c979b82e1e04861acf23686966ab6462fb93af130b4c2c86 | 58.8 | 8.08 |
| file-007 | 5f970b6585e3d0e43571dbd87a11b0d6508b3bbb72b2275e3f6282892461cc79 | 36.28 | 7.36 |
| file-008 | 66880d9f64fd7211a5819d8aaaec6254f73136ceef4a41d1febe935464948904 | 26.56 | 7.24 |
| file-009 | a917f3e5a7312d1a34a7bf607a42822a0233954950e075677b6b36dc97158971 | 20.62 | 6.66 |
| file-010 | 90ae4ae38cf07c5bc6e1829b1ceff5067e8c1f463ce78e349b99080935d31773 | 43.06 | 6.5 |
| file-011 | aec352b87aa13a0ce8639c60517620e6f9262d018e419a6ebef9877bc13f8d7d | 39.26 | 6.36 |
| file-012 | 9e4653328c244a12c4cbda54266e017334906eda2cc56a369346b41dbb6b138f | 22.88 | 5.92 |
| file-013 | 818a7da585f3df773cc2b2bb040bc769c01484a3947dc6e5d3069f60c53797c5 | 22.76 | 5.24 |
| file-014 | 42d34be3085a328619040f9e233835bf7ea377b21e2949ea7318c891046ca11a | 21.38 | 4.54 |
| file-015 | 694cb7a23d5f9b9290b36addcd8b79510272cd0fe5fb7e3b344ac2e0f87c5e0c | 44.38 | 4.5 |
| file-016 | 65dc11f4ab648f45c2bc60808ae6be401b12bb710d3daf1f6a8d8ca0b2855960 | 31.38 | 4.44 |

- Ownership is owner-self-reported whole-file target ownership, not independently verified. Any other person's speech inside a file is miscounted as target. VAD/SV/clustering never construct labels.
- Input 20 ms RMS >=0.01 defines active target samples; gaps <=8000 samples join runs for length only. Bridged silence does not increase targetSeconds. Leading/trailing silence is excluded.
- Delivered samples intersect input-active frames with output 20 ms RMS >=0.01. droppedSeconds=targetSeconds-deliveredSeconds. Empty denominators yield null, never 100%. This is the historical RMS-kept convention, not exact-nonzero audibility, intelligibility, verified identity or human frame truth.
- Actual required buckets are >=20 s / 8–12 s / <8 s with n=2/4/10. A future (12,20) s run gets an explicit extra bucket only if present, never silently misclassified or discarded; this pool contains none.
- Duplicate fmt/data chunks, data-before-fmt and malformed/trailing RIFF bytes are rejected before inference, so JS measurement and Python inference cannot choose different PCM payloads.
- Valid cached enrollment plus an all-VAD-miss stage accepts svCalls=0 and records actual zero delivery; active-window/call-count contradictions still fail.

## Evidence, privacy and reproducibility

The final owner amendment supersedes the historical external-private-root requirement. The new runner does not call or modify the pinned privateDirectory output guard. Intermediates were reserved exclusively under this task worktree's ignored .quay/long-target-run-measurement-v1/ (directory 0700, files 0600); the target input copy was never written. PCM, embeddings, frame scores and private locators are not committed or published. A used run directory or existing public result is never overwritten.

With the ignored raw receipts present, the checker replays routes with recorded model blocks, compares output PCM and recomputes every metric without model calls. The verification seal below was produced only after that actual replay. After fan-in removes the worktree/private intermediates, the owner-authorized recheck compares the exact public report hash to this seal and checks current implementation/preserved-file hashes. It explicitly returns mode=sealed-report-hashes, rawReplay=false; this is a retained checksum attestation, NOT new raw replay, independent authentication or fresh model measurement. A present/corrupt or explicitly requested private cache never falls back to the seal.

```sh
# Fresh deterministic list; use a new selection filename.
node tools/experiments/cascade/run-long-target-probe.mjs --select --pool "$WESEP_LONG_TARGET_POOL" --selection .quay/long-target-selection-local-v2.json
# Historical one-time inference command; do not repeat a completed run.
node --import tsx tools/experiments/cascade/run-long-target-probe.mjs --selection .quay/long-target-selection-local-v2.json --private-out .quay/long-target-run-measurement-v1 --out evidence/cascade/long-target-probe.json
# Read-only: raw replay while default receipts exist; explicit sealed-hash mode after their removal.
node tools/experiments/cascade/check-long-target-probe.mjs --report evidence/cascade/long-target-probe.json
node --import tsx --test test/long-target-probe.test.ts
node --import tsx --test --test-name-pattern='scope-and-privacy' test/long-target-probe.test.ts
npm run typecheck
```

Public report SHA-256: `6bae6d687856eeb2ff338b47b66ab4bbe04cec33728bff7b82e8300cd6824908`.
Private receipt SHA-256: `080ab3ec0468c1402684fd502a882d0738b4a1e52cb6a8ccb07c2a1f2c2adc9d`.
Selection SHA-256: `7ba8b91377126a061adc2a17e0b2e11ca3d6b9088954f9c4df6afac5cb16b010`.
The seal binds the exact report snapshot replayed, not a later re-read.

<!-- long-target-verified-seal:{"schema":"long-target-verified-seal@1","reportSha256":"6bae6d687856eeb2ff338b47b66ab4bbe04cec33728bff7b82e8300cd6824908","receiptSha256":"080ab3ec0468c1402684fd502a882d0738b4a1e52cb6a8ccb07c2a1f2c2adc9d","selectionSha256":"7ba8b91377126a061adc2a17e0b2e11ca3d6b9088954f9c4df6afac5cb16b010","files":16,"rawReplayVerified":true} -->

## Preserved files and review

The old report/reader-map bytes remain unchanged:

- `evidence/cascade/real-cascade-evaluation.json`: `964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`
- `evidence/cascade/cascade-v2-evaluation.json`: `b52f6f930a692668e394818b6f790f522ee905b01612f48e1f0124ab3cce947f`
- `evidence/cascade/recall-physical-delivery.json`: `dc8a7ea70d91d4bc3b58fb4723b826b1feb3a72d0ac8c10a41327c8018791baa`
- `evidence/cascade/activity-root-reader-derivation.json`: `ed808543b1cc1746fa50b4ac188149c7965df3e7bfc88ccaabfabc62f7dc6e44`

All 25 files in the pinned implementation union also remain byte-identical; no migration was invented. Four review regressions were first observed red, then fixed additively and independently rechecked before inference. Focused tests passed 19/19 with zero skips and typecheck passed before the one-time run. Tests cover both coherent optimistic metric mutations rejected by the raw CLI, full-pool completeness, legitimate zero-SV-call misses, ambiguous WAV rejection, the local private boundary, exclusive publication, seal tampering/missing-seal/corrupt-cache refusal, and snapshot-drift rejection. Synthetic fixtures never replace actual measurements. Historical selection/preflight-only and external-directory blocker statements are superseded by this measured run and the owner's final local-boundary amendment.

Post-run verification: the real report checker exited 0 with files=16 and newInferenceCalls=0. An independent Python stdlib RIFF/PCM/RMS implementation checked all **32 actual file/arm rows**, including complete input/output hashes, longest runs, target/delivered/dropped samples, seconds and rates: **zero numeric mismatches**, zero model calls. On the actual partial-delivery file-001/B0 row, both coherent optimistic mutations (reduced loss and perfect delivery, with all dependent public aggregates rebound) were rejected by the real CLI with exit 1 and `CAUSE=long-target-rederivation`.

A separate read-only reviewer independently reran the actual raw checker (exit 0, files=16, newInferenceCalls=0), computed the same complete report SHA, and co-signed the report's scope, group readings and actual downstream citation. This was verification, not independent model re-inference or integration adjudication.

A fresh `git archive` of committed evidence (with no ignored private intermediates) passed the real checker from a different root: files=16, newInferenceCalls=0, mode=sealed-report-hashes, rawReplay=false. The original task worktree's same command passed full raw replay. Post-commit checks again confirmed all 29 protected files (25 pinned implementation files) unchanged and zero tracked private-run files.

The requested iterative driver commands returned process exit 0 but **not-evaluated**, respectively `no-scoped-command-declared` and `verify-state-missing`; these are not semantic passes. Registry `--check` returned exit 1 on its absent quay-only known-sample carrier; substantive scan reported 0 references / universe 0. This is non-applicable baseline calibration, not a green gate or a newly introduced bare pin.

Downstream citation is carried by [the baseline comparison](real-cascade-comparison.md), which actually consumes the report hash and measured long-target delivery/loss/duty values rather than extrapolating the older short pilot. Full suite, final fan-in and integration belong to the worker-driver, not this implementation worker.
