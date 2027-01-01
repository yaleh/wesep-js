# Long-target delivery: offline gain derivation and contract blockers

## Status: blocked-contract, not task acceptance

The [new descriptive report](../../evidence/cascade/long-target-delivery-scale-invariant.json)
replays the retained model blocks and placement/routing receipts, validates the historical
output WAV hashes, and derives all measurements without inference. `newInferenceCalls=0`.
The checker can verify the accuracy of this **blocked** report; its exit 0 explicitly returns
`taskAcceptance:false`. Neither that exit nor a commit authorizes task completion.

The original task definition and Acceptance Criteria have **not** been rewritten to make
these measurements pass. Two requested predicates remain unsatisfied; their executable
assertions remain red. The implementation and report are preserved on the task branch for
adjudication, not merged into develop by this worker.

## Mathematical contradiction in the primary metric

The task specifies `inputReferencedSurvival = fraction(outputRms/inputRms >= 0.5)` over
input-active target frames, but also requires this metric to remain unchanged when **only
output** is multiplied by *any positive scalar*. These conditions are incompatible.

A 20 ms frame with input RMS 0.125 and output RMS 0.125 passes. Multiplying the output by
0.25 changes output RMS to 0.03125 and its ratio to 0.25, so it fails. The unchanged input
support gives survival **1 → 0**, not invariance. The fixture uses exactly representable
binary values to exclude rounding as an explanation. Multiplying **both** input and output
would be a different test and would not model the output-gain problem.

The requested five red-first tests executed with **4 pass / 1 fail / 0 skip**, exit 1.
The failure is `constant-gain invariance required by Plan(a) — red-first literal assertion`,
with actual/expected `1 !== 0`. A separate fresh-context mathematical review independently
confirmed this incompatibility. The primary metric remains implemented literally, clearly
labelled **scale-sensitive**, not silently normalized or sold as scale invariant.

The secondary metric *does* normalize a uniform positive gain of an entire arm, provided
the measured median is positive. Its calibration population here is all eligible input-active
frames pooled across files in the arm, including zero-output frames. Even-sized medians
average the middle pair. Rates are sample-weighted (including partial final frames), not
an average of file rates. Empty support yields null. A zero median yields normalized
rate null (not evaluable), never an epsilon division or a claim of perfect delivery.
These edge conventions are disclosed implementation choices, not an amendment to the task.

## Actual descriptive results

All 32 per-file/arm old target and delivered sample counts, and all six old group rates,
match the frozen original report **exactly**. Both metrics remain separate from the old
fixed-output-threshold column. No target frames below input RMS 0.01 enter any denominator.

| Longest-run bucket | Arm | n | Old fixed threshold | Literal input-referenced survival (NOT invariant) | Gain-normalized delivery |
| --- | --- | ---: | ---: | ---: | ---: |
| >=20 s | B0 | 2 | 16.452442% | 0% | 85.934631% |
| >=20 s | B2 | 2 | 85.604113% | 84.943077% | 85.604113% |
| 8–12 s | B0 | 4 | 13.286250% | 0% | 64.820128% |
| 8–12 s | B2 | 4 | 83.359082% | 83.337012% | 83.359082% |
| <8 s | B0 | 10 | 27.017702% | 0% | 75.922592% |
| <8 s | B2 | 10 | 85.463546% | 84.683468% | 85.463546% |

Measured arm-global median `outputRms/inputRms`, over 13,920 target frames per arm:

- B0: **0.17797129749134313**, within the task's [0.15, 0.22] band.
- B2: **1**, within [0.95, 1.05].

For the **>=20 s** bucket only, B0 and B2 are 85.934631% and 85.604113% under the secondary
normalization, a descriptive difference of +0.330518 percentage points (B0 minus B2).
The old 69.151671-point B0 deficit essentially disappears: **旧读数是增益伪影** for that
between-arm long-bucket comparison. This does **not** mean every lost frame is an artifact,
that B0 is a better system, or that the shorter buckets' remaining differences disappear.
The shorter buckets still have B0 deficits after one global gain normalization; no VAD
coverage or quality-causality claim is inferred from those scalar rates. The report includes
exact-zero output sample counts separately from threshold-based losses.

Every group has `populationInferenceAllowed=false`; **n=2 cannot independently support
population inference**. This remains an owner-assumed energy-support analysis, not identity,
intelligibility, human frame truth, or an overlap/separation result. The task's primary
scale-invariant conclusion is not available under its stipulated formula.

## Literal repository-wide privacy predicate also conflicts with the baseline

The new report publishes only file/arm aggregates, sample counts, anonymous ids and SHA-256
bindings. It contains no media, embeddings, per-frame score arrays or private absolute paths.
Input, output and receipt caches are read-only and remain ignored, outside the task's tracked
artifacts. No private material is copied into this task worktree.

However, the task says `仓内无音频` without excluding existing public synthetic test fixtures.
`git ls-files` already lists these two baseline WAVs:

- `test/fixtures/audio/mixture-1s.wav`
- `test/fixtures/audio/reference-3s.wav`

