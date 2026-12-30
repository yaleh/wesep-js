# Continuous target filtering: offline evaluation contract v1

Status: **protocol implementation; quality budget `pending_review`; no candidate or test-set scoring performed**.
This is not a streaming API, production routing change, approved budget, or corpus sufficiency claim.
All tools are local and offline. No downloads, hosted calls, training, model inference, new collection, or audio publication are part of this task.

## Private manifest and validation

`tools/experiments/continuous/manifest.schema.json` is the versioned, closed JSON schema.
`validate-manifest.mjs` executes that schema plus the provenance, cross-field, split and byte-identity constraints.
It reads the manifest and hashes declared asset bytes, but does not decode audio, run a candidate, or read audio for scoring.
`testAudioRead=false` refers specifically to scoring/decoding; `assetBytesHashed` separately discloses identity hashing.
`metadataValid` is not a claim that frame counts, labels, speaker identities, or capture history have been independently relabelled/verified by this tool.
Those assertions require provenance from the authorized metadata owner; unknown identity must not be promoted to confirmed.

Keep the **entire manifest outside git**, including pseudonymous speaker/session IDs and local source paths.
Only the allowlisted aggregate audit and the full manifest SHA-256 may be committed.
The CLI never echoes private IDs, paths, source bytes, annotations, transcripts, embeddings or external error strings.

Each `records[]` element declares:

- `id`, `path`, lowercase whole-file `sha256`, integer `sampleRate`, `totalSamples`, and half-open `range: {start,end}` in original file sample indices. `0 <= start < end <= totalSamples`; do not hash just the crop or canonicalized JSON instead of the full file.
- `role`: `raw` is an unprocessed source recording (`parents=[]`, `transform=null`); `derived` is an explicit `crop|resample|mix|gain` with nonempty parent IDs; `processed` includes TSE and other algorithm outputs with nonempty parents and a named transform. Derived inputs must not descend from processed outputs. A TSE transform with role raw is rejected; the tool cannot prove honesty of a maliciously relabelled raw declaration without authoritative capture provenance.
- `ancestorRecordingIds`, `originalSessionIds`: nonempty, unique sets. A child must include **all** ancestors/sessions of every parent; unresolved parents and cycles fail. Original recording/session IDs are not regenerated for a crop, resample, source window or synthetic mix.
- `split`: `enrollment|calibration|test`. Every original session and ancestor recording stays in exactly one split, even for non-overlapping crops. Identical file SHA across splits also fails. Enrollment **references** are cross-split links, not derivation parents: enrollment must be independently sourced, never carved from calibration/test ancestors.
- `scenario`: `natural|synthetic`. A mix is derived and synthetic, never called a natural recording. Report both scenario families separately; synthetic mixtures do not establish natural-overlap quality.
- `targetId`, `speakerIds`, `identityConfirmed`, `enrollmentSourceIds`: explicit target, source speakers, actual confirmation and enrollment provenance. Each calibration/test row needs at least one confirmed enrollment row for the same target. Absent-target rows still name the enrolled target but omit it from `speakerIds`. Enrollment itself contains the target and has no enrollment references. Unconfirmed identities fail rather than silently entering the corpus.
- `independentSourceIds`: same-split, confirmed, non-processed source records for source-based metrics. An empty list means no independently available source stems; it must not be interpreted as permission to compute SI-SDRi against TSE output.
- `annotations.target` / `annotations.nonTarget`: arrays of half-open **seconds relative to the selected range**. Non-target activity excludes target-active overlap; pure target/overlap/source-specific metrics remain separate. Empty target intervals mean absent target, not a silent reference signal. Invalid, overlapping target/non-target labels or out-of-window times fail.

`metadataValid=true` means required structure, declared provenance consistency, and whole-file identities passed.
`corpusSufficient=false` remains independent: this tool cannot approve sufficiency while the budget is pending.
Support includes record counts by role/split/scenario, original sessions/recordings and raw-only listening/target/non-target seconds.
Repeated windows of the same file are unioned so derived/processed copies do not inflate support; scene counts are record inventory, **not independent trials**.
Absence of either scenario is a named gap. No unapproved minimum hours, event counts or confidence values are silently supplied.

```sh
# Run from the task worktree/repository root; source path is supplied privately.
node tools/experiments/continuous/validate-manifest.mjs \
  --manifest "$WESEP_CONTINUOUS_MANIFEST" --out evidence/continuous/protocol-audit.json
```

