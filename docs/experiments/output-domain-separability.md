# Output-domain separability precheck

## Frozen protocol (before new TSE/SV scoring)

This is a local CPU, one-thread, zero-training, zero-upload measurement, not a production gate.
The constants are frozen in `PROTOCOL`: output AUROC >= **0.80** and paired output-minus-input
AUROC >= **0.05** are both necessary. A prespecified other-speaker enrollment must also put both
pooled AUROCs in **[0.4, 0.6]**; otherwise the diagnostic fails and the decision is `no_go`.
No result-dependent threshold, score inversion, enrollment search or sample selection is allowed.
`r_min=0.01` is fixed before measurement (40 dB RMS attenuation). Missing and near-silent pairs
are counted separately and removed from BOTH domain comparisons. No favorable score imputation.
The two-domain comparison therefore uses exactly the same rows. Energy-ratio distribution also
includes excluded model blocks so that silent collapse remains visible.

A pure block is a **full two-second model-timeline block** with target activity and no non-target
or unknown ownership, or the reverse for a pure-other block. Silence gaps are allowed; identity
mixtures, unknown boundaries and partial last blocks are not. Labels are inherited from the
pilot energy/ownership contract; the long-target pool uses its inherited whole-file ownership
assumption and 20 ms RMS >= 0.01 activity. These are not new human identity annotations.
Both canonical input and canonical **B0** output are used, including the inherited VAD masking.
No listening-gain WAVs, B2 outputs, oracle routing or new positive TSE calls are used.

The old task description's counts (seven pilot positives, no pilot negatives, 306 pool model
blocks) are hypotheses about an earlier census, not a sample-selection instruction. This tool
recounts every available primary-reference B0 model block in calibration and heldout and the
16-file long-target receipt, applies the explicit purity rule above, and reports exclusions.
The exposed repeated/synthetic pilot sources are NOT independent extra people. A block-bootstrap
95% percentile CI uses 2,000 paired, class-stratified replicates with seed 20270102; it is only a
descriptive block-resampling CI, not a speaker-independent population inference.

CAM++ sees each block normalized to RMS=0.1 (not a modified TSE input/output). Cosine uses the
existing primary registered CAM++ embedding. Common positive gains do not change this scoring
normalization. For the one enrollment-permutation diagnostic, sort available negative-input
embeddings by input file SHA then block ordinal and choose index
`uint32(SHA256('output-domain-separability-permutation-v1')[0:8]) mod N`. Use that ONE non-target
embedding for all labels and BOTH domains; never choose a different reference after scoring.
Such a single-reference substitution is diagnostic, not a calibrated label-permutation test;
its inability to reach chance is itself a fail-closed no-go reason, not permission to search.

## Material inventory before inference

English: 4,621 scanned WAVs include long parent recordings; use only the 4,115 sentence leaves
(`_sentNNN.wav`) to avoid parent/child duplication. Decoded-PCM SHA dedup leaves 4,115 unique
clips, 17,657.69075 seconds, 6,734 full two-second candidate blocks. Lexical path/block prefix
selects **120** blocks. Speaker labels are unavailable.

Chinese: 308 files are seven renders of 44 clips from 11 dataset speakers. **All 308 decoded
PCM hashes differ**, so hash dedup ALONE would falsely count transformed versions as independent
samples. First take the `original_clean` render per canonical clip id, then decoded-PCM SHA
dedup; result **44 clips**, 179.52 seconds, **88** eligible/selected blocks. The 264 render
variants never become independent observations. Every selected file's duration, file SHA,
decoded-content SHA, language and speaker (when available) is emitted by the private inventory
command. No private names, media, embeddings or per-block/per-frame scores are published here.

Selected-content commitments:
- zh: `78f23f2e1e55f4bb47b1eb73362bd776c5cbdbeac34259e0988ba0e098acc8c3`
- en: `27cc6ac9f0ebe419cac02c1e9631e0a0bc44fd460b5e00623888a6eecfc351e3`

Upper bound: 208 selected negative blocks, at most 88 zh + 120 en TSE calls. Actual B0 VAD
rejection may reduce calls; it is disclosed as `noModel`, not silently removed. Each language's
full selected-file VAD context uses the exact inherited frame-fed Silero program and B0
100 ms no-hangover routing. Actual TSE uses the same pinned WeSep model, reference waveform,
2 s zero-padding convention, one-thread CPU provider and canonical route masking as positives.

## Reproduction

Private locators are supplied via an ignored JSON config, never committed. Required keys:
`zhRoot`, `enRoot`, `baseline`, `longTarget`, `manifest`, `models`, `activityPrivate`, `modelDir`.
Source/cache paths are read-only. All new raw files are private under the task checkout's
ignored `.quay/output-domain-measurement-v1` (0700 directory / 0600 files).

