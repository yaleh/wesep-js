# Long-target delivery probe — amended support preflight, NOT model results

**本报告不回答重叠/分离问题。** This probe only measures target delivery, loss and compute. **B0/B2 inference has not run**, no measured-result JSON has been published, and there are no model delivery-rate or compute readings to cite.

## Current contract and blocker

The 2027-01-01 task amendment replaces SHA-ordered selection with content deduplication and longest-continuous-run ranking. **There is no manual list-approval gate.** The historical 14-file / 584.06 s selection and its zero-long-support conclusion are superseded; they do not describe the amended selection.

The amended list has real >=20 s support. Execution remains blocked by a **filesystem authorization conflict** and four unresolved issues recorded by the prior independent review, not missing long-run support or missing list approval:

- The existing shared `privateDirectory()` guard requires detector receipts, model blocks and output PCM to be outside **every** Git worktree. This guard is in a pinned file and remains unchanged.
- This worker session permits file writes only under its task worktree. The attempted real-run command supplied such a destination and exited 1 before admission or model inference. Its exact local cause was `activity-private-output-in-repo` (the CLI sanitizes this to `CAUSE=long-target-input-or-runtime`).
- The author has since supplied an exact external private output root as a task parameter. On 2027-01-02, read-only inspection confirmed it exists, is a real directory rather than a symlink, has mode 0700 and is OS-writable. **No write was attempted and no OS permission error is claimed.** The current direct worker invocation still forbids file writes outside its worktree; that restriction must be reconciled explicitly with the task parameter before execution.
- Do not disable the guard, create path aliases, put private PCM into Git, or silently write outside the authorized boundary. An updated worker instruction allowing the already-designated private root is needed, not another path or renewed approval of the selected list.

The prior independent review recorded four issues: the unrepresented 12–20 s continuous-run interval, rejection of an all-VAD-miss stage with zero SV calls, ambiguous WAVs with duplicate data chunks, and acceptance of a self-consistent selection subset that omits mandatory long support. These remain unresolved; this continuation did not change implementation or claim a new independent review. Resolve or obtain the required contract clarification for all four before real inference. Green focused tests alone do not establish those issues fixed.

No actual report, model outputs, or optimistic synthetic substitute is published. The real-run ACs and downstream-use DoD remain unfinished.

## Reproducible amended selection — 2027-01-01

Enumerate local PCM16 / 16 kHz / mono WAVs, retain file duration >=20 s, deduplicate complete-file SHA-256, sort by longest continuous energy run descending (SHA breaks equal-run ties), include all >=20 s continuous-run files, then take the remaining maximal prefix within <=600 s. Stop at the first overflow; do not backfill. Transcript sidecars are never opened. Selection reads no VAD, speaker-verification or clustering prediction.

Two executions produced byte-identical private lists: **16 distinct content identities / 586.02 s**. Private-list SHA-256:

`2a325a27f8055eb07521dbc2ec402090274f077e2cea701349777ed3a6ae5636`

An independent Python stdlib `wave` / int16 / integer-sample implementation re-read all 16 source files, checked each whole-file SHA and duration, and reproduced every longest-run value. This verifies input support, not model quality or human frame labels. The actual bucket counts are **2 / 4 / 10**, not the amendment's approximate 2 / 3 / 11; thresholds and ordering were not changed to force agreement with that estimate.

