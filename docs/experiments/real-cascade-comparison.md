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

Results are populated only from the completed real cache. Experiment completeness is separate from point-estimate budget success and from production suitability. Natural environment and natural overlap remain unverified; synthetic SNR −5/0/5/10 dB, P4, return, silence and the original natural solo/alternation records retain their approved scope. Unknown DSP, coarse energy/ownership labels, nonindependent repeated playback and tiny source support prevent population claims. CIs remain null. Natural source-dependent metrics are null without independent clean stems; target-absent SI-SDRi remains null. Severe wrong-person energy/ownership proxy events are retained individually rather than hidden in averages.

Reproduce with the original approved spec, manifest, and private run root recorded in task Evidence:

```sh
node tools/experiments/cascade/check-real-cascade.mjs --report evidence/cascade/real-cascade-evaluation.json
node tools/experiments/cascade/run-real-cascade.mjs --phase wesep-baseline --manifest "$WESEP_PILOT_MANIFEST" --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --activity-report evidence/continuous/activity-gate-evaluation.json --private-out "$WESEP_PRIVATE_CASCADE_RUN" --out evidence/cascade/real-cascade-evaluation.json --rebuild
node --import tsx --test test/real-cascade.test.ts
npm run typecheck
```

The worker runs only these dedicated checks and the requested iterative verification. The worker driver owns the full suite and mechanical fan-in.
