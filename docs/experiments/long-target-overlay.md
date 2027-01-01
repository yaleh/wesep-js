# Long-target sustained synthetic-overlap probe

## Scope and fixed construction

This is a local, single-thread CPU diagnostic, not a natural-overlap benchmark, a blind evaluation, a training run or a production authorization. `naturalOverlapVerified=false`, `productionGo=false`. No network service, upload, paid API, download or new weights are used. Existing WeSep, Silero, CAM++ and Pyannote identities, enrollment and calibration-selected policies are reused without fitting to these outcomes.

The author's final ruling supersedes the original five-second context requirement:

**eligible ⇔ 最长连续目标段 ≥ 3 s + 2×3 s = 9 s**

The original 16-file / 586.02 s selection is consumed without replacement or expansion. Its report SHA-256 is `6bae6d687856eeb2ff338b47b66ab4bbe04cec33728bff7b82e8300cd6824908`; its exact selection-file SHA-256 is `7ba8b91377126a061adc2a17e0b2e11ca3d6b9088954f9c4df6afac5cb16b010`. Every selection decision is retained in the new report. Eligible targets:

| Target | Longest energy run s | Placement samples, half-open | Left / right clean run context s |
| --- | ---: | --- | --- |
| file-001 | 28.76 | 606400–654400 | 12.88 / 12.88 |
| file-002 | 20.36 | 139840–187840 | 8.68 / 8.68 |
| file-003 | 9.86 | 234720–282720 | 3.43 / 3.43 |

The other thirteen files are excluded mechanically, not by model outcome: file-004=8.92, file-005=8.32, file-006=8.08, file-007=7.36, file-008=7.24, file-009=6.66, file-010=6.50, file-011=6.36, file-012=5.92, file-013=5.24, file-014=4.54, file-015=4.50, file-016=4.44 seconds. Each is below 9 s and cannot contain a 3 s overlay plus 3 s context on each side. No file gets silently shortened, replaced or backfilled.

The earliest longest run is used, with a centered 48,000-sample interference placement. The inherited input-energy definition (20 ms RMS >=0.01 and gap joining <=0.5 s) is unchanged. These are energy runs: bridged pauses are not independently certified speech. Target ownership is the same owner-self-reported whole-file assumption as the source report. Placement labels mark the original target throughout the file and the interferer only inside its exact three-second interval; their intersection is overlap. **No VAD/SV, clustering, margin or segmentation result constructs labels.**

SNR is target/interferer RMS on the exact placement, at −5/0/+5/+10 dB. Mixing uses float32, then PCM16 quantization for the inherited detector input. Clipping is rejected, not silently normalized. Every outside-placement sample is checked bit-exact against the original decoded PCM; realized SNR after quantization must be within ±0.1 dB. There is no splice or timing/shift fitting.

**Three seconds denotes excerpt placement, not independently certified uninterrupted joint speech.** The report separately gives target/interferer 20 ms RMS-active seconds and their joint energy proxy for every record; these diagnostics never replace placement labels. For example, on file-001, scaled Chinese interference RMS-active support is 3/3/3/1.88 s across −5/0/+5/+10 dB, and English is 2.80/2.16/2.24/1.60 s. Amplitude scaling itself affects that proxy. This probe therefore tests sustained source-excerpt overlay, not three seconds of human-verified simultaneously voiced speech.

## Interferer inventory and reuse

Chinese canonical originals are selected before SHA deduplication. The 308 render files do not represent 308 independent clips: each base clip has seven variants. Only `original` renders enter selection; `original_clean` and `av_*` renders are not treated as new source speech even if their byte hashes differ. The 44 unique canonical clips comprise eleven Chinese speakers, four clips per speaker, **16.32 s unique audio per speaker, maximum single-clip duration 4.08 s**. Speaker IDs are 060, 070, 113, 119, 127, 139, 155, 168, 175, 189 and 190; total 179.52 s.

