# Four-mixture PIT separation–selection probe

This is a local, exposed-material **probe**, not a cascade implementation, population
comparison, new blind test, production admission, or real-time latency claim. Only the
four frozen synthetic P3 mixtures at −5/0/5/10 dB enter separation. No natural heldout
recording is scheduled. Clean placement/stems are used exclusively for scoring.

## Model and permission evidence

- Official model: `alibabasglab/MossFormer2_SS_16K`.
- HF revision: `407cb030cd66340918ebb6c8cc63b18f8592cdbe`.
- Checkpoint: `last_best_checkpoint.pt`, 670,353,271 bytes; full-file SHA-256
  `00a3a48bda492db1e829b85dd443f8f43a43039a3e90f1a24962ea9caf14a11a`.
- Official source: ClearerVoice-Studio revision
  `6b3774dc79c46ae8bed2a4fa5f706f0ac8c75c61`.
- Code: original full Apache-2.0 text, SHA-256
  `c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4`.
- Weights: the publisher's pinned model card explicitly describes the model weights
  and declares `license: apache-2.0`; original card SHA-256
  `f43ca6b52db24028a287e44f38525929ec97bce7c0036af9ef9e836d9c9b90a1`.
  **No standalone weight LICENSE exists in that repository.** The original card and
  full standard license are separate private artifacts; the code license is not
  silently presented as an independently verified checkpoint license. This is local
  research based on the explicit publisher declaration, not a training-data rights
  audit or redistribution approval.

Official URLs (no user material is sent):

- <https://huggingface.co/alibabasglab/MossFormer2_SS_16K/resolve/407cb030cd66340918ebb6c8cc63b18f8592cdbe/last_best_checkpoint.pt>
- <https://huggingface.co/alibabasglab/MossFormer2_SS_16K/raw/407cb030cd66340918ebb6c8cc63b18f8592cdbe/README.md>
- <https://raw.githubusercontent.com/modelscope/ClearerVoice-Studio/6b3774dc79c46ae8bed2a4fa5f706f0ac8c75c61/LICENSE>

The private acquisition receipt retains URLs, revisions, sizes and full-file hashes
for downloaded original assets and the executed architecture. Downloads, extracted
sources, supplemental dependencies and this repository's adapter are in separate
locations. Python is invoked with `-I`, never from the download directory. Checkpoint
loading uses `weights_only=True`, CPU placement and `strict=True`: all 1099 keys
match. There is no partial-load fallback and no alternate separator.

## Preregistered protocol

The immutable `pre-run-lock.json` precedes all separation calls and binds code,
inputs, placement, baseline outputs, acquisition and selection conventions:

- 16 kHz; independent 32,000-sample (2 s) blocks; right-zero-pad final block, trim
  only that padding; retain sample origin, no output-fitted delay or warping.
- Raw official learned graph; **no upstream per-track RMS renormalization**.
  That deliberate adapter convention preserves raw levels for energy-based scoring;
  it is not a byte-for-byte run of upstream's overlapping long-file decoder.
- Two output tracks per block; CAM++ embeddings versus the full frozen ref3.
  Select the larger cosine only if it is **strictly greater than 0.35**; tie selects
  track 0. Tracks below RMS 0.01 are unmatched. If neither matches, emit exact zeros.
- No ground-truth stem, target label, SI-SDR or heldout-derived threshold enters the
  selection stage. Selected blocks stay at their original positions.
- One separation pass per input: four mixtures, three blocks each, twelve learned
  graph calls. CAM++ verification may be repeated, but separation is not rerun by
  the checker. No fitting, retries, sample rejection or substitution after results.
- Use the existing pilot `scoreRecord`/`sourceMetrics`: SI-SDRi, energy-ownership
  severe events, target-duration recall. These are proxies, not human intelligibility
  labels. Ordinal track SI-SDRi is diagnostic: speakers may swap track index across
  blocks; the chosen waveform is assembled by independent reference-based selection.
- Effective output requires RMS ≥0.01 and finite SI-SDRi. Silence is not valid output,
  and an undefined SI-SDRi is not dropped to improve the mean.
