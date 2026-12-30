# continuous-exploratory-pilot-v1

## Scope and authority

This is an additive, explicitly selected **offline exploratory input-freeze** profile, not a production admission, quality result, or untouched blind test. Default `build-corpus.mjs` / `audit-corpus.mjs` still consume the legacy manifest and signed locked policy. Neither the pending canonical production proposal nor `continuous-metrics@1` is reinterpreted. No application, public library/npm API, weights, candidate inference or hosted service is changed.

The sole approved private specification is located by `WESEP_APPROVED_PILOT_SPEC`. Authority is the exact complete-file SHA-256 `41e0aa1dbc3300b0d3ef0a32899969b6ea645a8ca5bb47a7fd5367db1fdb9be0`, with contract SHA-256 `afb48e189155034cb525555446d0c621d89c7c90f1e283f31d1a6d9aada6d9d4`. The approval records the explicit six-item confirmation and pilot-budget/coverage confirmation. It is an assistant's record of that confirmation, **not a human cryptographic signature**. No registry, caller key, environment toggle, synthetic approval, or arbitrary self-signature is accepted instead. The locator does not confer authority. The approved contract hash uses sorted compact Python JSON, preserving original numeric lexemes (including integral floats); legacy JS canonicalization is unchanged.

Review/inventory file digests are bound in the private content. The implementation consumes the existing source-group and label review rather than rediscovering hundreds of assets. Actual selected source bytes and each rendered output are rechecked at prepare, build and audit.

## Prespecified selection and isolation

Private paths, IDs from private inventories, manifest/labels, text, embeddings, stems and media stay outside Git. The sanitized selection is:

- Confirmed sources 3 and 4: enrollment primary and prespecified sensitivity respectively. They are never selected using heldout outcomes.
- Source 1: calibration target-only support and present/absent/present return construction.
- Sources 2, 5 and 6: fixed heldout. Sources 5 and 6 share the original B/C recording; their entire ancestor group stays heldout, and source 6 is never enrolled.
- One fixed auxiliary source with documented dataset speaker identity, from the already reviewed chapter, is heldout. All material from that chapter remains a single known grouping. Its distinctness from the confirmed target/non-target is an explicitly disclosed dataset-identity assumption, not an SV decision, EOT group, new human confirmation, or claim of additional independent sessions.

Known common ancestors and same-byte identities are joined transitively before construction. Different stored events are candidate groups, not proof of statistical independence. The report therefore says `knownSourceComponents`, not independent sessions. Exact selection and source-group documents are rederived and compared, not trusted from a caller's editable manifest.

P4 combines B and the identified auxiliary: two sources / two declared identities, both non-target. No chapter is split to manufacture calibration interferers. Consequently calibration has **no non-target or overlap support**; this is reported, and downstream consumers must not tune or claim calibrated overlap behavior from nonexistent support. This is not the old required complete natural × synthetic × split matrix.

## Construction and label conventions

All selected audio is mono PCM16 at 16 kHz, consumed as received. `sourceBoundary=stored-event`; `sourceProcessing=unverified`. Nothing asserts DSP-free original microphone capture. Deterministic recipes bind source IDs, exact sample ranges, offsets, gains, seed zero, sample rate, durations, and common anti-clipping headroom.

The pilot has natural source windows (P0/P1), the original B→C region with its unlabelled middle interval retained as **unknown**, a constructed B→C turn, synthetic target/interferer overlap at -5/0/5/10 dB, two-source non-target overlap, digital-zero silence separately identified, and A present→20-second absence→A present return scenarios. SNR uses the complete selected stem RMS before common headroom scaling, not a post-hoc quality threshold. The old cross-split synthetic drafts are not reused as frozen assets.

`pilot-energy-ownership@1` uses 320-sample / 20 ms frames, RMS ≥0.01 on the normalized selected source, and inherited confirmed source ownership/regions. It is deterministic, tool-assisted research activity, **not fresh human frame truth**. RMS activity may include noise or miss quiet speech; precision is a frame grid, not an accuracy guarantee. Identity provenance and activity provenance are separate fields. Constructed placements and exact digital zeros are known by recipe, but are not claims that the whole source is continuously voiced or that digital silence is a natural environment.