**Four Chinese interferers are actually used**: 060, 070, 113 and 119, each the first canonical >=3 s clip in sorted order, first 3 s only. Each has 16.32 s available unique audio / 4.08 s single-clip ceiling; 3 s unique audio is used. Each chosen excerpt is reused on three targets (three mixtures, nine arm evaluations). The mapping is 060→−5, 070→0, 113→+5, 119→+10 dB. Consequently speaker and SNR are confounded; **do not interpret this grid as an isolated SNR dose response**. No speaker is used on all Chinese records. No concatenation: splice point lists are empty. Per-record `interfererSpeakerId`, full content SHA, source duration and reuse counts are retained in JSON.

The English inventory contains **4115 content-unique sentence clips / 17657.69075 s**. Top-level long parent WAVs are excluded to avoid double counting their sentences. The first four sorted content-unique sentence clips >=3 s are used, with source durations 3.771 / 6.143 / 6.165 / 3.313 s, first 3 s each. Speaker identity is unknown; hashed clip identities are explicitly not claimed to be four speakers. Each excerpt is reused across the same three targets. **语言差异导致偏乐观**: English is a control only, never pooled with the Chinese main arm.

## Routing, accounting and scoring

- **B0**: actual Silero VAD activity into the frozen WeSep extractor, using inherited two-second timeline contexts.
- **B2**: inherited anonymous cosine clustering/enrollment gate and independent Pyannote powerset overlap decoding; predicted target-solo passthrough, predicted target-overlap to WeSep, other mute, bounded unknown discard.
- **B2′ τ=2**: the diagnostic defined in historical commit `54d2106`. On VAD activity, AS-norm cluster margin <2 **or** predicted overlap **or** unknown routes to WeSep; confident target otherwise passes and other mutes. Full separated valid context is re-embedded with CAM++; the frozen calibration-only target-winner policy retains its veto. This is not V2's overlap-masked model input. No threshold is selected from this probe. A context already computed by another arm is shared only when its exact full mixture block is identical; each arm still accounts for all logically required model contexts.

Duty is **validModelSamples / listeningSamples**, before veto; `routedSampleFraction` and zero-padded `paddedContextDuty` are separate. The historical B2′ duty feasibility interval [0.10,0.20] is not relaxed. Offline arm timings may include startup/cache effects and are not unbiased speed benchmarks or streaming latency.

SI-SDRi uses the inherited uncentered least-squares implementation, restricted to the exact GT overlap interval, against the clean target and actual mixture. Zero-energy or unbounded perfect projections are **null with an exclusion reason**, never an artificial finite dB floor. Historical physical overlap delivery counts **mixture-input nonzero** samples whose output is nonzero, matching the inherited input-silence exclusion. A separately named `cleanTargetPhysicalDeliveryRate` excludes clean-target zero samples instead; cancellation can make the two denominators differ, so they are never conflated. Neither establishes target identity or intelligibility. Whole-file `deliveryRate` separately retains the historical RMS-kept proxy and is explicitly amplitude-dependent.

Overlap `wrongPerson` and `severeWrongPerson` are disclosed **clean-stem energy-dominance proxies**, not human identity judgments: solve the two-stem least-squares projection on the whole GT window, mark wrong when the interferer projection energy exceeds target projection energy, severe at >=10×. They cannot establish perceptual wrong-speaker errors. Exclusive-nontarget wrong-person evidence is **null**, because no exclusive non-target interval exists in this design. Attenuation, bypass, mute and wrong-stem controls are tested separately.

## Measured results

**Result: B2 does not restore sustained-overlay delivery in this probe** (`not-restored-in-this-probe`). This is a measured failure on the tested longer contexts, not proof that recording duration can never matter. The recovery diagnostic requires every Chinese B2 cell to have physical overlap delivery >=0.95 and finite SI-SDRi >0; all individual readings remain available below and in the [machine report](../../evidence/cascade/long-target-overlay-probe.json).

