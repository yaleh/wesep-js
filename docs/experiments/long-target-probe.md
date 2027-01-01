# Long-target delivery probe — preflight, NOT a completed evaluation

**本报告不回答重叠/分离问题。** Its only intended model measurements are long-target delivery, loss, and compute. This document currently records **selection/support preflight only**. B0/B2 inference has **not run**. No model-output report has been published, and there are no delivery-rate or compute results to cite.

## Blockers and owner decision

Two independent blockers remain:

1. The task requires owner review of the selected file list **before inference**. That review has not been received. The private selection contains the local filenames, complete SHA-256, duration and longest-run reading for each file. A digest parameter binds a reviewed list; it is not a signature, evidence of consent, or permission for an agent to self-approve.
2. With the specified 20 ms / RMS >=0.01 / gap <=0.5 s convention, the final deterministic list contains **zero continuous runs >=20 s**. All three requested long-run buckets have zero support. The longest observed run is **8.92 s**, despite every selected file lasting >=20 s. Model inference cannot create missing input support.

The runner refuses inference for a missing/mismatched reviewed-list digest, and also for a selection with no >=20 s continuous run. Do not adjust the RMS threshold, join gap, selected files, or bucket definitions to manufacture support. The owner must supply/authorize suitable new material (and review its new list), or explicitly re-author the scientific question. Excluding a file is not approval of a newly backfilled list. Keep the task unfinished pending this decision.

## Deterministic selection reading — 2027-01-01

The literal task rule selects **files**, not unique byte identities: enumerate local PCM16/16 kHz/mono WAVs, retain duration >=20 s, sort by complete-file SHA-256 (path breaks ties), take the maximal prefix that fits <=600 s, and stop before the first overflow. There is no backfilling after that point and no outcome-based selection. Transcript sidecars are never opened. Byte-identical files remain distinct playback entries but do not establish additional source support.

The final list contains **14 files / 584.06 s / 13 unique whole-file byte identities**. Files 005/006 are byte-identical. An earlier exploratory deduplicated list had 15 entries / 590.06 s; it was **not** retained as the task selection because deduplication was not specified. No model was run on either list.

Final private selection complete-file SHA-256:
`59ee2cc93338d685ac8f3404830d1a32e69dd890b2a66d460a0f7c04df4f7d3a`.

Two independent executions of the selection CLI produced byte-identical JSON. A separate Python stdlib `wave` + int16 + integer-sample frame/run implementation re-read all 14 source files, checked every complete-file SHA and duration, and reproduced every longest-run value below. This is cross-implementation preflight verification, not model validation or independent human frame annotation.

| File | Full input SHA-256 | File seconds | Longest run seconds |
| --- | --- | ---: | ---: |
| file-001 | 0166610477a3c300c979b82e1e04861acf23686966ab6462fb93af130b4c2c86 | 58.80 | 8.08 |
| file-002 | 052d10c16802779d29bf427686a9169fe015019401ea9311ab7b43a7abb7e958 | 30.78 | 1.32 |
| file-003 | 09d775b374176509fafa60fce81f4f995ca1083707ed78a4484fa3bb772c45da | 56.52 | 2.38 |
| file-004 | 2ca36e0e0242a3435f748e0064b96e05feaf21e522c29911afe116460d869928 | 59.30 | 1.66 |
| file-005 | 3eb433d3037e9a84ec39cbf1e0e915814cfd46720cc795c435df38d86bfad92e | 59.82 | 8.92 |
| file-006 | 3eb433d3037e9a84ec39cbf1e0e915814cfd46720cc795c435df38d86bfad92e | 59.82 | 8.92 |
| file-007 | 42d34be3085a328619040f9e233835bf7ea377b21e2949ea7318c891046ca11a | 21.38 | 4.54 |
| file-008 | 587de6fb947d82c8a49794e581a5484a7ce42269b6fa39fca997a7333d2d0e47 | 54.88 | 3.56 |
| file-009 | 5e38ceed35e72085cf8cbfb7376bc191c0515c8beb075dbb0e001a0c27f52a02 | 21.90 | 3.92 |
| file-010 | 5f970b6585e3d0e43571dbd87a11b0d6508b3bbb72b2275e3f6282892461cc79 | 36.28 | 7.36 |
| file-011 | 65dc11f4ab648f45c2bc60808ae6be401b12bb710d3daf1f6a8d8ca0b2855960 | 31.38 | 4.44 |
| file-012 | 66880d9f64fd7211a5819d8aaaec6254f73136ceef4a41d1febe935464948904 | 26.56 | 7.24 |
| file-013 | 694cb7a23d5f9b9290b36addcd8b79510272cd0fe5fb7e3b344ac2e0f87c5e0c | 44.38 | 4.50 |
| file-014 | 6d584864643620c16d2a74bcc0e697e3ca7a46a92393b9acf48a73c394526e05 | 22.26 | 1.94 |

| Longest-run bucket | Selected files | B0 / B2 delivery, dropped seconds, duty |
| --- | ---: | --- |
| <20 s (explicitly not long-target support) | 14 | Not run |
| 20–30 s | 0 | No support; not measured |
| 30–45 s | 0 | No support; not measured |
| >=45 s | 0 | No support; not measured |

**Downstream citation rule:** cite this preflight for the *absence of long-run input support*, not as a B0/B2 delivery result. Neither the old pilot's 2.36 s maximum nor these file durations answer a >=20 s continuous-target question. A future `evidence/cascade/long-target-probe.json` becomes the delivery reading source only after an authorized actual run and its checker pass. The task's downstream-use DoD is still unmet; no downstream consumer was rewritten to cite nonexistent results.