Exit 0 = metadata valid (not corpus sufficient). Exit 1 = rejection, with stable `CAUSE=manifest-*` on stderr and a sanitized audit on stdout/`--out`.
Important causes: `manifest-shape`, `manifest-role`, `manifest-range`, `manifest-ancestry`, `manifest-identity`, `manifest-enrollment`, `manifest-split-leakage`, `manifest-sha-mismatch`, `manifest-asset-unreadable`, `manifest-annotations`.
Unknown schema/field/role, malformed JSON, missing input or a missing asset are failures, not skipped samples.
Never point `--out` at a private input; direct and symlink aliases are rejected.

## Metric definitions (`continuous-metrics@1`)

`metrics.mjs` is pure; it imports only existing offline P0–P3 arithmetic, no runtime/model/production API.
Intervals are validated, sorted and unioned. All denominators are measured support, never a fabricated minimum:

| Reading | Definition |
| --- | --- |
| False-keep seconds / non-target-active minute | `seconds(kept ∩ nonTarget) / (seconds(nonTarget)/60)`; no non-target support => null |
| False-keep events / listening hour | Merge false-keep intervals separated by **<= policy.mergeGapSeconds**, then count / `(durationSeconds/3600)` |
| Target recall | `seconds(kept ∩ target) / seconds(target)`; absent target => null |
| Onset / offset cut seconds | Sum of missing prefix/suffix per target segment. A wholly missed segment contributes its full duration to each diagnostic, and is separately counted; do not add the two totals as independent missed audio. |
| Latency seconds | Mean first-kept minus annotated onset over detected target segments, with `latencySupport`; completely missed segments contribute no invented zero latency and increment `missedTargetSegments`. This measures offline onset delay, **not compute or end-to-end streaming latency**. |
| Unknown / rejection rate | Unioned unknown/rejected time divided by total listening seconds, not by request count. States may overlap as separate diagnostics; callers must define their state semantics before comparison. |
| SI-SDRi | Existing P0–P3 SI-SDR(output,target) minus SI-SDR(mixture,target), only with independent stems and target present. Strict null if target absent, stems unavailable, or comparison is degenerate/nonfinite. |
| Retention | Output energy / independent target energy (diagnostic; includes any leakage), only when target is present and stems are independent; otherwise null. |
| Leakage | Squared projection of output on independent interferer / output energy, null for unavailable stems or degenerate energy. Not a causal separation of correlated speakers. |
| noOp | Existing positive-polarity near-pass-through diagnostic. It does **not** reject a target-only passage or set a generic quality rejection. `qualityRejected=false` means this pure diagnostic makes no policy decision, not that the candidate passes. |

Event merging affects **event count only**, never inflates false-keep seconds with silent bridge gaps.
No missing denominator or null source metric becomes a zero or a success. Equal vector lengths and explicit source-availability flags are required.
Synthetic tests use only small numeric arrays, not recognizable music, private waveforms or speaker embeddings.

## Quality proposal and approval boundary

`quality-policy.proposal.json` is the actual reviewable proposal. All quantitative budgets and minimum support/CI values are **null**, status `pending_review`, lock null. No worker-approved numbers are present.
The review owner must decide and approve:

1. False-keep seconds/minute and events/hour ceilings, minimum target recall, onset/offset/delay ceilings, unknown/rejection ceilings, optional-source metric limits and event merge gap.
2. Minimum original sessions/clusters, listening hours, non-target minutes, target seconds and events; both natural and synthetic scenario strata. Counts represent independent original sessions, not many crops from one parent.
3. Confidence level and a session-cluster bootstrap reporting plan. Bootstrap **original session clusters**, keep related recordings/windows together, report estimates plus confidence intervals and support by scenario. Zero events are not proof of zero risk. Null/insufficient support is `not_evaluable`, not approval. This task proposes the CI method; it does not implement a candidate scorer or claim measured intervals.
4. `calibration`-only pre-lock threshold selection. After test access, never tune against test results or re-label the same test as calibration. A newly approved contract/version and independent untouched test split are required for a new experiment.

The closed policy schema is executable. A locked policy needs complete finite budgets/support and a lock binding `version` and `policySha256` to the canonical, sorted-key JSON of the **entire `contract`** (including event rules, support and CI requirements).
Approval is a separate local receipt with exactly these fields:
`schema=wesep-continuous/approval@1`, `reviewerId`, `scope=continuous-quality-policy`, `decision=approved`, `approvedAt`, `version`, `policySha256`, `signature`.
The base64 Ed25519 signature covers canonical sorted-key JSON of all receipt fields except `signature`.
The CLI verifies it using Node's established crypto library and a separately provisioned private trust registry:
`schema=wesep-continuous/reviewers@1`, `reviewers=[{id,publicKey:<SPKI PEM>,scopes:[continuous-quality-policy]}]`.
No key or receipt is fetched, minted, trusted from inside the policy, or committed by this task.