For the two genuinely >=20 s continuous target runs separately, Chinese B2 physical overlap delivery is **0.137279** on file-001 (28.76 s run; mean SI-SDRi **−18.659311 dB**, dropped **10.348875 s** across four overlays) and **0.672937** on file-002 (20.36 s run; mean SI-SDRi **−5.348555 dB**, dropped **3.923125 s**). Thus the old failure is **not explained away merely by providing these longer clean contexts**. The third target (9.86 s) also fails to restore delivery. This does not establish a universal duration-invariance mechanism: enrollment, source identity, SNR/speaker confounding and segmentation chunk seams are not controlled by a paired duration intervention.

B2′ τ=2 is not a viable rescue here: Chinese duty **0.767425** and English duty **0.718969** both exceed the unchanged [0.10,0.20] interval. Chinese physical overlap delivery remains **0.521529** with mean SI-SDRi **−8.649670 dB**. English is an optimistic language control, never pooled with Chinese. No strategy or production setting is selected.

All six groups have 12 repeated mixtures but only **three distinct target recordings**; only two targets have >=20 s continuous runs. SI-SDRi is defined on all 72 rows. Wrong/severe counts below are three-second-window dominance proxies, **not adjudicated human wrong-person events**.

| Language | Arm | n | Mean GT-overlap SI-SDRi dB | Physical overlap delivery | Overlap dropped s | Mean whole-file RMS delivery | Wrong / severe proxy windows | Actual-context duty |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| zh | B0 | 12 | -0.887324 | 0.969462 | 1.098937 | 0.178661 | 4 / 0 | 1.000000 |
| zh | B2 | 12 | -11.099684 | 0.480629 | 18.689938 | 0.855042 | 5 / 2 | 0.063654 |
| zh | B2prime | 12 | -8.649670 | 0.521529 | 17.218125 | 0.526448 | 4 / 1 | 0.767425 |
| en | B0 | 12 | 7.340941 | 1.000000 | 0.000000 | 0.176248 | 1 / 0 | 1.000000 |
| en | B2 | 12 | -18.352965 | 0.541295 | 16.504938 | 0.850501 | 9 / 3 | 0.051719 |
| en | B2prime | 12 | -6.592760 | 0.796540 | 7.320812 | 0.631398 | 4 / 2 | 0.718969 |

Measured local phase: **946.140 s**, including **135.816 s** detector time; **512 actual separation calls**, **382 separated-context CAM++ re-verifications**, CPU / one inference thread / ONNX Runtime Node **1.20.1**. Context sharing avoids duplicate identical WeSep calls across arms, but all arm duties count their logically required valid contexts. No additional inference was used to repair publication or recalculate metrics.

Construction: **24 mixtures**, **0 outside-placement sample mismatches**, maximum realized SNR error **0.000394370 dB**.

### zh — all individual rows

