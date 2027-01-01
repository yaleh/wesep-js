# Four-state decision contract

This is an offline **interface and routing contract**, not a claim about speaker
classification quality, streaming latency, or improved audio. It does not change
the existing B0/B1/B2 inference, separation context, or scored audio outputs.

## Interface

`decision-stage.mjs` accepts `frames`, disjoint activity intervals, and caller
judgments `{start,end,state}`. Coordinates are integer half-open samples at 16 kHz.
The exported frozen `STATES` enumeration is `target`, `other`, `overlap`, `unknown`.
Judgments must be ordered, disjoint and in bounds; uncovered activity is explicitly
`unknown`. Inactive time has no segment. Segment union equals activity support,
with ordered, disjoint intervals and exactly one explicit state per segment.

Each segment has a matching route instruction:

| State | Code | Output instruction | Separation | Unknown handling |
| --- | --- | --- | --- | --- |
| target | 1 | input, exact pass-through | false | none |
| other | 2 | zero | false | none |
| overlap | 3 | separated output | true | none |
| unknown | 4 | zero | false | buffer at most 24,000 samples, discard all, never replay |

These are contract instructions, not calls to the audio executor. In particular,
no contract route is passed into the legacy `makeRoutes` code vocabulary. Unknown
has no replay action, and the checker derives both discarded duration and maximum
buffer occupancy. A synthetic long-unknown positive exercises the capacity bound.

## Real-data adapter and provenance

`run-real-cascade.mjs --decision-stage contract` is an isolated CLI branch before
any normal experiment/rebuild writer. It reads the already-authorized local pilot,
activity policy and real cached overlap predictions; admission checks corpus/spec,
upstream activity evidence, and model identities without invoking a model. The
cached overlap bytes are bound to the untouched canonical cascade report. The
immutable cache, invocation/reader receipt and route lock are validated before
consumption, including calibration prediction hash and admitted corpus, activity,
model, reference and selection bindings. Execution/coverage/timeline metadata are
validated. Both calibration and heldout, primary and sensitivity references are
included, in fixed source order.

Activity support is the existing VAD gate. Missing diarization decisions are
unknown; rejected cluster matches are other; accepted target matches become target
on solo detector support and overlap on two-speaker support. Detector silence or
unobserved edges within accepted activity become unknown. This is a provisional
mapping of existing predictions, not proof of target presence in mixtures. No new
score computation, threshold tuning, heldout selection, model inference, or audio
rendering is added.

The only public output destination is `evidence/cascade/decision-contract.json`.
Private `inputs.json` and `segments.json` are mode 0600 in a mode 0700 directory
outside **all** Git worktrees. Existing nonempty private destinations are refused;
use a fresh destination to repeat generation. Private input locations and per-record
activity/segments/routes never enter the public closed aggregate schema. Set
`WESEP_DECISION_PRIVATE` to locate the same private run during later verification;
the default is the local `wesep-cascade-private/decision-contract-v3` directory.
The admitted activity report is copied byte-for-byte to the private run so its
input binding survives disposal of the worker checkout.
Effective source locations are resolved once and persisted privately, so checking
from another working directory or with changed default environment variables
reads the same admitted sources. Public publication uses an exclusive temporary
file and atomic rename; failed publication preserves the prior report.
No private path index, audio, embeddings or per-frame scores are committed.

```sh
node tools/experiments/cascade/run-real-cascade.mjs \
  --phase wesep-baseline --decision-stage contract \
  --manifest "$WESEP_PILOT_MANIFEST" \
  --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" \
  --activity-report evidence/continuous/activity-gate-evaluation.json \
  --private-out "$WESEP_DECISION_PRIVATE" \
  --out evidence/cascade/decision-contract.json
# The unchanged AC-019 criterion: only --report is required.
node tools/experiments/cascade/check-decision-contract.mjs \
  --report evidence/cascade/decision-contract.json
# Optional explicit location; takes precedence over WESEP_DECISION_PRIVATE.
node tools/experiments/cascade/check-decision-contract.mjs \
  --report evidence/cascade/decision-contract.json \
  --private "$WESEP_DECISION_PRIVATE"
node --import tsx --test test/decision-stage.test.ts
npm run typecheck
```