## Measurement and implementation contract

- Ownership is **owner-self-reported whole-file target ownership**, not independently verified. **Any other person's speech inside a file is miscounted as target.** No VAD/SV/cluster prediction constructs labels.
- Input frame RMS >=0.01 defines active target samples. Runs join energy-active frames separated by <=8000 samples; equality joins. Leading/trailing silence is not part of a run. Runs are used for longest-run bucketing only. Bridged silence never enlarges `targetSeconds`.
- File-level `targetSeconds` covers all energy-active frames, not only the longest run. `deliveredSeconds` intersects those frames with output frames whose RMS >=0.01. `droppedSeconds=targetSeconds-deliveredSeconds`. A missing target denominator yields `deliveryRate=null`, not 100%.
- This is the historical **RMS kept** convention reconciled in `recall-physical-delivery`, not that report's distinct exact-nonzero physical-delivery column. Tiny nonzero outputs are not automatically counted as delivered here. No intelligibility or verified identity is inferred.
- B0 reuses all-VAD-to-TSE routing; B2 reuses the unchanged existing router. Both use the same input and primary enrollment. Anonymous detector outputs remain private routing inputs only. Baseline enrollment, policy and licensed model context come from the existing admitted baseline; no new fitting or policy selection is performed.
- `tseDuty=routedSamples/fileSamples` is a route-support reading, **not compute time**. `tseContextDuty=contextSamples/fileSamples` additionally records full padded 2 s model workload. Model calls, per-arm wall seconds, shared detector wall seconds and total offline wall seconds are separate fields. First-arm lazy TSE startup is included in its wall time; timings are not an unbiased algorithm speed benchmark.
- All model sessions are local CPU, one thread. The bounded <=600 s input is single-shot, no hosted service, upload, paid API, training, or new weights. Detector/PCM receipts remain private outside every Git worktree. A failed partial run is retained but never published as success.
- Public JSON has a closed recursive schema, allowlisted string content, exact per-file arm coverage, and all four longest-run buckets (empty groups have null rates). Forbidden scope keys, private locators, embeddings and per-frame arrays are rejected. Only source/output hashes, per-file scalars and aggregates are public.
- The checker replays existing routes with recorded model blocks and compares canonical output PCM, then recomputes energy support and metrics from input/output PCM. Coherently decreasing dropped seconds or changing a nonzero partial delivery to 100%, even with all public aggregates updated, is rejected. A missing private receipt fails closed; it never falls back to trusting aggregate arithmetic.
- The old three reports, the reader-map JSON, all 18 files returned by V2 `codeBindings()`, and all 20 reader-map files are byte-preserved. The new probe snapshots the **current** union before/after; it does not rewrite historical pins, reinterpret old evidence, or invent a migration. All implementation is additive in the task's declared new files.

## Commands (selection first; do not infer until the blockers are resolved)

Private paths are supplied locally through variables; never put them in committed files. Selection itself is read-only except for its optional exclusive-create private list output. The final retained private list is named `long-target-selection-v1.json`; the worker task record gives its local locator. Keep it until owner review.

```sh
node tools/experiments/cascade/run-long-target-probe.mjs --select \
  --pool "$WESEP_LONG_TARGET_POOL" --selection "$WESEP_LONG_TARGET_SELECTION"
sha256sum "$WESEP_LONG_TARGET_SELECTION"
```

The list can be reproduced into a **different new** file and compared with `cmp`. Existing lists are never overwritten. If sources change or the owner excludes entries, regenerate and review the entire new list; the old digest is not approval of the new one. With the current list the inference command below intentionally refuses for missing long-run support, **even after** a matching digest is supplied. Do not try to bypass that refusal.

After explicit owner review **and** resolution of the support blocker:

```sh
node --import tsx tools/experiments/cascade/run-long-target-probe.mjs \
  --selection "$WESEP_LONG_TARGET_SELECTION" \
  --reviewed-selection-sha256 "$OWNER_REVIEWED_SELECTION_SHA256" \
  --private-out "$WESEP_LONG_TARGET_PRIVATE" \
  --out evidence/cascade/long-target-probe.json
export WESEP_LONG_TARGET_PRIVATE
node tools/experiments/cascade/check-long-target-probe.mjs \
  --report evidence/cascade/long-target-probe.json
```

The private output directory must be a new, empty, mode-0700 warehouse outside **all** Git worktrees with an existing parent. Files are mode 0600. The public report is exclusive to its canonical path; a prior report is not silently replaced. The standalone checker needs the private warehouse locator via the environment above or `--private-out`; it makes zero model calls.

## Verification status

- Red-first `24b9426`: all five named tests ran and failed for the absent implementation, 0 skips.
- Focused test file covers all five required definitions plus SHA-order/budget/duplicate handling, exact bucket boundaries, invalid and partial-frame inputs, missing review, malformed input/startup, recursive scope/privacy, PCM route replay and both CLI metric-tamper negatives. Synthetic PCM transport fixtures are explicitly test-only and never written to the public evidence path.
- Actual selection: two CLI runs exit 0; byte-identical final lists; all 14 source hashes/durations/run readings independently cross-checked as described above. No source selection or label convention was changed to create long-run support.
- Actual model report/checker and bucket delivery readings: **not evaluated**. No audio output or measured-result JSON was fabricated. AC3–6 and the downstream-use DoD remain unfinished.
- Full-suite execution, integration and fan-in are delegated to the worker-driver; the implementation worker does not run them.
