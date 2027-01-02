# Turn-taking wrong-person metric: preregistration

Registration time: 2027-01-02T02:36:07Z. This contract is committed before the
new normalized/relative measurements are computed. The historical raw rows
were inspected to locate the cache and distinguish merged event spans from
active support. This is a retrospective re-analysis of an already exposed pilot,
not a prospective or blind experiment; the timestamp does not imply otherwise.

## Frozen measurement contract

Primary: `gainNormalizedWrongPersonSeconds`, measured on confirmed exclusive
non-target support (nonTarget minus target). Use the existing 16 kHz, 320-sample
20 ms energy frames, aligned at sample zero, and half-open sample intervals.
An emitting frame satisfies `outputRms / g_arm >= 0.01`. The threshold 0.01 is
inherited from the historical output-energy convention, not fitted to these
three arms. Disclose the entire sensitivity grid at -6, 0, +6 dB:
`0.01 * 10 ** (db / 20)`. Never choose a winning threshold after evaluation.

`g_arm = sqrt(sum(output[i]^2) / sum(input[i]^2))` pooled over all **exclusive
target** labelled samples in the heldout primary-reference records of that arm.
Include zero outputs. Exclude target/non-target overlaps and unknown support.
Use one global gain per arm, not per event, scene, or recording. This target-only
calibration prevents non-target leakage from determining its own normalization.
No positive finite gain or no target input energy means not-evaluable (`null`),
not zero wrong-person seconds. Uniform positive whole-arm output scaling
multiplies this gain by the same scalar, so the primary decisions are invariant
(up to floating-point threshold ties). Target-only changes can alter the gain;
target exclusion is tested with a frozen independently calibrated gain, not by
pretending a changed calibration is unchanged.

For compatibility, seconds mean the sum of **merged event envelope durations**:
merge qualifying exclusive non-target fragments when separated by <=0.2 s,
including the bridged gaps in the legacy span total. Separately report emitted
active support seconds (gaps excluded), since historical `wrongPerson.spanSeconds`
and `metrics.support.falseKeepSeconds` are different quantities. Envelope gaps
can contain non-emitting or non-scored samples; those are not claimed as active
wrong-person support. The emitted support itself always excludes target and
unknown samples. Preserve the original merge rule in all three columns for
comparability. Sample counts, not rounded seconds, govern boundaries and sums.

Secondary: `relativeToInputWrongPersonSeconds`, using `outputRms/inputRms >= 0.5`
(-6.0206 dB amplitude) on the same support; input RMS zero is not-evaluable, not
an emitted frame. This is descriptive and **not output-gain invariant**.
Raw: `rawWrongPersonSeconds`, the existing absolute `outputRms >= 0.01` rule,
with original <=0.2 s merge semantics and its gain bias explicitly retained.
All three use the same source support. Recompute the full support, not only the
old emitted events (which would introduce survivor bias). List every original
event and its three remeasurements, plus every newly detected event.

Scene groups: P1/P2/return are `turnTaking`; P3 is `overlap`; P4 is `two-source`;
P0/silence are `other`. P4 is disclosed separately, never relabelled P1/P2 to
make an all-turn-taking claim. These energy/ownership proxies are not listening
judgments, identity verification, intelligibility, or a production-go decision.

## Reproduction

The additive runner and checker will read existing private caches and canonical
WAVs only. No model runtime or inference entrypoint is imported. Public evidence
contains hashes, aggregate energy levels, and event intervals only: no audio,
embeddings, frame scores, or private filesystem locations. Existing pinned
implementations and reports remain byte-identical. Downstream target-presence
experiments must cite this exact metric contract and all three sensitivity rows.

## Results

Pending read-only derivation; this section will be completed without changing
the frozen contract above.