No verified natural environment or natural overlap is invented. Their support stays zero/unverified. `labelsReliable=false`, `corpusSufficient=false`, `productionReady=false` remain explicit even for a successful `pilotReady=true` freeze. Small support permits mechanism experiments/point estimates only, not population or production inferences.

## Commands and private artifact ABI

Use a new warehouse directory outside the repository. The parent must already exist. Export the approved locator and private location locally, never in committed data.

```sh
node tools/experiments/continuous/prepare-pilot.mjs \
  --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" \
  --private-out "$WESEP_PRIVATE_CORPUS"
export WESEP_CONTINUOUS_MANIFEST="$WESEP_PRIVATE_CORPUS/input.json"
node tools/experiments/continuous/build-corpus.mjs \
  --profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" \
  --manifest "$WESEP_CONTINUOUS_MANIFEST" --private-out "$WESEP_PRIVATE_CORPUS" \
  --out evidence/continuous/corpus-audit.json
node tools/experiments/continuous/audit-corpus.mjs \
  --profile exploratory-pilot --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" \
  --manifest "$WESEP_PRIVATE_CORPUS/manifest.json" \
  --out evidence/continuous/corpus-audit.json
```

Preparation exclusively creates `input.json`, `audio/*.wav`, `selection.json`, `labels.json`, `recipe.json`, `source-group.json`, `approval.json`, `contract.json`. Build adds `manifest.json` (`wesep-continuous/frozen-pilot@1`) and `digest.sha256`, never overwriting a prior freeze. It can alternatively freeze an existing prepared input into another **new** private directory; `locations.assetRoot` points to the durable prepared assets. Keep that asset directory. The real two-freeze regression independently prepares/render/builds/audits both directories, not merely two wrappers over fixture bytes.

Frozen content (`content`) uses relative asset names and no absolute paths, timestamps, timing, resource readings or output-directory names. Private locators live in the outer `locations` envelope, excluded from stable identity but checked against the approved sources; audio bytes must match a fresh deterministic render. The full content identity binds normalized manifest, labels, recipes, selection, source groups, reviewed inventory hashes, approval-file SHA, approved contract SHA and both label/metric conventions. Public `bindings` are canonical component hashes, not full detached-file hashes; full file hashes are also compared in private real-run receipts. Approval binding is the original entire file SHA; contract binding is its original Python-canonical SHA. `contract.json` is a semantically identical JS-canonical private convenience copy, not a claim that its full-file SHA equals that Python hash.

A completed build/audit exits 0, returns `status=frozen-pilot`, `pilotReady=true`, and does **not** score a candidate. Refusals exit 1 with a stable sanitized `CAUSE=pilot-*` and `scoringStarted=false`. Public output is only the declared aggregate artifact, with closed nested allowlists. Private aliases, repository-local private destinations, unknown output paths, symlink parents/leaves, hardlinks and private-payload replacement are rejected. A temporary exclusive file and rename avoid following a raced leaf link. Prepare has no `--out` public-audit operation.

The exported `checkPilotApproval`, `derivePilot`, `preparePilot`, `buildPilot`, `auditPilot`, `pilotReport`, and `validatePilotGroups` live in `pilot-contract.mjs`; CLI wrappers use the same functions. Downstream consumers must audit the current frozen manifest against this pinned approval before reading its private records, consume only the intended split and reference role, and preserve the explicit assumption/unknown fields. A successful input freeze is not evidence that either downstream model-quality task passed.

## Pilot metrics (separate version)

`pilot-metrics.mjs` exports the deeply frozen `PILOT_METRIC_CONVENTIONS`, `quantileNearestRank`, and pure `evaluatePilotMetrics`. It measures already supplied annotations, not a model or corpus admission. Intervals are half-open seconds and unioned before duration measurement. Malformed, negative, out-of-timeline, non-finite, or invalid subset inputs are rejected. Empty denominators yield `null`, not success.

| Output | Denominator / rule | Approved pilot limit |
| --- | --- | --- |
| `falseKeepSecondsPerNonTargetActiveMinute` | non-target-active time **minus target overlap**, in minutes | ≤0.5 |
| `falseKeepEventsPerListeningHour` | playback listening hours; point estimate | ≤6 |
| `targetDurationRecall` | overall target-active seconds | ≥0.90 |
| `targetDurationRecallP0` | target-only P0 active seconds | ≥0.95 |
| `targetDurationRecallP3` | P3 overlap target-active seconds | ≥0.85 |
| `p95OnsetCutSeconds` | sorted cut samples including zero; nearest rank ceil(.95×n) | ≤0.25 s |
| `p95OffsetCutSeconds` | same explicit quantile, not cumulative cut or mean | ≤0.30 s |