The scope-and-privacy test deliberately retains the literal zero-audio assertion. Its
selected command exits 1 with **2 !== 0**. Deleting these existing fixtures is neither in
Touches nor allowed by the additive-only plan, and would break unrelated tests. We do not
silently narrow this AC to just newly published private material, nor tick it. If the owner
intended "no newly tracked private audio", that scope needs explicit clarification.

## Reproduce without models

From the task checkout, with the retained private cache and its original input paths present:

```sh
node tools/experiments/cascade/run-long-target-scale-invariant.mjs
node tools/experiments/cascade/check-long-target-scale-invariant.mjs --report evidence/cascade/long-target-delivery-scale-invariant.json
node --import tsx --test test/long-target-scale-invariant.test.ts
node --import tsx --test --test-name-pattern='scope-and-privacy' test/long-target-scale-invariant.test.ts
npm run typecheck
```

The runner discovers the primary checkout's ignored `long-target-outputs` cache through
`git --git-common-dir`; `--private-out` can explicitly select its read-only location.
It writes **only** its canonical new public report, exclusively (`wx`), and never overwrites
an existing report or cache. Therefore a second run on this already-generated report exits
nonzero; use the read-only checker to reproduce the committed readings. Missing/corrupt
cache, input or block is an error, not a sealed-checksum fallback or a reason to rerun models.
No downloads, model loading, subprocess inference, training or external services are used.

## Verification record

- Offline runner: exit 0, 16 files, `newInferenceCalls=0`, `status=blocked-contract`.
- Checker: exit 0, mode `raw-cache-rederivation`, `taskAcceptance=false`.
- CLI mutations: B0 gain set to 1.0 rejected; plausible in-band gain set to 0.2 rejected by
  full rederivation; old-column deletion, merged-column replacement and claimed-complete
  status rejected. Missing-cache invocation is nonzero and does not leak private locators.
- Final 12 focused tests: **10 pass / 2 fail / 0 skip**, exit 1. The two failures are the
  contradictory literal primary invariance and the baseline-wide no-audio assertion.
- Scope-only test: **0 pass / 1 fail / 0 skip**, exit 1, naming the two baseline fixtures.
- Typecheck: exit 0. No full suite run by this worker.
- Requested iterative driver verification ran in the background: both wrapper processes exited
  0 but semantic results are **not-evaluated**, respectively `no-scoped-command-declared`
  and `verify-state-missing`; neither is counted as a green gate.
- Required registry `--check`: exit 1 in both this worktree and the baseline checkout, with
  the same missing quay-only `plugin/scripts/quay-deliver.ts` known-sample carrier.
  The substantive scan lists zero references (universe zero) but also flags its own
  calibration as invalid. This is an inapplicable baseline calibration, **not** a pass
  and not evidence that this task introduced a bare pin; no stub or waiver was added.
- Protected report SHA-256 before/after:
  `6bae6d687856eeb2ff338b47b66ab4bbe04cec33728bff7b82e8300cd6824908`.
- Protected predecessor task SHA-256 before/after:
  `44ee290958ecbbe4cc195bf6bb0d48eb9a5fa8f22dd523914b163e5089417d02`.
- All **34** protected report/task/implementation files listed in the new report remain
  byte-identical. Implementation changes are new files only; the current task uses the ABI.

## Independent verification and review fixes

A separate read-only reviewer independently decoded WAV data and recomputed frame RMS,
medians and weighted aggregates with Python stdlib: **48/48 input/output hashes**, **32/32
old file/arm readings**, **32/32 new metric sets** and **6/6 groups** agreed. B0 median gain
agreed within 1.4e-16; B2 gain was exactly 1. Their targeted checker exited 0 and the then
10-test file exited 1 with the same two failures (8 pass, 2 fail, zero skips). This is
independent offline verification, not independent model inference or integration acceptance.

Review also found the initial CLI guards could silently exit 0 under a symlinked checkout
without executing main. Both new entry points now resolve the invocation's real path;
the added real-process alias regression verifies invalid checker/runner requests exit 1,
not silent success. The extra plausible-gain mutation unit test now exercises the same
exact-comparison seam used after production raw derivation, without requiring the owner's
private cache. Actual raw CLI plausible-gain rejection was separately measured before and
after these fixes; the required gain=1.0 and missing-column CLI controls remain cache-free.
The runner regenerated only this new descriptive report to bind the reviewed source hashes;
no model reran and every numeric record/group stayed unchanged. The original two contract
assertions remain unchanged and failing; no skip/xfail was introduced.

## Required adjudication

Recommended: explicitly define a gain-normalized primary ratio (and its median population,
zero/empty behavior), or retain the literal ratio but withdraw the output-only invariance
claim and stop calling it scale-independent. Separately clarify whether public baseline
synthetic audio fixtures are exempt from the repository-wide privacy predicate.

These are alternatives for the task owner, not changes an executor may make unilaterally.
Until adjudicated, AC1 and AC6 remain unchecked and status must not become done. Fan-in,
full-suite validation and final integration are the worker-driver's responsibilities and
are not evidence this worker claims.