| Target | SNR dB | Arm | GT-overlap SI-SDRi dB | Physical delivery | Overlap dropped s | Whole-file RMS delivery | Wrong / severe proxy | Context duty |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- | ---: |
| file-001 | -5 | B0 | 0.206578 | 1.000000 | 0.000000 | 0.181527 | 1 / 0 | 1.000000 |
| file-001 | -5 | B2 | -18.505851 | 0.133358 | 2.599438 | 0.788967 | 1 / 1 | 0.000000 |
| file-001 | -5 | B2prime | -10.954511 | 0.300015 | 2.099563 | 0.649134 | 1 / 0 | 0.776869 |
| file-001 | 0 | B0 | 4.436237 | 1.000000 | 0.000000 | 0.160359 | 0 / 0 | 1.000000 |
| file-001 | 0 | B2 | -17.426058 | 0.071464 | 2.785375 | 0.786402 | 1 / 0 | 0.000000 |
| file-001 | 0 | B2prime | -3.431461 | 0.333319 | 1.999875 | 0.650417 | 0 / 0 | 0.776869 |
| file-001 | 5 | B0 | 1.608950 | 1.000000 | 0.000000 | 0.160359 | 0 / 0 | 1.000000 |
| file-001 | 5 | B2 | -20.501338 | 0.133372 | 2.598313 | 0.757537 | 1 / 0 | 0.074377 |
| file-001 | 5 | B2prime | -30.414558 | 0.177003 | 2.467500 | 0.646568 | 1 / 1 | 0.776869 |
| file-001 | 10 | B0 | -0.301933 | 1.000000 | 0.000000 | 0.159076 | 0 / 0 | 1.000000 |
| file-001 | 10 | B2 | -18.203998 | 0.210956 | 2.365750 | 0.778063 | 0 / 0 | 0.037189 |
| file-001 | 10 | B2prime | -30.359267 | 0.333319 | 1.998875 | 0.645285 | 1 / 0 | 0.814057 |
| file-002 | -5 | B0 | 0.898627 | 1.000000 | 0.000000 | 0.209622 | 1 / 0 | 1.000000 |
| file-002 | -5 | B2 | -7.241213 | 0.313289 | 2.059875 | 0.814433 | 0 / 0 | 0.053135 |
| file-002 | -5 | B2prime | -6.250712 | 0.039567 | 2.880937 | 0.760309 | 0 / 0 | 0.478215 |
| file-002 | 0 | B0 | 1.065554 | 0.933393 | 0.199750 | 0.194158 | 0 / 0 | 1.000000 |
| file-002 | 0 | B2 | -2.945626 | 0.631161 | 1.106125 | 0.876289 | 0 / 0 | 0.053135 |
| file-002 | 0 | B2prime | -10.650761 | 0.700060 | 0.899500 | 0.797251 | 1 / 0 | 0.574920 |
| file-002 | 5 | B0 | -13.308730 | 0.966734 | 0.099750 | 0.162371 | 1 / 0 | 1.000000 |
| file-002 | 5 | B2 | -5.033928 | 0.954457 | 0.136563 | 0.834192 | 0 / 0 | 0.159405 |
| file-002 | 5 | B2prime | -14.159693 | 0.542989 | 1.370375 | 0.732818 | 0 / 0 | 0.584485 |
| file-002 | 10 | B0 | -12.122343 | 0.833382 | 0.499500 | 0.175258 | 0 / 0 | 1.000000 |
| file-002 | 10 | B2 | -6.173453 | 0.792999 | 0.620563 | 0.845361 | 0 / 0 | 0.159405 |
| file-002 | 10 | B2prime | -9.285099 | 0.375662 | 1.871687 | 0.798110 | 0 / 0 | 0.478215 |
| file-003 | -5 | B0 | 1.723748 | 1.000000 | 0.000000 | 0.205519 | 1 / 0 | 1.000000 |
| file-003 | -5 | B2 | -21.593259 | 0.423303 | 1.729875 | 0.941009 | 1 / 1 | 0.058377 |
| file-003 | -5 | B2prime | 6.564605 | 0.556653 | 1.329875 | 0.167460 | 0 / 0 | 1.000000 |
| file-003 | 0 | B0 | 2.761183 | 0.966655 | 0.100000 | 0.181732 | 0 / 0 | 1.000000 |
| file-003 | 0 | B2 | -4.313177 | 0.723277 | 0.829875 | 0.940057 | 1 / 0 | 0.116754 |
| file-003 | 0 | B2prime | 2.761183 | 0.966655 | 0.100000 | 0.159848 | 0 / 0 | 1.000000 |
| file-003 | 5 | B0 | 1.308712 | 1.000000 | 0.000000 | 0.176974 | 0 / 0 | 1.000000 |
| file-003 | 5 | B2 | -12.270495 | 0.723303 | 0.829625 | 0.926736 | 0 / 0 | 0.116754 |
| file-003 | 5 | B2prime | 1.308712 | 1.000000 | 0.000000 | 0.155090 | 0 / 0 | 1.000000 |
| file-003 | 10 | B0 | 1.075526 | 0.933315 | 0.199937 | 0.176974 | 0 / 0 | 1.000000 |
| file-003 | 10 | B2 | 1.012187 | 0.656946 | 1.028563 | 0.971456 | 0 / 0 | 0.000000 |
| file-003 | 10 | B2prime | 1.075526 | 0.933315 | 0.199937 | 0.155090 | 0 / 0 | 1.000000 |

### en — all individual rows