- **Go** only when all four records are effective and either mean selected SI-SDRi
  exceeds the exact same-material WeSep mean by ≥3 dB, or severe=0 with recall no
  lower than WeSep. Otherwise **no-go**. No production-go is inferred.

## Reproduction and verification

Supply the existing frozen manifest as `WESEP_P3_INPUTS`, its original recipe JSON as
`WESEP_P3_PLACEMENT`, a new external private destination as `WESEP_PIT_PRIVATE`, and
private model registry `WESEP_PIT_MODELS`. The registry binds `acquisition`, `python`,
`checkpoint`, `sourceRoot`, isolated `dependencies`, approved `activityModels` and
`baselineRoot`. No paths/embeddings/per-frame scores/media are published.

```sh
node --import tsx --test test/pit-probe.test.ts
node tools/experiments/pit/run-pit-probe.mjs \
  --inputs "$WESEP_P3_INPUTS" --placement "$WESEP_P3_PLACEMENT" \
  --private-out "$WESEP_PIT_PRIVATE" --out evidence/pit/pit-probe.json
node tools/experiments/pit/check-pit-probe.mjs \
  --report evidence/pit/pit-probe.json --private "$WESEP_PIT_PRIVATE"
# Expected exit 1, not an alternative successful report:
node tools/experiments/pit/check-pit-probe.mjs \
  --report evidence/pit/pit-probe.json --private "$WESEP_PIT_PRIVATE" --tamper-selected
npm run typecheck
node --import tsx --test --test-name-pattern='scope-and-privacy' test/pit-probe.test.ts
```

The runner refuses an existing private or public output rather than overwriting a
one-shot run. For offline verification, the checker reads the immutable private run:
it rehashes assets and raw tracks, reconstructs placement, re-extracts CAM++ from raw
tracks/ref3 without separation, reselects blocks, compares selected waveform bytes,
recomputes both PIT and same-material WeSep metrics, then compares the entire public
report to the rederived report. A modified public choice or aggregate is rejected.

The automated controls cover two-track selection, both-unmatched silence, invalid
embeddings, silence-as-effective rejection, natural-heldout rejection, oracle-stem
selection rejection, and private destination aliases into every registered checkout.
External model download is the only network activity; inference is local, with no
uploads, paid service, training, or cloud runtime. Full-suite/fan-in is driver-owned.

## Results

Single locked run completed (four mixtures, twelve graph calls, CPU, one thread).
Machine-readable source: `evidence/pit/pit-probe.json`.

| Input SNR | Track 0 SI-SDRi | Track 1 SI-SDRi | Selected SI-SDRi | WeSep SI-SDRi | PIT severe | PIT recall | Seconds | RTF |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| −5 dB | +10.256 | −6.061 | +10.256 | +3.986 | 2 | 1.0000 | 48.123 | 9.625 |
| 0 dB | +5.492 | −9.304 | +5.492 | +4.334 | 2 | 0.9917 | 46.287 | 9.257 |
| 5 dB | +0.312 | −12.961 | +0.312 | +4.739 | 1 | 0.9835 | 46.367 | 9.273 |
| 10 dB | −4.611 | −17.528 | −4.611 | +4.050 | 1 | 1.0000 | 49.153 | 9.831 |

**Pre-registered decision: no-go.** Mean selected SI-SDRi is **+2.862132 dB**
versus exact same-material WeSep **+4.277151 dB**, a **−1.415019 dB** difference,
not the required +3 dB (PIT would need ≥+7.277151 dB). Severe proxy events rise
**1 → 6**, not to zero; recall rises **0.669421 → 0.993802** but does not rescue
the failed preregistered criterion. All four PIT records have effective output.
The WeSep comparator's whole-record RMS effectiveness diagnostic is 3/4; its
original all-four SI-SDRi mean and recall are retained without dropping that row.

