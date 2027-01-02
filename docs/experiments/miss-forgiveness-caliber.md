# Miss-forgiveness caliber: preregistered boundary-only comparison

## Frozen definitions (before the first replay)

This is an additive, retrospective analysis of the exposed long-target pool.
It does not alter the preceding whole-run metric or any completed task. No
inference, training, label editing, audio upload, or threshold selection occurs.
The three preceding turn-taking source/report/document files remain unchanged.

Use the inherited 16 kHz, 320-sample energy frames, normalized output RMS >=0.01,
and one inherited median output/input gain per arm and pool. Reconstruct the
same target-active support and <=0.5 s pause-joined runs. Verify all 306 cached
model blocks and all 32 complete output WAVs against the frozen long-probe
bindings, including exact full reconstructed WAV hashes. Re-extract runs and
require all 292 run rows to agree exactly with the preceding report, including
startSample, endSample, targetSamples, missedSamples, and forgivenSamples.

Within each run index only target-active, non-unknown samples, starting at zero.
A missed sample is boundary-eligible iff its active index is <16000 OR >=N-16000,
where N is the run's target-active sample count. This is a union: short runs do
not double-count overlapping end windows. Pauses consume no active indices,
are not delivered, and are not missed. No allowance crosses run or record edges.
Each run has just one 16000-sample cap shared between both ends.

Let I be raw misses outside that union and B raw misses inside it. Publish raw
I/B counts as well as both counted partitions. Boundary-only forgives min(B,16000):
`interiorMissSamples=I`, `boundaryMissSamples=max(B-16000,0)`, and
`countedMissSamples=interiorMissSamples+boundaryMissSamples`. Thus boundary-cap
overflow remains explicitly boundary loss, never disguised as a geometric
interior hole. All un-forgiven loss counts toward missedTargetSeconds.
The legacy whole-run formula forgives min(I+B,16000), without a location rule.
For its descriptive partition only, allocate its allowance boundary-first:
`boundaryMissSamples=max(B-16000,0)` and
`interiorMissSamples=max(I-max(16000-B,0),0)`. This allocation does not change
any legacy score; it makes both counted sums exhaustive, sample-exact, and
comparable. The raw partition also satisfies I+B=raw missed samples exactly.

Assert newCountedMiss >= oldCountedMiss separately on every run. Equality is
allowed and is not evidence of a benefit. Disclose B0/B2 overall and all three
inherited buckets (>=20s, 8-12s, <8s), with both metrics side by side. Publish
per-run interior seconds and an exact-value frequency distribution including
zero. Distinguish geometric interior loss from boundary-cap overflow.

Compare integer B0-minus-B2 counted samples, then divide by 16000. A positive
sign favors B2, zero is a tie, negative favors B0. Report whether the old 4.38 s
B2 advantage is maintained, widened, narrowed, tied, or reversed, without
selecting which metric should govern. No energy proxy establishes intelligibility,
new blind-test performance, rejection capability, or deployment readiness.

## Reproduction

From the checkout root (the optional private-cache locator stays local):

```sh
node tools/experiments/cascade/miss-forgiveness-caliber.mjs
node tools/experiments/cascade/check-miss-forgiveness-caliber.mjs
node --import tsx --test test/miss-forgiveness-caliber.test.ts
npm run typecheck
git diff --exit-code develop -- tools/experiments/cascade/turn-taking-wrong-person.mjs evidence/cascade/turn-taking-wrong-person.json docs/experiments/turn-taking-wrong-person.md
```

Both CLIs accept `--long-private` to relocate an authorized byte-identical cache.
The checker always replays canonical media; no public-aggregate-only fallback.
Explicit `--fixture` uses a distinct synthetic schema, never pilot certification.
Missing/malformed media and bad hashes fail closed with sanitized errors.
The checker compares the full rederived body, not a self-reported hash, rejecting
lowered new misses, zeroed interior losses, missing buckets and missing records.
Public output contains aggregate and run-count metrics and hashes only: no media,
embeddings, per-frame scores, or private absolute paths. The complete project
suite and final integration belong to the worker-driver, not this worker.

## Authority

This report does not change any checkbox, status, or conclusion of the completed
`gap-target-miss-priority-metric` task. If the ranking reverses, the owner must
adjudicate which convention governs; this task does not make that choice.