| Target | SNR dB | Arm | GT-overlap SI-SDRi dB | Physical delivery | Overlap dropped s | Whole-file RMS delivery | Wrong / severe proxy | Context duty |
| --- | ---: | --- | ---: | ---: | ---: | ---: | --- | ---: |
| file-001 | -5 | B0 | 3.233174 | 1.000000 | 0.000000 | 0.158435 | 0 / 0 | 1.000000 |
| file-001 | -5 | B2 | -19.240192 | 0.133356 | 2.599500 | 0.781270 | 1 / 1 | 0.000000 |
| file-001 | -5 | B2prime | 3.186341 | 0.780651 | 0.657937 | 0.653624 | 0 / 0 | 0.776869 |
| file-001 | 0 | B0 | 4.762177 | 1.000000 | 0.000000 | 0.159718 | 0 / 0 | 1.000000 |
| file-001 | 0 | B2 | -44.412359 | 0.033346 | 2.898875 | 0.778063 | 1 / 1 | 0.000000 |
| file-001 | 0 | B2prime | -1.296255 | 0.706557 | 0.880000 | 0.644644 | 0 / 0 | 0.776869 |
| file-001 | 5 | B0 | 6.810103 | 1.000000 | 0.000000 | 0.159718 | 0 / 0 | 1.000000 |
| file-001 | 5 | B2 | -20.467219 | 0.133347 | 2.598875 | 0.778063 | 1 / 0 | 0.037189 |
| file-001 | 5 | B2prime | 4.392701 | 0.646373 | 1.060437 | 0.647210 | 0 / 0 | 0.814057 |
| file-001 | 10 | B0 | 5.114846 | 1.000000 | 0.000000 | 0.160359 | 0 / 0 | 1.000000 |
| file-001 | 10 | B2 | -24.448089 | 0.133349 | 2.598438 | 0.765876 | 0 / 0 | 0.037189 |
| file-001 | 10 | B2prime | -1.999250 | 0.658134 | 1.025000 | 0.627967 | 0 / 0 | 0.814057 |
| file-002 | -5 | B0 | -1.626845 | 1.000000 | 0.000000 | 0.192440 | 1 / 0 | 1.000000 |
| file-002 | -5 | B2 | -15.874385 | 0.479918 | 1.559562 | 0.831615 | 1 / 1 | 0.053135 |
| file-002 | -5 | B2prime | -20.002895 | 0.459680 | 1.620250 | 0.758591 | 1 / 1 | 0.521785 |
| file-002 | 0 | B0 | 11.962574 | 1.000000 | 0.000000 | 0.185567 | 0 / 0 | 1.000000 |
| file-002 | 0 | B2 | -9.904136 | 0.643566 | 1.068188 | 0.869416 | 1 / 0 | 0.053135 |
| file-002 | 0 | B2prime | -12.938622 | 0.911449 | 0.265375 | 0.816151 | 1 / 1 | 0.521785 |
| file-002 | 5 | B0 | 9.706922 | 1.000000 | 0.000000 | 0.187285 | 0 / 0 | 1.000000 |
| file-002 | 5 | B2 | -15.098910 | 0.948826 | 0.153375 | 0.854811 | 1 / 0 | 0.053135 |
| file-002 | 5 | B2prime | -19.428706 | 0.971869 | 0.084312 | 0.815292 | 1 / 0 | 0.371945 |
| file-002 | 10 | B0 | 6.679275 | 1.000000 | 0.000000 | 0.186426 | 0 / 0 | 1.000000 |
| file-002 | 10 | B2 | -18.031200 | 0.976955 | 0.069062 | 0.851375 | 0 / 0 | 0.159405 |
| file-002 | 10 | B2prime | -18.958106 | 1.000000 | 0.000000 | 0.817869 | 0 / 0 | 0.425080 |
| file-003 | -5 | B0 | 9.739233 | 1.000000 | 0.000000 | 0.187441 | 0 / 0 | 1.000000 |
| file-003 | -5 | B2 | -6.928642 | 0.656658 | 1.029813 | 0.874405 | 1 / 0 | 0.116754 |
| file-003 | -5 | B2prime | -6.928642 | 0.656658 | 1.029813 | 0.700285 | 1 / 0 | 0.766492 |
| file-003 | 0 | B0 | 10.825433 | 1.000000 | 0.000000 | 0.180780 | 0 / 0 | 1.000000 |
| file-003 | 0 | B2 | -8.753631 | 0.800013 | 0.599812 | 0.942912 | 1 / 0 | 0.058377 |
| file-003 | 0 | B2prime | 7.416520 | 0.918167 | 0.245438 | 0.165557 | 0 / 0 | 1.000000 |
| file-003 | 5 | B0 | 11.621043 | 1.000000 | 0.000000 | 0.178877 | 0 / 0 | 1.000000 |
| file-003 | 5 | B2 | -9.808201 | 0.756647 | 0.729875 | 0.931494 | 0 / 0 | 0.058377 |
| file-003 | 5 | B2prime | 11.020929 | 0.902892 | 0.291250 | 0.156993 | 0 / 0 | 1.000000 |
| file-003 | 10 | B0 | 9.263355 | 1.000000 | 0.000000 | 0.177926 | 0 / 0 | 1.000000 |
| file-003 | 10 | B2 | -27.268617 | 0.800063 | 0.599562 | 0.946717 | 1 / 0 | 0.058377 |
| file-003 | 10 | B2prime | -23.577139 | 0.946311 | 0.161000 | 0.772598 | 0 / 0 | 0.766492 |