For every mixture, CAM++ chose track 0 for the first two blocks and rejected both
tracks for the final silent block. No ground-truth selection was made. Raw PIT RMS
is large (2.253–8.562): no level matching, clipping or listening-normalization is
silently applied to make the result look better. SI-SDRi is scale invariant, while
severe/recall are deliberately the same raw-energy proxies as the comparator;
these level differences limit perceptual interpretation. Costs are per-record
separation, CAM++ and artifact emission wall time after shared model startup;
not download/startup cost, not streaming latency, and host contention may affect
RTF. Total measured per-record wall is 189.930 s over 20 s of material.

A separate post-hoc **non-gating descriptive** level diagnostic fit one scalar to
existing selected output versus its mixture (no model calls, no selection changes,
no report overwrite). Gains were 0.013915/0.013810/0.013627/0.013602. SI-SDRi
remained +2.862132 dB; energy severe became 0 and recall 0.518595, still below
WeSep 0.669421. This confirms level sensitivity of the energy proxies, not a
second preregistered run or a replacement verdict; the raw frozen report stands.

**PIT 在本批材料上不优于 WeSep。** This statement is limited to this pinned
raw-graph adapter, frozen threshold and four correlated exposed mixtures. It is
not a claim that all PIT separators, all MossFormer2 decoding conventions, or
future cascade integrations perform worse. No cascade change is warranted by
this probe alone.

## Audit hardening without repeating inference

A fresh-context audit independently reran the focused tests, actual checker and
selection tamper. It confirmed the recorded assets/outputs are correct and the
result is no-go. It also found four robustness gaps: a certifying API could skip
embedding verification, consumed source/checkpoint locators were not structurally
bound to the acquisition inventory, the implementation lock omitted executed
helper dependencies, and privacy discovery ignored untracked artifacts.

These were corrected before delivery. The original successful inference lock and
all raw outputs remain untouched. `evidence/pit/read-derivation.json` explicitly
binds the original producer map and terminal receipt to the complete current
reader map with `inferenceAllowed=false`; the rederiver accepts only that exact
reviewed terminal migration, never arbitrary new code or a new run. Future runs
freeze the expanded dependency closure. Actual checkpoint/architecture locators
are now independently checked against the acquisition inventory before any import,
including during read-only CAM++ verification. The certifying checker cannot skip
embedding recomputation. Privacy discovery includes nonignored untracked paths,
with an untracked media fixture proving detection. No successful separation was
rerun to obtain these fixes, no original provenance was rewritten, and no public
score was altered. A follow-up audit additionally demonstrated an in-memory
receipt substitution through the migration exception; the checker now requires
the consumed receipt hash itself to equal the sealed terminal receipt identity,
not merely the repository report's identity. A real-private-root negative control
rejects a caller-supplied replacement hash before any metric certification.

## Verification record

- Red-first: the newly written named tests exited 1 with `ERR_MODULE_NOT_FOUND`
  for the not-yet-implemented PIT runner before implementation.
- Focused tests: initially 9/9, finally 10/10 passed including terminal receipt
  substitution rejection with the real private root; `scope-and-privacy` alone:
  1/1 passed after the
  implementation/evidence were committed. `npm run typecheck`: exit 0.
- Real private-artifact checker: exit 0, `records=4`, `separationReruns=0`, with
  CAM++ re-extracted from raw private tracks/ref3. Public choice tamper:
  `--tamper-selected` exits 1, `CAUSE=pit-report-recompute`.
- Driver `--verify-run`: `classification=not-evaluated`,
  `reason=no-scoped-command-declared`; `--verify-rerun`:
  `state=not-evaluated`, `reason=verify-state-missing`. Neither is claimed as a
  passing scoped gate; this task has no declared scoped command.
- Required registry `--check`: exit 1 because its built-in known-sample carrier
  `plugin/scripts/quay-deliver.ts` does not exist in this consumer repository.
  The actual `--scan` reads **0 bare references, universe 0**; `--check-delta develop`
  is **not-evaluated** (no `plugin/scripts` universe), not a green check. No
  fabricated carrier, waiver or plugin-cache modification was added.
- Post-commit Touches gate after audit hardening: exit 0, seven changed
  implementation/evidence/doc/test files, all within the declared eight paths. Driver owns full-suite and final
  fan-in; the worker does not claim either has run.
