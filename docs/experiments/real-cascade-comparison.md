# Real speaker/overlap-driven WeSep cascade — frozen exploratory pilot

## Scope and interpretation

This is the `wesep-baseline` phase of `gap-real-diarization-tse-cascade`. Its required arms fix the same admitted WeSep checkpoint: **B0** sends all real Silero VAD speech to WeSep; **B1** sends real CAM++ enrollment-matched SV activity to WeSep; **B2** performs anonymous greedy embedding clustering, enrollment target matching, and independent Pyannote seven-class powerset overlap prediction. B2 passes predicted target-solo samples unchanged, sends predicted target-overlap samples to WeSep, mutes other samples, and rejects unknowns with a finite bound. Corpus labels are used only for evaluation, never overlap routing.

Candidate phase 2 is **`not_run`, non-gating**. This runner does not read a candidate report or candidate selection lock. Missing Laura/USEF/REAL/MTSE results cannot block this phase and are not presented as tested candidates. The prior oracle-routing experiment is an upper-bound comparison only, not a detector or replacement for this experiment's predictions.

The canonical report is [real-cascade-evaluation.json](../../evidence/cascade/real-cascade-evaluation.json). Only sanitized aggregates, pseudonymous source-group hashes, model/code identity and output hashes are public. Canonical float WAVs, gain-adjusted PCM16 listening copies, full predictions/logits, embeddings, per-sample routing, context outputs, invocation/chronology, and the listening index remain in the task's private run directory (0700; files 0600). Listening copies are never scored. Output audibility is mechanically checked by decoding canonical and listening files, not represented as human listening confirmation.

## Approval, selection, and exposure

The fixed approved pilot spec SHA is `41e0aa1dbc3300b0d3ef0a32899969b6ea645a8ca5bb47a7fd5367db1fdb9be0`; contract SHA is `afb48e189155034cb525555446d0c621d89c7c90f1e283f31d1a6d9aada6d9d4`. Source 1 remains calibration, source 2 and grouped B/C heldout remain fixed heldout, source 3 is primary enrollment, and source 4 is the prespecified sensitivity reference. Sensitivity uses source 3 plus source 4, never a heldout-selected best reference.

The activity-gate experiment's complete T2 policy and actual real VAD/SV predictions are reused and independently admitted by its existing checker. Its 1.5 s window / threshold 0.3 / hysteresis 0.05 / hangover 0.2 s policy was calibration-selected upstream. This task does not rerun SV inference, relabel identities, re-audit the media pool, or pretend the exposed heldout is a new blind test. Calibration has no interferer/overlap support: overlap decoding is an a-priori model-native argmax convention, not a tuned discriminant. New calibration segmentation and cascade outputs precede a durable route lock; one reservation then precedes this phase's new heldout overlap/cascade access. Cache rebuild never performs model inference or another heldout scoring pass.

## Detector and model provenance