Public full-file report SHA-256: `7a45bc46372c156667dc8ce4c343b44620e37fce200fd68c64951c1fa7e327d6`.

<!-- overlay-report-sha256:7a45bc46372c156667dc8ce4c343b44620e37fce200fd68c64951c1fa7e327d6 -->

## Verification and durability

The constructor and raw checker independently verify exact placement, out-of-placement sample equality and post-quantization SNR. The raw checker regenerates routes from recorded real predictions, replays every saved separated block and frozen veto, compares output PCM, and recomputes all metrics and zh/en groups with zero new inference calls. A corrupted present cache fails closed; it never falls back to a public seal.

After worktree cleanup, the default checker can only compare an independently recorded exact public-report SHA in this document and current implementation/protected-file hashes. That mode explicitly returns `rawReplay=false, mode=sealed-report-hashes`: retained checksum attestation, **not** fresh raw verification or independent model authentication. It does not claim private audio survived cleanup. An explicit missing cache is an error, not permission to downgrade verification. Raw media, embeddings, frame scores and absolute private locators remain ignored and are never committed.

Commands (run from the task worktree; private locations are supplied through environment variables, not published):

```sh
node tools/experiments/cascade/run-long-target-overlay.mjs --inventory --zh "$OVERLAY_ZH_POOL" --en "$OVERLAY_EN_POOL"
node tools/experiments/cascade/run-long-target-overlay.mjs --construct --selection "$LONG_TARGET_SELECTION" --zh "$OVERLAY_ZH_POOL" --en "$OVERLAY_EN_POOL"
# One-time inference only; an exclusive reservation prevents accidental repetition.
node --import tsx tools/experiments/cascade/run-long-target-overlay.mjs --run
# Explicit real-run recovery after the final execution checkpoint exists; validates all outputs, never repeats models.
node tools/experiments/cascade/run-long-target-overlay.mjs --run --resume
# Rebuild/recover publication from completed receipts; accepts an identical existing report, refuses a differing one.
node tools/experiments/cascade/run-long-target-overlay.mjs --rebuild
# Read-only replay/recalculation, never model inference:
node tools/experiments/cascade/check-long-target-overlay-probe.mjs --report evidence/cascade/long-target-overlay-probe.json
node --import tsx --test test/long-target-overlay.test.ts
node --import tsx --test --test-name-pattern='scope-and-privacy' test/long-target-overlay.test.ts
npm run typecheck
```