**Trust root:** the authorized review owner controls the `--trust` registry and authenticates the signer out of band. A cryptographic signature alone cannot prove human approval or make an attacker-supplied trust registry authoritative. Do not accept a caller's arbitrary registry as an approval source in a future integrated scorer. Test-generated keys/receipts live only in isolated temporary fixture directories and are deleted; they are not actual approval evidence. There is no fixture flag or environment bypass in the CLI.

```sh
export WESEP_CONTINUOUS_POLICY="$PWD/tools/experiments/continuous/quality-policy.proposal.json"
node tools/experiments/continuous/check-policy-lock.mjs --policy "$WESEP_CONTINUOUS_POLICY"
# expected exit 1 and CAUSE=policy-not-locked, admitted=false
# Future review-owner workflow (NOT performed here):
# node tools/experiments/continuous/check-policy-lock.mjs \
#   --policy "$PRIVATE_APPROVED_POLICY" --trust "$AUTHORIZED_REVIEWER_REGISTRY" --operation score --split test
```

Stable refusals include `policy-not-locked`, `policy-approval-invalid`, `policy-content-drift`, `policy-version-mismatch`, `policy-budget-incomplete`, `policy-test-tuning`, `policy-locked-tuning`, `policy-operation` and shape/read failures.
`--operation tune --split test` or tuning with `--test-access-record` fails before any policy admission. Locked calibration tuning also fails.
The CLI is **admission only**: even a valid signature yields `corpusAdmission=not_evaluated`, `scoringStarted=false`, `testAudioRead=false`.
It accepts no audio/test-manifest argument and launches no scorer. It cannot police unreported file reads by arbitrary external programs; a future runner must durably record test access and enforce the same gate before opening test data.
A passed policy check is necessary, not sufficient for scoring: the future scorer must independently verify frozen corpus identity, support, scenario strata, CI evaluability, version and receipt binding.

## Historical local audit and former AC5 blocker

On 2026-12-30 the validator was actually invoked on the **existing authorized local** earlier round-one metadata, not a fixture.
For reproduction set `WESEP_CONTINUOUS_MANIFEST` to that private source whose **whole-file SHA** is
`e89dff7e648908c69140dbea68e3eeebd2955151d717417a2ed0ac2a0b603b54`.
Its existing schema is `voice-tse-round1/manifest@1`, not `wesep-continuous/manifest@1`.
The source path remains local; no source metadata was copied into this repository.

Observed: exit **1**, `CAUSE=manifest-shape`; `metadataValid=false`, `corpusSufficient=false`, accepted `support=null`, `assetBytesHashed=false`.
The audit for that failed run recorded the source identity and missing-contract categories; a private exact-byte copy is retained with the recovery receipts. `evidence/continuous/protocol-audit.json` now contains the successful metadata-only recovery described below.
This is **not AC5 success**: compatible roles, crop intervals, original-session/recording ancestry, target/enrollment confirmation and split assignments must be supplied or truthfully converted by the metadata owner before that AC can pass. Do not infer session independence or mark existing processed output raw to satisfy the schema.
No sufficient support is asserted from the old corpus. Required support and natural-scene coverage remain unestablished; synthetic records alone are not proof.
That run required the task to remain unfinished/`needs-human`; the subsequent metadata-only recovery below supersedes this particular blocker, without approving any quality budget or completing the frozen corpus.
Approval itself is not an unmet requirement of this protocol task: the actual pending proposal was separately run and correctly refused with exit **1**, `CAUSE=policy-not-locked`.
No candidate, calibration quality score, or test-set score was computed.

## Reproducible dedicated verification

Red-first commit: `4ff79f4` (tests only). Actual command:
`node --import tsx --test test/continuous-eval-contract.test.ts` => exit **1**, **0 pass / 20 fail**.
Named assertion: **`manifest-contract: versioned schema and validator exist before acceptance`**, message
`versioned raw/derived/processed contract must exist`, expected `wesep-continuous/manifest@1`, actual undefined.
This is a behavioral versioned-schema assertion, separate from the subsequent missing-module failures.

The same dedicated test file after implementation executes manifest CLI positive and negative controls, deterministic metrics, isolated signed-policy CLI controls and privacy injection checks. Run these individually (flags precede the file):