For report verification, `--report` is mandatory. Omitting `--private` uses the
same controlled resolver as the exported checker: nonempty `WESEP_DECISION_PRIVATE`,
otherwise `~/.local/share/wesep-cascade-private/decision-contract-v3`. Explicit
`--private` overrides that environment variable. An explicitly empty value is an
argument error, not a request to use the default. `--segments <file>` remains a
separate single-record semantic check and cannot be combined with either option,
even an empty one. Missing/unreadable private artifacts, invalid schemas or
permissions, source/provenance drift, and routing violations return nonzero;
there is no fallback to fixtures or public-only validation.

The checker validates actual private segments/routes first, reconstructs decisions
from admitted source predictions, then recomputes every public count. A public
self-digest is never sufficient authority. Tests reject unknown replay, target
separation, interval overlap and missing state with actual checker subprocess exit
1. Additional tests reject missing coverage, other output, overlap bypass, reordered
intervals, unbounded buffering, altered public counts, and a state/route/aggregate
forgery even after rebinding all public hashes.

## Measured run (2027-01-01)

- 32 records; 400 segments; active support 4,217,600 samples.
- State samples: target=3,425,290; other=352,000; overlap=58,000; unknown=382,310.
- Maximum unknown occupancy=5,840 samples, capacity=24,000.
- All eight contract violation counts=0; new model invocations=0.
- Final decision tests: 12/12 pass (including four subprocess negative controls
  and three independent-audit regression tests); independent re-audit reran all
  12 and typecheck successfully, with no remaining verified correctness defects.
- Legacy cascade/offline-diagnosis tests: 37/37 pass (separate scoped run).
- Earlier combined run before the three audit regressions: 46/46 pass.
- Typecheck and named scope-and-privacy criterion: exit 0.

The required runner CLI addition changes the frozen-cache *reader* byte hash.
`activity-root-reader-derivation.json` updates only that reader hash after the
legacy compatibility checks. Its producer hashes, original invocation/route-lock
hashes and canonical output report stay unchanged; this is not authority to change
models, scores or separation. Canonical cascade report SHA-256 remains
`964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d`.

The worker-driver iterative verifier reports `not-evaluated` with
`no-scoped-command-declared`; must-fix rerun reports `verify-state-missing`, not a
test pass. The mandatory registry `--check` exits 1 because its known-sample
carrier `plugin/scripts/quay-deliver.ts` is absent from this non-Quay workspace
(and from develop). `--scan` finds 0 references, universe 0; `--check-delta develop`
exits 3 (not evaluated), not pass. No scanner stub or waiver is added.
Committed-history anti-drift Touches check passes. All 573 frozen private cascade
artifacts (including 96 output receipts) still match the canonical cache hashes.
Full suite and final fan-in belong to the supervising driver, not this worker.

## Report-only CLI regression (2027-01-01)

The earlier explicit-private checks did not exercise the goal's report-only CLI.
Before the fix, that exact criterion failed with `CAUSE=decision-arguments` even
though the function-level recomputation succeeded. The new subprocess regression
also reproduced that failure in both default and environment-override positive
arms before the CLI change. The fix only defaults an **omitted** private option;
all source, hash, permission and semantic checks are unchanged.

Verified commands (each exit 0, no skipped tests):

```sh
node tools/experiments/cascade/check-decision-contract.mjs --report evidence/cascade/decision-contract.json
node --import tsx --test --test-name-pattern='report-only-cli' test/decision-stage.test.ts
node --import tsx --test --test-name-pattern='real-private-four-negative-controls' test/decision-stage.test.ts
node --import tsx --test test/decision-stage.test.ts
npm run typecheck
```

- Original criterion: `ok=true`, records=32, segments=400, activeSamples=4217600;
  state sample totals remain those listed above, all eight violations=0.
- CLI regression: 14/14 pass, including real default/environment/explicit-private
  positives and missing/empty arguments, missing root, schema and permissions negatives.
- Real-artifact controls: 5/5 pass (parent plus four named subtests). Unknown replay
  and target separation each produce checker exit 1 `CAUSE=decision-route`;
  overlapping intervals produce `decision-timeline`; missing state produces
  `decision-state`. Exact causes are asserted, so argument/file/hash errors cannot
  masquerade as the intended rejection. Both original and copied real inputs pass
  recomputation before mutations are applied.
- Whole decision file: 31/31 pass, retaining the original routing, activity coverage,
  provenance and public-aggregate tamper assertions; typecheck passes.
- Temporary copies live outside the worktrees in mode-0700 directories and are
  cleaned up with test teardown. Snapshot guards compare SHA-256, size, mtime and
  mode for original decision-private files and both public decision/canonical
  cascade reports before/after; no generator or model invocation runs in tests.