Implementation is additive in the task's three new modules and new tests; all pinned producer/reader files and the four protected reports are preserved byte-for-byte. The initial red test run failed because the new module did not exist. The first attempted run stopped in admission before any new inference because an inherited canonical JSON digest was initially mistaken for a file SHA; the failed preflight reservation is retained privately. It did not produce or overwrite model outputs.

The admitted model run completed all 24 mixtures / 72 arm outputs and wrote its final execution receipt, then its publication wrapper exited 13 because a top-level await held a dynamic runner/checker import cycle open. The CLI wrapper was corrected and publication rebuilt from retained outputs, **without another model run**. Exact original producer source snapshots and hashes remain bound separately from the current reader.

Independent review identified five issues: three inherited helpers missing from additive dependency pins; repeated rebuild incorrectly hitting exclusive-publication EEXIST; a clean-target denominator being mislabeled as historical physical delivery; tests demanding a real wrong-person failure; and recursion losing its recursive flag. These are corrected additively, with cancellation and nested-inventory regressions observed red before fixes. Original producer/reader maps are not modified: a new dependency-binding map pins the three previously omitted helpers. The public-result startup guard also refuses accidental re-inference before model admission. Metric corrections use the same saved PCM, predictions and blocks; no threshold or model was refit.

Final verification: the complete focused file passed **15/15**, zero skips, including completed-run recovery and invalid-resume-mode tests; the named `scope-and-privacy` run passed **1/1**; TypeScript typecheck exited 0. The actual CLI rejected all three coherently rehashed mutations (inflated SI-SDRi, wrong-person zeroing with rebound groups, and merged zh/en groups). Raw replay passed for all 72 rows with zero new inference calls, and repeating `--rebuild` accepted byte-identical publication. A separate Python stdlib RIFF/PCM/math implementation recomputed all 72 actual output rows, physical and clean-target denominators, SI-SDRi and dominance proxies: **zero numeric mismatches**, zero new inference calls. A separate read-only reviewer reran the real raw checker once on the pre-resume snapshot, confirmed that snapshot's full report SHA and group readings, and verified all five review fixes. Every analytical field of the final envelope was subsequently compared unchanged; the reviewer separately checked the narrow resume code delta without executing another raw check. This is not independent model re-inference or final integration adjudication.

A clean indexed export with no ignored private receipts also passed from another root in explicit sealed-report mode (`rawReplay=false`). In that isolated copy, independently changing each of the three additionally pinned helpers caused exit 1 / `CAUSE=overlay-additive-dependencies`; restoring all three returned sealed mode to exit 0. Protected reports and all historical pinned implementation files remained unchanged.

Requested driver verification returned process exit 0 but **not-evaluated**: `verify-run=no-scoped-command-declared`, `verify-rerun=verify-state-missing`. These are not semantic passes. Registry `--check` returned exit 1 because this non-quay repository lacks the scanner's quay-only known-sample carrier; final committed-tree substantive scan found 0 bare references in 40 carriers / script universe 0. It is an inapplicable baseline calibration, not a passed registry gate. Full suite, final integration, task-status transition and fan-in remain the worker-driver's responsibility.


Completed-run recovery verification: `node tools/experiments/cascade/run-long-target-overlay.mjs --run --resume` exited **0**, mode=`resumed-completed-real-run`, records=72, newInferenceCalls=0. This is an explicit continuation of the actual completed measurement, not a replacement synthetic run. It requires the final execution checkpoint and fully validates every retained output before success; a missing checkpoint does not trigger new inference. The earlier verified report snapshot (`24eb8e2ff580eb984031f9c95236263d95e6f2fd2f551c8cf0bd02d56a487363`) remains archived privately. Comparing snapshots proved every analytical field, prediction/output binding, group, selection and execution counter unchanged; only the current runner implementation binding and enclosing content hash changed. The initial exit-13 history is retained, not relabeled successful. In a fresh isolated export, missing completion checkpoints and completion-JSON stubs with missing receipts both returned exit 1, created zero model-output files and invoked no inference. A present corrupt cache also failed instead of falling back to the seal; removing the isolated stub restored sealed verification to exit 0.