False-keep events are kept ∩ exclusive non-target fragments, merged across gaps ≤0.2 s. Bridged gaps do not add false-keep duration. Independent-source listening support is a separate provenance field; repetition never increases it or silently rescales playback rates. Missing onset/offset samples do not establish complete scoring of missed targets; downstream scoring must disclose support and missing-event handling. Every supplied wrong-person event is retained individually as severe evidence, never averaged away. Unknown is valid and separately reported without an unapproved threshold. Target-absent SI-SDRi must be null; source-dependent natural metrics without clean stems must be null with a reason. No unapproved SI-SDRi floor, extra speaker/component minimum, hours floor, polarity or no-op rejection gate is introduced.

## Verification record

Red-first commit `ce792ac`: the named `pilot-approval-and-scope` assertion **fixed exact approved pilot authority must exist** failed (exit 1, 0 pass / 1 fail, no skips) before implementation. The legacy red-first history remains intact. The new tests exercise real CLI authority refusals, identity/source/label/ancestor/hash tampering, production-claim rejection, detached private metadata and rendered-wave byte tampering, normal and aliased public outputs, signed legacy positive/negative controls and p95 controls. Independent review found and drove repairs for output aliases and prepare/public-schema separation, plus two legacy evidence-overcount routes (synthetic descendant laundering and discarded mixture dependency edges).

Real tests are intentionally opt-in via `WESEP_APPROVED_PILOT_SPEC`; no private authority or audio is bundled for public CI. Setting `WESEP_PILOT_RECEIPT_ROOT` to an existing private parent retains the two independent preparations and `receipt.json`. Omitting it uses cleaned temporary private test artifacts. A CI skip is **not** actual-input AC evidence. Run the real-profile commands with the approved locator to discharge AC3–5; do not set the legacy `WESEP_CONTINUOUS_MANIFEST` to a pilot manifest for the legacy strict real-input subtest.

### Actual run — 2026-12-31

All final prepare/build/audit commands above exited 0 on the authorized local selection. Frozen content identity is `742fd4c6c2f6e123cb9774b2ea8faee42a9276a42b248d34b1a6e95026c3e29f`; the sanitized aggregate file SHA-256 is `222056f35810023f40714e301ff4262f7cf1f8f5b8eddc0e9d1bdc7eccd790a9`. The report has 7 selected source regions, 6 **known grouping components** (not certified independent sessions), 70.8 selected source seconds, and 254.66 playback seconds across 18 records. Per-split source support, natural/synthetic playback, tool-active playback and unknown duration are separately disclosed. Repetition does not inflate original source support.

- Combined legacy + actual approved pilot tests: exit 0, **49 passed / 0 failed / 1 skipped**. The sole skip is the old strict-production real-freeze subtest; no new-profile test was skipped, and that skip is not being used to claim legacy production freeze.
- Legacy dedicated file: 29 passed / 0 failed / 1 same explicit skip. Exact negative-control command: 21 passed, no skip. Exact privacy command: 6 passed, no skip.
- Named pilot approval/scope + signed legacy + metric controls: **19 passed, no skip**. Both success and all specified refusal paths actually executed.
- Actual-input `two-freezes-same-digest` command: **1 passed, no skip**. Prepare/build/audit each exited 0 twice in two separately constructed private directories; content and every detached component-file hash matched. Time, paths and receipt metadata are excluded from content identity.
- Fresh-context independent reviewer: full pilot file **20 passed / 0 failed / 0 skipped**, including byte tamper, all filesystem alias arms, unchanged victim bytes, normal public output and prepare/output-schema refusal; same real content digest reproduced. This is independent verification of the pilot mechanism, not a production sufficiency finding.
- Typecheck: exit 0. No project-wide suite or fan-in was run by this worker. Those remain the driver's responsibility.

Private retained execution receipt SHA-256: `84a4f80ecb368eda11b0137f1adf0d580789fd17c27801d60df2e78603debeb0`. It binds actual command exits/log hashes, implementation-file hashes, raw approval, and the separately retained double-freeze receipts. Private receipt locators are recorded only in the local task evidence, not published here.