| File | Complete input SHA-256 | File seconds | Longest run seconds |
| --- | --- | ---: | ---: |
| file-001 | e0e3a808cec41245e657c5eaac9317333e81d8e21f0008437624784142e595c9 | 53.78 | 28.76 |
| file-002 | e675377100aa0489975f1471b2b80ac7aa4fce44e440d79a81582bcd74fed319 | 37.64 | 20.36 |
| file-003 | d6754f103d9a5242949a2ccf8ca3532f6d5cd49b9ca8bf00000a54e0473be220 | 34.26 | 9.86 |
| file-004 | 3eb433d3037e9a84ec39cbf1e0e915814cfd46720cc795c435df38d86bfad92e | 59.82 | 8.92 |
| file-005 | e75038b5f8965d542da285d1ad45272c3d401be378083491d17f50cf6cc219c6 | 33.16 | 8.32 |
| file-006 | 0166610477a3c300c979b82e1e04861acf23686966ab6462fb93af130b4c2c86 | 58.80 | 8.08 |
| file-007 | 5f970b6585e3d0e43571dbd87a11b0d6508b3bbb72b2275e3f6282892461cc79 | 36.28 | 7.36 |
| file-008 | 66880d9f64fd7211a5819d8aaaec6254f73136ceef4a41d1febe935464948904 | 26.56 | 7.24 |
| file-009 | a917f3e5a7312d1a34a7bf607a42822a0233954950e075677b6b36dc97158971 | 20.62 | 6.66 |
| file-010 | 90ae4ae38cf07c5bc6e1829b1ceff5067e8c1f463ce78e349b99080935d31773 | 43.06 | 6.50 |
| file-011 | aec352b87aa13a0ce8639c60517620e6f9262d018e419a6ebef9877bc13f8d7d | 39.26 | 6.36 |
| file-012 | 9e4653328c244a12c4cbda54266e017334906eda2cc56a369346b41dbb6b138f | 22.88 | 5.92 |
| file-013 | 818a7da585f3df773cc2b2bb040bc769c01484a3947dc6e5d3069f60c53797c5 | 22.76 | 5.24 |
| file-014 | 42d34be3085a328619040f9e233835bf7ea377b21e2949ea7318c891046ca11a | 21.38 | 4.54 |
| file-015 | 694cb7a23d5f9b9290b36addcd8b79510272cd0fe5fb7e3b344ac2e0f87c5e0c | 44.38 | 4.50 |
| file-016 | 65dc11f4ab648f45c2bc60808ae6be401b12bb710d3daf1f6a8d8ca0b2855960 | 31.38 | 4.44 |

| Longest-run bucket | n | B0 / B2 delivery, dropped seconds, duty |
| --- | ---: | --- |
| >=20 s | 2 | Not run |
| 8–12 s | 4 | Not run |
| <8 s | 10 | Not run |

**本池最多只有 2 个 ≥20 s 连续段样本，"目标连续说 30 s 以上"在这个语料里无法测量。** Every report group carries `n`; a bucket with n<3 cannot independently support population inference. All readings remain descriptive, not population estimates.

## Measurement and implementation contract

- Ownership is **owner-self-reported whole-file target ownership**, not independently verified. **Any other person's speech inside a file is miscounted as target.** Detector outputs never construct the labels.
- Input 20 ms RMS >=0.01 defines active target samples. Runs join active frames separated by <=8000 samples (equality joins); leading/trailing silence is excluded. Bridged gaps affect run length only, never `targetSeconds`.
- File-level `targetSeconds` covers all energy-active frames. `deliveredSeconds` intersects these with output frames whose RMS >=0.01; `droppedSeconds=targetSeconds-deliveredSeconds`. An empty denominator yields `deliveryRate=null`, not 100%. This is the historical **RMS kept** convention, not exact-nonzero physical delivery, intelligibility or verified identity.
- B0 and B2 reuse existing exported routing/inference primitives without edits. The detector manifest retains the existing enrollment entries. The checker binds enrollment vectors and policy to the existing baseline report and its hashed activity receipt, and validates input/model/runtime identities. These detector inputs remain private and never become public scope fields.
- `tseDuty=routedSamples/fileSamples` is routing support, **not compute time**. `tseContextDuty` counts padded 2 s blocks separately. Model calls, arm wall seconds, shared detector wall seconds and total offline wall seconds are distinct. Lazy startup is included in the first arm; timings are not an unbiased speed benchmark or streaming latency.
- Inference is local CPU, one thread, <=600 s input, one new run: no upload, hosted service, paid API, training or new weights. Private receipts require a durable external warehouse; interrupted execution is not published as success.
- Public JSON has a closed recursive schema and exact per-file/arm coverage. It rejects private locators, embeddings, per-frame arrays and forbidden scope keys. All three amended buckets carry n and null rates when empty; an unexpected 12–20 s run fails closed rather than being silently assigned to a false bucket.
- The checker replays routes with recorded model blocks, compares output PCM and recomputes every metric. Both coherent optimistic metric mutations fail even after public aggregates are updated. It makes zero model calls and never repairs evidence.
- Publication uses exclusive linking, not overwriting rename; a concurrently created destination cannot be replaced.
- The old reports, reader-map artifact, V2 `codeBindings()` files and reader-map files remain byte-preserved. Implementation is confined to the task's additive files; no migration is invented.