```sh
node --import tsx --test test/continuous-eval-contract.test.ts
node --import tsx --test --test-name-pattern='manifest-negative-controls' test/continuous-eval-contract.test.ts
node --import tsx --test --test-name-pattern='metrics-contract' test/continuous-eval-contract.test.ts
node --import tsx --test --test-name-pattern='policy-positive-negative' test/continuous-eval-contract.test.ts
node --import tsx --test --test-name-pattern='scope-and-privacy' test/continuous-eval-contract.test.ts
npm run typecheck
```

Failure-boundary review: startup/missing files and malformed JSON are exercised; assets are read/rehashed per invocation, with an unreadable asset producing a stable refusal. There is no connection, live model session or long-running network operation in these tools, so mid-session connection failure is not applicable.
On the exact owner branch `task/gap-continuous-target-eval-contract`, the privacy/scope test checks the actual committed + uncommitted + untracked task delta and rejects production/package/media paths; Git failures are asserted, not silently treated as empty deltas. Other branches explicitly report this one-task delta check as not-applicable so future legitimate work is not frozen. Intrinsic aggregate-audit/privacy checks run on every branch. Discriminating controls prove owner production writes fail, a valid owner tool path passes, and unrelated future branches are not constrained. The closed aggregate audit allowlist rejects nested private payloads and inherited-name keys (`constructor`, `toString`, `__proto__`) using own-property lookup. It is not a general PII detector for arbitrary prose; manually keep documentation and receipts sanitized as well.
The worker does not run the project's full suite or fan-in; those belong to the worker-driver.

### Independent audit corrections

A fresh-context audit found two genuine gaps after the first 43-test green run: inherited property names bypassed the closed-schema lookup, and the one-task checkout-delta restriction would incorrectly constrain unrelated future tasks. Both were corrected rather than treating green tests as proof of completeness. The newly added inherited-name leakage control was actually run before the schema fix: exit **1**, `Missing expected exception` at `leakage injection rejected, allowlist cannot launder private payloads` (1 passed / 2 failed including parent). After own-property lookup and owner-branch scope discrimination, `scope-and-privacy` passes **5/5**, zero skips, `scope evaluated=true`, and typechecking exits 0. The separate alias hardening also preserves malformed private input through symlink/hardlink output attempts.

Final bounded independent verification at code commit `a2f9cb44f68045d67cf00dfe940324f0a3d697e2` confirmed both reported findings resolved and re-ran every criterion command:

| Command / named subset | Passed / executed (parent tests included) | Exit |
| --- | --- | --- |
| Dedicated contract file | 45 / 45 | 0 |
| `manifest-negative-controls` | 18 / 18 | 0 |
| `metrics-contract` | 5 / 5 | 0 |
| `policy-positive-negative` | 16 / 16 | 0 |
| `scope-and-privacy` | 5 / 5 | 0 |
| `npm run typecheck` | successful | 0 |

All final test runs had zero failures and zero skips; owner scope was evaluated against 9 paths. These readings establish AC1–4 and AC7, not AC5. The actual pending-policy refusal establishes AC6; no actual approval is claimed.

### Driver and pre-merge readings

Required iterative worker commands were launched in the background and their outputs read:

- `worker-driver.js --verify-run --task gap-continuous-target-eval-contract --worktree "$WT" --root "$ROOT"`: process exit 0, **classification=not-evaluated**, `reason=no-scoped-command-declared`, `exitCode=null`, `mustFix=[]`. This is not a scoped-test pass.
- `worker-driver.js --verify-rerun --task gap-continuous-target-eval-contract --worktree "$WT" --root "$ROOT"`: process exit 0, **state=not-evaluated**, `reason=verify-state-missing`, `fellBackToScopedGate=true`, `exitCode=null`. No executable scoped gate was declared; no suite was run as a substitute.
- `registry-bare-filename-scan.js --check --root "$WT"`: exit **1**, `RED: known-sample supervisor-bus-identity.sh not found by scan (carrier plugin/scripts/quay-deliver.ts drifted or scanner broken)`. A pristine `git archive develop` extracted into an ignored worktree-local directory produced the **same exit 1 and message**. The repository has no Quay `plugin/scripts` universe. `--scan` process exit 0 reports `0 script(s)` in `24 carrier(s)`, **universe 0**, followed by its known-sample warning. Neither read is claimed as a passing registry gate; do not add fake Quay carrier files or patch the installed plugin to make it green.
- `anti-drift-touches-check.js --task gap-continuous-target-eval-contract --worktree "$WT" --merge-target develop`: exit **0**, `9 actual file(s), all within declared Touches (10 glob(s))` before task evidence write-back. Re-run after the task ABI write to verify the propagated Touches/body on the final candidate; the task file may remain outside the counted delta if its ABI commit is already on develop.