- **WeSep:** ONNX SHA `257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`, upstream source revision `4c899c49c300a83f9cfd0d06a4acde7894abae0c`. The existing package metadata, sums, LICENSE and THIRD_PARTY_NOTICES are verified. The existing owner risk-acceptance signoff is reused; an exact-checkpoint redistribution license is **not** newly asserted. No model weights are committed or redistributed.
- **VAD:** Silero local ONNX SHA `1a153a22f4509e292a94e67d6f9b85e8deb25b4988682b7e174c65279d8788e3`; upstream weight-license text MIT SHA `2e63e9a38b6e8fc0c7bc37ce174caca1862870856c6daf5697cfb785e925520b`.
- **SV / clustering:** Chinese/English CAM++ SHA `aa3cfc16963a10586a9393f5035d6d6b57e98d358b347f80c2a30bf4f00ceba2`. Greedy anonymous normalized-embedding cosine centroids use the existing 0.65 cluster threshold, then enrollment matching. The approved publisher declaration + upstream Apache-2.0 text + exact conversion evidence is reused, retaining **`no-standalone-license-file`** rather than inventing a standalone weight grant. Runtime Apache-2.0 is not substituted for weight evidence.
- **Independent overlap:** official [sherpa-onnx converted Pyannote segmentation 3.0 archive](https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2), archive SHA `24615ee884c897d9d2ba09bb4d30da6bb1b15e685065962db5b02e76e4996488`, float ONNX SHA `220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079`. The archive includes the upstream CNRS MIT LICENSE SHA `14d7016ad68e7394d6e6b78d96cc2ae431c905287b89674cfdf021e79e62b8ba` and conversion source SHA `21df426fc6ca2ad54b5c9e114729990e0a669d602ea4e052f38287f99d32c0b0`. Its metadata identifies [pyannote/segmentation-3.0](https://huggingface.co/pyannote/segmentation-3.0), 16 kHz / 160000-sample windows, 991-sample receptive field, 270-sample frame shift, seven classes. Classes 0 / 1–3 / 4–6 mean silence / one speaker / two speakers. The model's actual seven-way log probabilities are preserved privately; neither a scalar SV threshold nor GT intervals impersonates overlap.

The public GitHub release-list API returned HTTP 403; the documented official release asset was fetched successfully without credentials or private request content. Downloads were extracted in their own directory, never executed from that directory; inference uses the existing installed interpreter with Python `-I`, inline code in the repository-owned adapter, CPU provider and one intra/inter-op thread. There were no audio uploads, paid services, new media acquisition, cloud runtimes, training, or production/npm/API changes.

## Sample and delay conventions

All source/canonical outputs are mono 16 kHz on the original sample axis, with exactly the original frame count. Segmentation uses nonoverlapping 10 s chunks and recorded seven-way native frames; nearest receptive-field centers determine support. Unobserved chunk edges are **unknown**, not silently assigned solo labels. TSE uses fixed timeline-aligned 2 s contexts, zero-pads only the final block, and trims only that declared padding. It never concatenates speech, loops audio, optimizes cross-correlation, fits GT alignment, or falls back to the mixture after failure. The checker reconstructs every output sample from recorded TSE contexts, exact input pass-through or mute/reject; legal solo/noOp is not an inference failure.

`delaySamples=0` denotes output coordinate preservation, **not** zero real-time latency. The declared contexts are 10 s segmentation / 1.5 s speaker windows / 2 s TSE blocks. Full pipeline compute/streaming latency is not measured and remains null. TSE duty is valid timeline samples in actually processed context blocks divided by listening samples; right-padded context seconds and routed sample fractions are separately retained. Detector unknowns are separately reported; the approved coarse-label unknown metric is not rewritten as detector truth.

## Results and verification

**Real experiment: complete. Primary heldout decision: `no_go` for B0, B1 and B2. Production: not authorized.** The run produced 96 canonical float WAVs and 96 separately gain-adjusted listening WAVs across 3 calibration and 13 heldout records, all three arms and both prescribed reference roles. The same-cache rebuild preserves stable SHA `35c8a7e92c0f1df33f511ff6629cfd8f7f05dcda59e5546e10b8978b0e5b19f8`.

Primary heldout readings (rounded here; exact values and every reference/scene/SNR/source-group are in JSON):

| Metric | Approved budget | B0 VAD → WeSep | B1 SV → WeSep | B2 diarization + overlap |
| --- | --- | --- | --- | --- |
| False-keep seconds / exclusive non-target-active minute | ≤ 0.5 | 12.639405 fail | 8.401487 fail | 19.479554 fail |
| False-keep events / playback listening hour | ≤ 6 | 445.544554 fail | 326.732673 fail | 237.623762 fail |
| Overall target-duration recall | ≥ 0.90 | 0.722373 fail | 0.717474 fail | 0.915623 pass |
| Target-only P0 recall | ≥ 0.95 | 0.753880 fail | 0.753880 fail | 0.971175 pass |
| Overlap P3 recall | ≥ 0.85 | 0.665289 fail | 0.644628 fail | 0.774793 fail |
| Onset-cut p95, seconds | ≤ 0.25 | 0.10 pass | 0.10 pass | 0.10 pass |
| Offset-cut p95, seconds | ≤ 0.30 | 0.18 pass | 0.34 fail | 0.38 fail |
| Severe wrong-person proxy cases, individually retained | no averaging-away | 15 | 11 | 11 |
| TSE context duty cycle | diagnostic | 0.727723 | 0.603960 | 0.049505 |
| TSE calls | diagnostic | 49 | 38 | 3 |
| True-solo output NMSE | diagnostic | 1.392199 | 1.391909 | 0.109300 |
| Applicable synthetic-stem mean SI-SDRi, dB | diagnostic | −8.983355 | −9.437064 | −8.934982 |
| Applicable output/target energy ratio | diagnostic, not recall | 0.045594 | 0.044789 | 1.631392 |
| Applicable interferer projection leakage | diagnostic | 0.317397 | 0.193256 | 0.320045 |

B2 reduces TSE work and true-solo distortion, but it does **not** establish acceptable target filtering: its false-keep seconds rate is worse than B0/B1, overlap recall and offset p95 fail, and severe wrong-person outputs remain. The sample-domain severe-case list can conservatively split a boundary case that the approved interval-level event counter merges; consequently B2 has 11 listed severe proxy spans versus 8 budget-counted false-keep events. Both are exposed, not equated or averaged away.

Heldout support is 121.2 playback seconds, 36.74 target-active seconds and 16.14 exclusive non-target-active seconds—not independent source hours. The admitted corpus has 7 sources, 6 known components and 70.8 source seconds. Independent segmentation made 14 calibration and 18 heldout model calls under ONNX Runtime 1.31.0 CPU. Its heldout native output contains 64,395 predicted-overlap samples (about 4.025 s) and 11,960 unknown-edge samples before target gating. Primary B2 actually routes overlap to WeSep in 3 calls, preserves **677,110 predicted-target-solo samples exactly**, and rejects **610 target-gated unknown samples**; the checker rederives each sample from real contexts, passthrough or zero.

The execution receipt records one phase-local final heldout evaluation and 463.631 s from invocation start to receipt finish, with WeSep ONNX Runtime Node 1.20.1 at one thread. Timing is separate from stable scored data. The private listing and canonical/listening WAVs are accessible and permission-checked; no human-listening claim is made.

Experiment completeness is separate from point-estimate budget success and from production suitability. Natural environment and natural overlap remain unverified; synthetic SNR −5/0/5/10 dB, P4, return, silence and the original natural solo/alternation records retain their approved scope. Unknown DSP, coarse energy/ownership labels, nonindependent repeated playback and tiny source support prevent population claims. CIs remain null. Natural source-dependent metrics are null without independent clean stems; target-absent SI-SDRi remains null. Severe wrong-person energy/ownership proxy events are retained individually rather than hidden in averages. Available-stem diagnostics are published per output and in applicable-record means: `retention` is output energy / clean target energy (not the activity recall metric), `leakage` is the squared normalized projection onto the clean interferer, and SI-SDRi is computed only where the frozen synthetic recipe supplies independent stems. Legal passthrough/noOp is diagnostic, not a generic failure. Each fixed P3 SNR stratum also has its own budget readings.

Reproduce with the original approved spec, manifest, and private run root recorded in task Evidence:

```sh
node tools/experiments/cascade/check-real-cascade.mjs --report evidence/cascade/real-cascade-evaluation.json
node tools/experiments/cascade/run-real-cascade.mjs --phase wesep-baseline --manifest "$WESEP_PILOT_MANIFEST" --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --activity-report evidence/continuous/activity-gate-evaluation.json --private-out "$WESEP_PRIVATE_CASCADE_RUN" --out evidence/cascade/real-cascade-evaluation.json --rebuild
node --import tsx --test test/real-cascade.test.ts
npm run typecheck
```

### Read-only activity-root reader migration

The activity-root binding update changed the activity checker's CLI, not its semantic verification. The cascade producer had pinned the entire checker file, so its original implementation lock correctly refused those new reader bytes (`cascade-implementation-drift`). The original invocation, route lock, reservation, predictions, outputs, scores, cached report and public report remain unchanged; no inference or heldout access is repeated to repair that incompatibility.

A separate [read-derivation receipt](../../evidence/cascade/activity-root-reader-derivation.json), schema `real-cascade-read-derivation@1`, binds the full original producer implementation map and full-file invocation/route-lock hashes to the exact current reader implementation map and cascade verifier hash. Its explicit purpose is `activity-root-binding-read-only`, with `inferenceAllowed=false`. The reader map includes the locator helper and derivation validator. Validation accepts either an exact producer/current identity match or this specific reviewed migration; it rejects missing/stale receipts and any unreviewed detector, inference, source addition or removal. Neither checker nor rebuild creates or refreshes a receipt. A future reader change requires another explicit reviewed migration, not automatic adoption.

The receipt pins provenance rather than the whole report/cache payload, preserving the existing semantic mutation controls after their deliberate integrity rebinds. Original cache hashes, producer-versus-lock identity, chronology, routing, detector coverage, output samples, scores and final-report reconstruction are still checked. The migration does not authorize `runExperiment`, resume, rescoring, a new reservation or a new inference invocation. Hashes establish the reviewed source identity, not semantic equivalence by themselves.

The worker runs only these dedicated checks and the requested iterative verification. The worker driver owns the full suite and mechanical fan-in.

### Preflight review and verification classification

An independent read-only code review verified the four detector/routing/WAV unit tests and found report/rebuild integrity gaps. Before any cascade heldout reservation, these were fixed: actual fixed-capacity unknown storage; cached-report reassembly from bound already-scored rows rather than trusting its self-digest; declared primitive public leaf types (including nested privacy negatives); transitive scoring/extraction source hashes; public available-stem retention/leakage diagnostics and individual SNR strata; and the admitted/recorded interpreter fallback. Partial calibration-only attempts were retained privately and never reserved or inferred cascade heldout.

The requested worker-driver `--verify-run` returned **not-evaluated**, reason `no-scoped-command-declared`, with `mustFix=[]`. `--verify-rerun` returned **not-evaluated**, `verify-state-missing`, after attempting the same scoped-gate fallback. These are not test passes; dedicated AC commands provide the substantive verification, while the driver later owns full-suite validation.

The requested registry `--check` returns exit 1 because its known-sample carrier `plugin/scripts/quay-deliver.ts` does not exist in this non-Quay-shaped consumer repository. `--scan` reports zero bare-script references and universe 0; `--check-delta develop` returns exit 3, **not-evaluated**, `no plugin/scripts universe`. This is an inapplicable scanner self-test, not a passing gate and not a task-created bare filename reference. No fake plugin carrier or waiver was added to make it green.

## Long-target delivery source (2027-01-02)

For **long continuous target delivery**, this comparison now uses the actual [long-target probe](long-target-probe.md) and its [per-file B0/B2 JSON](../../evidence/cascade/long-target-probe.json), report SHA-256 `6bae6d687856eeb2ff338b47b66ab4bbe04cec33728bff7b82e8300cd6824908`. Do not extrapolate this document's old short pilot (maximum continuous support 2.36 s) to targets speaking for >=20 s.

The new run covers 16 unique recordings / 586.02 s. Only two files have >=20 s continuous support (28.76/20.36 s). In that bucket, B0 delivery=0.164524, dropped=45.5 s, routed duty=0.796543; B2 delivery=0.856041, dropped=7.84 s, routed duty=0.008122. Shorter-file B2 delivery=0.846119; the long-minus-shorter difference 0.009922 is descriptive, not statistically significant evidence. Target support and kept output use 20 ms RMS>=0.01, not human frame truth or intelligibility.

These are **long-target delivery readings only**. They supply no conclusion about another task and do not revise this document's historical pilot metrics or its no-go decision. Whole-file ownership is owner-self-reported; any other person's speech is miscounted as target. n=2 cannot independently support population inference, and >=30 s continuous target speech remains unmeasured.