```sh
node --import tsx tools/experiments/cascade/output-domain-separability.mjs --select --config "$PRIVATE_CONFIG"
node --import tsx tools/experiments/cascade/output-domain-separability.mjs --run --config "$PRIVATE_CONFIG" --private-out "$PRIVATE_RUN"
node --import tsx tools/experiments/cascade/output-domain-separability.mjs --rebuild "$PRIVATE_RUN"
node tools/experiments/cascade/check-output-domain-separability.mjs --private-out "$PRIVATE_RUN"
node tools/experiments/cascade/check-output-domain-separability.mjs --mutate
node --import tsx --test test/output-domain-separability.test.ts
npm run typecheck
```

`--run` reserves a fresh directory exclusively, checkpoints completed negative outputs, and
never overwrites an existing public measurement. No automatic inference retry. `--rebuild`
only recomputes the report from the receipt and compares it; it cannot launch models.
A true `go` only establishes separability: completion would additionally require preregistering
and testing the conditional gate on the pilot and long-target pool. It is never auto-implemented
or claimed by the precheck itself.

## Results

The frozen local run exited **0**, with **208 new negative TSE calls** (88 zh + 120 en),
zero new positive TSE calls, one-thread CPU, zero uploads and zero training steps.
All 208 selected negatives reached B0 (`noModel=0`). The inventory was rerun independently and
its complete JSON was byte-identical. No threshold or enrollment was changed after scoring.

**Decision: `no_go`. 未进入门实现。输出域验证这条路不走。**

| Negative cohort (same 339 Chinese positives) | Negative n | AUROC input [95% CI] | AUROC output [95% CI] | Output − input [95% CI] |
| --- | ---: | --- | --- | --- |
| pooled | 137 | 0.982430 [0.970200, 0.992012] | 0.985552 [0.976337, 0.992744] | **0.003122** [−0.002950, 0.009388] |
| zh | 56 | 0.966182 [0.940740, 0.986568] | 0.975032 [0.958175, 0.988569] | 0.008850 [−0.002318, 0.022493] |
| en | 79 | 0.994959 [0.989507, 0.998805] | 0.993279 [0.987267, 0.997722] | −0.001680 [−0.005302, 0.001195] |
| mixed zh/en (descriptive only) | 2 | 0.942478 [0.914454, 0.966077] | 0.974926 [0.952802, 0.994100] | 0.032448 [0.010324, 0.058997] |

The output AUROC exceeds 0.80, but its gain over the already-strong input score is only
**0.003122**, far below the unchanged **0.05** minimum. Thus it fails the preregistered rule,
independently of the additional control failure. These high AUROCs do not establish a usable
operating point or satisfy the leak/missed-target budgets.

Enrollment-substitution diagnostic:

| Negative cohort | Input AUROC | Output AUROC |
| --- | ---: | ---: |
| pooled | **0.671361** | **0.696079** |
| zh | 0.864728 | 0.879056 |
| en | 0.530189 | 0.563160 |
| mixed zh/en (descriptive only) | 0.833333 | 0.823009 |

Both pooled control scores are outside **0.5 ± 0.1**. The scores therefore still separate these
cohorts with the wrong enrollment: they are measuring something other than only target identity
(e.g. cohort/language/channel structure or speaker geometry). This single diagnostic cannot
identify which confound, nor prove specifically that it is speech-versus-silence. It independently
forces `no_go`; it must NOT be described as a successful chance-level negative control.

Census: **601** model blocks considered: pilot 97, long-target 296, new negatives 208. Purity
excluded 8 mixed-identity, 26 partial-boundary and 2 silence-only blocks; 0 unknown blocks.
Among remaining pure pairs, 89 were near-silent (`r<0.01`), 0 had missing embeddings. Final
paired comparison: 339 positives + 137 negatives. These exclusions are NOT evidence of success;
in particular the AUROCs are conditional on non-silent paired support. All-ratio distribution:
n=601, min=0, p05=0.003753, median=0.158031, p95=0.194124, max=0.226100.

The conditional-gate branch was **not entered**. No `tau_hi` or `delta_min` tuning, production
runtime changes, extra gate efficacy experiment or leak/recall claim was made. The next proposed
route is training-based target-presence detection (personal VAD / TS-VAD), requiring separate
approval for external Chinese material. This report does not itself authorize data acquisition,
training, uploading or spending.

## Verification boundary

The checker first checks an exact report SHA against this separately recorded document seal,
and current producer/predecessor report hashes. With private receipts present it also verifies
all cached PCM hashes and re-derives every aggregate, both domain AUROCs and deterministic CIs
from the sealed embeddings/labels. This is recorded-model-output replay, NOT new model inference.
After worktree cleanup it reports `mode=sealed-report-hashes, rawReplay=false`: a retained checksum
attestation, NOT independent authentication, new inference, or a claim that raw media survived.
An explicitly missing cache or a present corrupt cache is an error; neither falls back to a seal.
Three mutated report files must each exit 1: raised AUROC, main substituted for permutation, and
mixed blocks counted as positive. Unit tests additionally exercise the aggregate rederivation
comparison without relying on the document seal.