## Commands

Private locators are supplied through local variables, never committed. Selection needs no human approval step. Use a **new** private-list filename; existing selections are never overwritten.

```sh
node tools/experiments/cascade/run-long-target-probe.mjs --select \
  --pool "$WESEP_LONG_TARGET_POOL" --selection "$WESEP_LONG_TARGET_SELECTION"
sha256sum "$WESEP_LONG_TARGET_SELECTION"
```

After the filesystem authorization conflict is resolved, supply a new empty private output directory, mode 0700, outside all Git worktrees, with an existing parent:

```sh
node --import tsx tools/experiments/cascade/run-long-target-probe.mjs \
  --selection "$WESEP_LONG_TARGET_SELECTION" \
  --private-out "$WESEP_LONG_TARGET_PRIVATE" \
  --out evidence/cascade/long-target-probe.json
export WESEP_LONG_TARGET_PRIVATE
node tools/experiments/cascade/check-long-target-probe.mjs \
  --report evidence/cascade/long-target-probe.json
```

Do not run this into a worktree-private warehouse or write outside a session's authorized boundary. A preexisting canonical result is never replaced. The standalone checker accepts `--private-out` or the environment locator and needs the durable private receipts after integration, too.

## Verification and downstream citation

- Prior red-first commit `24b9426`: all five named definition tests failed for the absent implementation, zero skips; the earlier implementation is retained, not redone.
- Focused `node --import tsx --test test/long-target-probe.test.ts`: **13 passed / 0 failed / 0 skipped**, exit 0. Tests exercise amended selection, all five measurement definitions, malformed input/startup, live model failure, provenance mutations, exclusive publication, route replay, both CLI metric-tamper negatives and recursive scope/privacy. Synthetic PCM fixtures are test-only, never published as real results.
- `npm run typecheck`: exit 0. The focused `scope-and-privacy` pattern: **1 passed / 0 failed / 0 skipped**, exit 0. Complete-byte comparisons against develop confirmed **29 preserved files**, including the **25-file pinned implementation union**, unchanged.
- Amended selection ran twice with byte-identical output. Independent stdlib recomputation matched all selected inputs and separately reconstructed the complete-pool selection: **26 eligible unique contents**, **2 mandatory long-run files**, no >=30 s run, exactly the same selected SHA sequence and budget.
- Actual model report/checker: **not evaluated successfully**. The real-run invocation exited 1 before model inference because of the directory boundary. There are no B0/B2 delivery measurements to cite.
- Downstream readers must not extrapolate the old pilot's 2.36 s maximum to a >=20 s continuous-target question. They may cite this document for **input support only**. A future `evidence/cascade/long-target-probe.json` becomes the delivery source only after an authorized real run and checker pass. Actual downstream use of those results is still unmet.
- 2027-01-02 continuation re-ran the focused tests (13 passed / 0 failed / 0 skipped), typecheck (exit 0), privacy pattern (1 passed / 0 failed / 0 skipped), and byte comparisons (29 preserved files including 25 pinned implementation files, zero changes). The actual report checker still exited 1 with `CAUSE=long-target-input`; no real report exists. A read-only directory-guard call independently reproduced `activity-private-output-in-repo` without creating any output.
- Both iterative driver checks exited 0 but were **not evaluated**: `no-scoped-command-declared` and `verify-state-missing`. The registry scanner exited 1 on its absent quay-only known-sample carrier, also absent from develop; this is a non-applicable baseline calibration problem, not a passing scan. Touches precheck passed. None of these readings closes the real-run ACs.
- Full suite, fan-in and final integration are delegated to the worker-driver; the implementation worker does not run them or mark this task done.