The registry mismatch follows the existing cross-project lesson for non-Quay repositories; it is distinct from the historical AC5 metadata blocker. No green scoped-gate cache is written for either not-evaluated or red readings.

## Existing-material recovery: AC5 re-run (2026-12-31)

The user authorized searching existing session history, reusing already authorized local sources and constructing more complex synthetic scenes. Actual historical user statements were located for the original recording attachment, the non-target opening passage, the target voice near the end, and two previously confirmed Chinese enrollment pairs. Those statements are provenance leads and identity evidence, not permission to fabricate source lineage or approve numeric quality budgets.

The historical source plan indexes 416 corpus WAVs and 144 user voice-data WAVs. This recovery rehashed and read WAV headers for **all 560 entries**, with **560/560 matches** to the indexed file identities. The indexed durations are 5,174.830375 seconds and 1,743.24 seconds respectively. The user pool has 141 distinct hashes, not 144 unique byte sequences. File counts, hash counts and summed indexed durations do not establish independent people, independent sessions, unique listening time or corpus sufficiency. Corpus speaker/chapter metadata was also located; enrollment/source relationships must be derived from that metadata rather than filenames alone. The private inventory retains source paths and metadata identities; no audio, transcripts or embeddings are committed.

For the unchanged AC5, a new private `wesep-continuous/manifest@1` uses one **real target-labelled enrollment window** from the original user-provided attachment, not the processed voice-data output and not a fixture. The original file is rehashed in full; its verified WAV header supplies 252,800 frames at 16 kHz mono PCM16, and the selected half-open source range is [192000,240000). It is a view of the supplied original, not a newly encoded crop. The known provenance boundary is the original supplied recording; no claim is made that the browser/device applied no earlier DSP. The entire original and all its descendants are kept in one source-event/ancestor group. The selected three-second target region is based on prior user statements plus the existing region mapping; it is coarse speaker-region metadata, not newly verified sample-accurate VAD truth.

AC5 was executed twice from the owner worktree with `WESEP_CONTINUOUS_MANIFEST` pointing to this private manifest:

```sh
node tools/experiments/continuous/validate-manifest.mjs \
  --manifest "$WESEP_CONTINUOUS_MANIFEST" \
  --out evidence/continuous/protocol-audit.json
```

Both executions returned **exit 0** and byte-identical public audits:

- Manifest whole-file SHA-256: `a0a3fbbe98fc94c310804dc159731978d04b8c8a16cd1c9d7676b4affa54ba9a`.
- Public audit SHA-256: `3f030018802d235408f0fae3267b21f559271bad899cbf22c254c5f7c591d768`.
- `metadataValid=true`, `assetBytesHashed=true`, `cause=null`, `exitCode=0`.
- `corpusSufficient=false`, `policyStatus=pending_review`, `scoringStarted=false`, `testAudioRead=false`.
- Support is explicitly **one enrollment record**, one known source-event group, three selected seconds, **zero calibration and zero test records**. This satisfies a real metadata smoke invocation, not a frozen evaluation corpus or a quality result.

The missing-legacy-schema rejection has therefore been addressed without changing the validator, original AC5, numeric budgets, identity policy or split-isolation rules. Completing/recovering the task remains a separate Quay lifecycle action; this re-run does not itself tick an AC or set a task status.

The same local preparation also generated **nine deterministic synthetic scene drafts totaling 820 seconds**: target-only with long silence, target-absent with long silence, sequential target return, four simultaneous-overlap SNR variants (-5/0/+5/+10 dB), long absence followed by return, and a two-source non-target overlap draft. Private receipts bind exact parent-file identities, source ranges, placements and linear/peak-safe gains. They are clearly marked synthetic and **not scoring-eligible**; repeats do not increase independent recording/session support. The additional corpus source has explicit dataset speaker/chapter provenance, but natural-overlap truth and frame-accurate speech activity must not be inferred from a construction recipe. These drafts are inputs for the later corpus task, not evidence that its coverage or approved sufficiency thresholds have passed.

Private recovery inventory SHA-256: `a42cac7091878b044ed9b8399f189e6ba85b6a76ab5d0743c828f4f2af0a04d7`.
Private derived-scene manifest SHA-256: `a89c8751371ffd0192671c7c49b9ee25493a41d46a257bd99cefce6e4c472ee7`.
The authorized operator's private recovery root contains the builder, exact source inventory, history pointers, manifest, prior failed audit and both command receipts. No candidate/model inference, test scoring, threshold selection, new capture, upload or paid hosted service occurred.