## Verification record

- Red-first run: the named test file exited 1 because the new measurement module did not exist.
  The protocol/implementation was then committed at `3463650` before the first new TSE call.
- Final exact targeted command: **10/10 pass, 0 skip**; this includes all six required named
  mechanisms, aggregate tampering and `scope-and-privacy`. `npm run typecheck`: exit 0.
- Checker on the actual cache: exit 0, `sealed-private-receipt-rederivation`, no new inference.
  Derivation-only `--rebuild`: exit 0, byte-equivalent aggregate. Three real child-process
  mutations each returned exit **1**: `raised-auroc`, `main-as-permutation`, `mixed-as-target`.
- Fresh committed export at another root with no private cache: exit 0 in explicitly limited
  `sealed-report-hashes` mode, `rawReplay=false`. Explicit missing cache: exit 1, no fallback.
- Required driver `--verify-run`: exit 0 but **not-evaluated**, reason
  `no-scoped-command-declared`. `--verify-rerun`: exit 0 but **not-evaluated**,
  `verify-state-missing`, fallback-to-scoped=true. Neither is claimed as a passed gate.
- Required bare-filename `--check`: exit 1 due to missing Quay-specific calibration carrier.
  A pristine develop export fails identically. `--scan`: universe=0, refs=0; delta mode:
  exit **3**, not-evaluated (`no plugin/scripts universe`). This is an applicability problem,
  **not a passed scan**, and no foreign Quay stubs or waivers were added.
- No full suite or manual fan-in was run. The worker-driver owns full-suite adjudication,
  integration and the final task-state transition. Existing reports and pinned code were not
  modified; this implementation is additive within the declared Touches.

A focused independent re-review co-signed all five fixes and independently ran the two
`review-regressions` tests (**2/2 pass**). It did not rerun the coordinator's private mutation
arms, raw checker, typecheck or other targeted tests; those runs are recorded separately above.

## Independent-review corrections (no new inference)

A separate read-only review found five implementation defects; they were fixed before handoff:

1. Pilot language now comes from recipe/source provenance. One English pilot negative and two
   multilingual-other blocks were incorrectly in the first zh table; they are now en and a
   separately disclosed mixed-language cohort. The **pooled results, all labels, exclusions,
   embeddings, energy ratios, selected negative inputs and decision are unchanged**.
2. Preflight binds the full manifest/content/labels/recipes/selection to the predecessor's
   published commitments; both complete pilot output-cache files and the exact registered
   enrollment inference are SHA-bound to their published artifacts. Activity-report and model
   registry chains are checked before any new inference. Five real CLI mutations (changed
   labels even with a recomputed manifest hash, missing/duplicated block, missing receipt and
   substituted valid enrollment) each exited 1 before inference; canonical report unchanged.
3. The unchanged 0.05 improvement threshold now absorbs at most four machine epsilons of
   subtraction roundoff: mathematical 0.85−0.80 must not fail because JavaScript yields
   0.04999999999999993. Boundary tests below/at/above 0.05 pass; this cannot rescue the measured
   0.003122 gain and is not an empirical threshold adjustment.
4. A missing `original_clean` Chinese render is rejected, not replaced by an altered variant.
   The selected-content commitments above are validated before inference.
5. The optional registry interpreter falls back to the authenticated inference interpreter,
   preserving the virtual-environment executable path; startup is probed before model calls.
   Tests cover fallback, failed startup, multilingual membership and missing canonical renders.

The original `receipt.json` and `report.json` checkpoints remain byte-identical. The explicit
`--derive-existing "$PRIVATE_RUN" --config "$PRIVATE_CONFIG"` command authenticated the original
receipt, re-read every positive input/canonical output and every selected negative input,
verified their PCM hashes, corrected only derived language metadata, rederived the report and
wrote a separately sealed `derived-receipt.json`. It made **0 new inference calls**. The public
execution provenance retains the original inference producer SHA and original receipt SHA;
the current producer binding identifies the corrected derivation implementation. The original
public report remains recoverable from commit `f76c4dc`; its pooled numbers were not replaced
by a new experiment. Mixed-language blocks stay in the pooled target-absence comparison but
never contaminate a monolingual subtable; silent recipe boundaries are marked `und` and remain
excluded by the existing purity rules.

Report SHA256: c40162b09a5ad5d65fd1ee416f0d79fedd367be0c9fc93cb3dd832cb64bf1fb1
Receipt SHA256: 551fb540a2b5ed1147c7d2cafe250afe391360e0893e69178b3120cdf1c10a03
Original receipt SHA256: d6b7d6f2bffaa29f47caa509de222aeb7cabc90c314f15039c3acf02caf08737
